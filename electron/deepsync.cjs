// Deep sync worker (runs as a separate Electron utility process, so the app stays smooth).
// Listens to a song with Whisper (an open speech-recognition model, run locally with ONNX Runtime) and
// reports each word it hears with its time. The audio never leaves the computer; only the model is
// downloaded once from Hugging Face and cached.
const MODEL = 'onnx-community/whisper-base_timestamped';
const SR = 16000;
const WINDOW = 30; // seconds per pass (Whisper's native window)
const OVERLAP = 3;

let asrPromise = null;
let cancelled = new Set();

function post(msg) {
  process.parentPort.postMessage(msg);
}

async function getAsr(cacheDir, jobId) {
  if (!asrPromise) {
    asrPromise = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.cacheDir = cacheDir;
      env.allowLocalModels = false;
      const files = {};
      return pipeline('automatic-speech-recognition', MODEL, {
        dtype: 'q8',
        device: 'cpu',
        progress_callback: (p) => {
          if (p.status === 'progress' && p.total) {
            files[p.file] = { loaded: p.loaded, total: p.total };
            const all = Object.values(files);
            const loaded = all.reduce((a, f) => a + f.loaded, 0);
            const total = all.reduce((a, f) => a + f.total, 0);
            post({ type: 'progress', id: jobId, stage: 'download', percent: (loaded / total) * 100 });
          }
        },
      });
    })();
    asrPromise.catch(() => (asrPromise = null));
  }
  return asrPromise;
}

/** Whisper sometimes loops on one syllable over a beat; drop runs of the same word. */
function dropLoops(words) {
  const out = [];
  let run = 0;
  for (const w of words) {
    const key = w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (!key) continue;
    const prev = out[out.length - 1];
    const prevKey = prev && prev.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    run = prev && prevKey === key ? run + 1 : 0;
    if (run >= 2) continue;
    out.push(w);
  }
  // A window that produced an impossible flood of words is a hallucination: keep nothing from it.
  return out;
}

/** Whisper expects speech at a normal level; music mixes vary a lot. Scale each window to a steady loudness. */
function levelled(chunk) {
  let e = 0;
  for (let i = 0; i < chunk.length; i++) e += chunk[i] * chunk[i];
  const rms = Math.sqrt(e / Math.max(1, chunk.length));
  if (rms < 1e-4) return { audio: chunk, silent: true };
  const g = Math.min(8, 0.1 / rms);
  const out = new Float32Array(chunk.length);
  for (let i = 0; i < chunk.length; i++) out[i] = Math.max(-1, Math.min(1, chunk[i] * g));
  return { audio: out, silent: false };
}

async function listen(asr, audio, s0, language, len = WINDOW) {
  const chunk = audio.subarray(Math.floor(s0 * SR), Math.min(audio.length, Math.floor((s0 + len) * SR)));
  if (chunk.length < SR) return { words: [], seconds: 0, silent: true };
  const { audio: a, silent } = levelled(chunk);
  if (silent) return { words: [], seconds: chunk.length / SR, silent: true };
  const out = await asr(a, {
    ...(language ? { language } : {}),
    task: 'transcribe',
    return_timestamps: 'word',
    no_repeat_ngram_size: 3,
  });
  let got = (out.chunks || [])
    .filter((c) => c.timestamp && c.timestamp[0] != null)
    .map((c) => ({ t: s0 + c.timestamp[0], end: s0 + (c.timestamp[1] ?? c.timestamp[0] + 0.3), text: String(c.text || '').trim() }))
    .filter((w) => w.text);
  // [MUSIC] / (applause) style tags are not sung words.
  got = dropLoops(got.filter((w) => !/^[\[(].*[\])]$/.test(w.text)));
  // Many words stamped at one instant (Whisper lost the timing) or an impossible flood of words: unusable.
  const stamps = new Map();
  for (const w of got) stamps.set(w.t.toFixed(1), (stamps.get(w.t.toFixed(1)) || 0) + 1);
  got = got.filter((w) => stamps.get(w.t.toFixed(1)) <= 2);
  if (got.length > (chunk.length / SR) * 6) got = [];
  if (process.env.MUSIC_DEEP_DEBUG) post({ type: 'debug', text: `window ${s0}s/${len}s: ${got.length} words, first ${got.slice(0, 4).map((w) => w.t.toFixed(1) + ' ' + w.text).join(' | ')}` });
  return { words: got, seconds: chunk.length / SR, silent: false };
}

const wkey = (w) => w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Merge word lists from overlapping windows: sorted by time, near-duplicates dropped. */
function mergeWords(lists) {
  const all = lists.flat().sort((a, b) => a.t - b.t);
  const out = [];
  for (const w of all) {
    const dup = out.some((o) => Math.abs(o.t - w.t) < 0.35 && wkey(o) === wkey(w));
    if (!dup) out.push(w);
  }
  return out;
}

async function run({ id, pcm, language, cacheDir }) {
  const asr = await getAsr(cacheDir, id);
  const audio = pcm instanceof Float32Array ? pcm : new Float32Array(pcm);
  const total = audio.length / SR;
  const step = WINDOW - OVERLAP;
  const starts = [];
  for (let s = 0; s < total; s += step) starts.push(s);
  const words = [];
  for (let i = 0; i < starts.length; i++) {
    if (cancelled.has(id)) throw new Error('cancelled');
    post({ type: 'progress', id, stage: 'listen', percent: (i / starts.length) * 100 });
    const s0 = starts[i];
    const res = await listen(asr, audio, s0, language);
    let got = res.words;
    // Whisper sometimes loses a whole 30 s window of music; shorter overlapping windows usually get it back.
    if (!res.silent && got.length < res.seconds * 0.4) {
      const parts = [got];
      for (const off of [0, 7.5, 15]) {
        if (cancelled.has(id)) throw new Error('cancelled');
        if (s0 + off + 3 >= total) break;
        parts.push((await listen(asr, audio, s0 + off, language, 15)).words);
      }
      got = mergeWords(parts);
    }
    // In the overlap, keep words from whichever window saw them more centrally.
    const keepFrom = i ? s0 + OVERLAP / 2 : 0;
    while (words.length && words[words.length - 1].t >= keepFrom) words.pop();
    for (const w of got) if (w.t >= keepFrom && (!words.length || w.t >= words[words.length - 1].t)) words.push(w);
  }
  post({ type: 'progress', id, stage: 'listen', percent: 100 });
  return words;
}

process.parentPort.on('message', async (e) => {
  const msg = e.data;
  if (msg.type === 'cancel') {
    cancelled.add(msg.id);
    return;
  }
  if (msg.type !== 'run') return;
  try {
    const words = await run(msg);
    post({ type: 'done', id: msg.id, words });
  } catch (err) {
    post({ type: 'error', id: msg.id, error: String((err && err.message) || err) });
  } finally {
    cancelled.delete(msg.id);
  }
});
