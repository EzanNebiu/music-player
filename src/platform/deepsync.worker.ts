/// <reference lib="webworker" />
// Deep sync for the Android app: the same Whisper listening as the Windows app (electron/deepsync.cjs),
// running in background workers inside the app. The audio never leaves the phone; only the model is
// downloaded once from Hugging Face and cached.
//
// Phones can't share one model between threads in the app's web view, so the app starts two of these
// workers and gives each one half of the song's 30-second windows (see android.ts).
import { env, pipeline } from '@huggingface/transformers';

const MODEL = 'onnx-community/whisper-base_timestamped';
const SR = 16000;
export const WINDOW = 30;
export const OVERLAP = 3;

interface Word {
  t: number;
  end: number;
  text: string;
}

const post = (msg: unknown) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(msg);

env.allowLocalModels = false;
let asrPromise: Promise<any> | null = null;
const cancelled = new Set<string>();

function getAsr(jobId: string) {
  if (!asrPromise) {
    const files: Record<string, { loaded: number; total: number }> = {};
    asrPromise = pipeline('automatic-speech-recognition', MODEL, {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (p: any) => {
        if (p.status === 'progress' && p.total) {
          files[p.file] = { loaded: p.loaded, total: p.total };
          const all = Object.values(files);
          const loaded = all.reduce((a, f) => a + f.loaded, 0);
          const total = all.reduce((a, f) => a + f.total, 0);
          post({ type: 'progress', id: jobId, stage: 'download', percent: (loaded / total) * 100 });
        }
      },
    } as any);
    asrPromise.catch(() => (asrPromise = null));
  }
  return asrPromise;
}

const wkey = (w: Word) => w.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

function dropLoops(words: Word[]) {
  const out: Word[] = [];
  let run = 0;
  for (const w of words) {
    const key = wkey(w);
    if (!key) continue;
    const prev = out[out.length - 1];
    run = prev && wkey(prev) === key ? run + 1 : 0;
    if (run >= 2) continue;
    out.push(w);
  }
  return out;
}

function levelled(chunk: Float32Array) {
  let e = 0;
  for (let i = 0; i < chunk.length; i++) e += chunk[i] * chunk[i];
  const rms = Math.sqrt(e / Math.max(1, chunk.length));
  if (rms < 1e-4) return { audio: chunk, silent: true };
  const g = Math.min(8, 0.1 / rms);
  const out = new Float32Array(chunk.length);
  for (let i = 0; i < chunk.length; i++) out[i] = Math.max(-1, Math.min(1, chunk[i] * g));
  return { audio: out, silent: false };
}

async function listen(asr: any, audio: Float32Array, s0: number, language: string | null, len = WINDOW) {
  const chunk = audio.subarray(Math.floor(s0 * SR), Math.min(audio.length, Math.floor((s0 + len) * SR)));
  if (chunk.length < SR) return { words: [] as Word[], seconds: 0, silent: true };
  const { audio: a, silent } = levelled(chunk);
  if (silent) return { words: [] as Word[], seconds: chunk.length / SR, silent: true };
  const out = await asr(a, {
    ...(language ? { language } : {}),
    task: 'transcribe',
    return_timestamps: 'word',
    no_repeat_ngram_size: 3,
  });
  let got: Word[] = (out.chunks || [])
    .filter((c: any) => c.timestamp && c.timestamp[0] != null)
    .map((c: any) => ({ t: s0 + c.timestamp[0], end: s0 + (c.timestamp[1] ?? c.timestamp[0] + 0.3), text: String(c.text || '').trim() }))
    .filter((w: Word) => w.text);
  got = dropLoops(got.filter((w) => !/^[\[(].*[\])]$/.test(w.text)));
  const stamps = new Map<string, number>();
  for (const w of got) stamps.set(w.t.toFixed(1), (stamps.get(w.t.toFixed(1)) || 0) + 1);
  got = got.filter((w) => (stamps.get(w.t.toFixed(1)) || 0) <= 2);
  if (got.length > (chunk.length / SR) * 6) got = [];
  return { words: got, seconds: chunk.length / SR, silent: false };
}

function mergeWords(lists: Word[][]) {
  const all = lists.flat().sort((a, b) => a.t - b.t);
  const out: Word[] = [];
  for (const w of all) if (!out.some((o) => Math.abs(o.t - w.t) < 0.35 && wkey(o) === wkey(w))) out.push(w);
  return out;
}

/** Listen to the given windows (start times in seconds); returns the words heard in each. */
async function run(id: string, audio: Float32Array, language: string | null, windows: { i: number; s0: number }[]) {
  const asr = await getAsr(id);
  post({ type: 'ready', id });
  const total = audio.length / SR;
  const out: { i: number; s0: number; words: Word[] }[] = [];
  for (const { i, s0 } of windows) {
    if (cancelled.has(id)) throw new Error('cancelled');
    const res = await listen(asr, audio, s0, language);
    let got = res.words;
    // Hardly anything heard in a window with sound: listen again in shorter pieces (two, to save time on phones).
    if (!res.silent && got.length < res.seconds * 0.4) {
      const parts = [got];
      for (const off of [0, 15]) {
        if (cancelled.has(id)) throw new Error('cancelled');
        if (s0 + off + 3 >= total) break;
        parts.push((await listen(asr, audio, s0 + off, language, 15)).words);
      }
      got = mergeWords(parts);
    }
    out.push({ i, s0, words: got });
    post({ type: 'tick', id });
  }
  return out;
}

self.onmessage = async (e: MessageEvent) => {
  const msg = e.data;
  if (msg.type === 'cancel') {
    cancelled.add(msg.id);
    return;
  }
  if (msg.type !== 'run') return;
  try {
    post({ type: 'done', id: msg.id, windows: await run(msg.id, msg.pcm, msg.language, msg.windows) });
  } catch (err: any) {
    post({ type: 'error', id: msg.id, error: String(err?.message || err) });
  } finally {
    cancelled.delete(msg.id);
  }
};
