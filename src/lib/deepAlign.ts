import type { HeardWord } from '../types';
import type { TimedLine, TimedWord } from './align';

/*
 * Deep sync: match the words Whisper heard to the lyric words, then use the matches as anchors.
 *  - Lyrics and heard text are lined up letter by letter (accents ignored, sound-alike letters folded),
 *    because speech recognition on music mishears and splits words differently. A lyric word becomes an
 *    anchor when most of its letters were clearly heard near where the word is expected.
 *  - Lyric line start times from the lyrics site are kept as a frame; anchored words get the time the
 *    singer actually sang them, words in between are spread by syllables between anchors.
 */

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');

/** Fold letters that sound alike in Albanian/English singing, so near-misses still match. */
const phon = (s: string) =>
  s
    .replace(/q/g, 'c')
    .replace(/[yj]/g, 'i')
    .replace(/x/g, 'z')
    .replace(/w/g, 'v')
    .replace(/(.)\1+/g, '$1'); // rr -> r, ll -> l

function syllables(word: string) {
  const m = word.toLowerCase().match(/[aeiouyëäöüàáâèéêìíîòóôùúûæøå]+/g);
  return Math.max(1, m ? m.length : 1);
}

export interface DeepAlignResult {
  lines: TimedLine[];
  matched: number;
  total: number;
}

export function deepAlign(paced: TimedLine[], heard: HeardWord[]): DeepAlignResult {
  const lyr: { li: number; wi: number; n: string; t: number; dur: number }[] = [];
  paced.forEach((l, li) =>
    l.words.forEach((w, wi) => {
      const next = l.words[wi + 1]?.t ?? l.end;
      lyr.push({ li, wi, n: phon(norm(w.text)), t: w.t, dur: Math.max(0.1, next - w.t) });
    }),
  );
  const hw = heard.map((h) => ({ ...h, n: phon(norm(h.text)) })).filter((h) => h.n);
  const total = lyr.filter((w) => w.n).length;
  if (!lyr.length || !hw.length) return { lines: paced, matched: 0, total };

  // Letter-by-letter alignment of the whole song. Speech recognition on music splits words differently
  // ("me bo naj" -> "bomen"), so matching letters instead of whole words finds far more anchors.
  const A: { w: number; pos: number; c: string; t: number }[] = [];
  lyr.forEach((w, wi) => {
    for (let p = 0; p < w.n.length; p++) A.push({ w: wi, pos: p, c: w.n[p], t: w.t + (p / w.n.length) * w.dur });
  });
  const B: { c: string; t: number }[] = [];
  for (const h of hw) {
    const d = Math.max(0.05, h.end - h.t);
    for (let p = 0; p < h.n.length; p++) B.push({ c: h.n[p], t: h.t + (p / h.n.length) * d });
  }
  const n = A.length;
  const m = B.length;
  const BAND = 8; // seconds: a letter can only match one heard within this distance of where it's expected
  const MATCH = 1;
  const MISS = -0.7;
  const GAP = -0.45;
  const back = new Uint8Array((n + 1) * (m + 1)); // 1 diag, 2 up (skip lyric), 3 left (skip heard)
  let prev = new Float32Array(m + 1);
  let cur = new Float32Array(m + 1);
  for (let j = 1; j <= m; j++) {
    prev[j] = 0; // free leading heard letters (intro noise)
    back[j] = 3;
  }
  for (let i = 1; i <= n; i++) {
    cur[0] = prev[0] + GAP;
    back[i * (m + 1)] = 2;
    const a = A[i - 1];
    for (let j = 1; j <= m; j++) {
      const b = B[j - 1];
      const inBand = Math.abs(b.t - a.t) < BAND;
      const diag = inBand ? prev[j - 1] + (a.c === b.c ? MATCH : MISS) : -1e9;
      const up = prev[j] + GAP;
      const left = cur[j - 1] + (inBand ? GAP : GAP * 0.2);
      let best = diag;
      let d = 1;
      if (up > best) {
        best = up;
        d = 2;
      }
      if (left > best) {
        best = left;
        d = 3;
      }
      cur[j] = best;
      back[i * (m + 1) + j] = d;
    }
    [prev, cur] = [cur, prev];
  }
  // Best end on the last lyric letter (free trailing heard letters too).
  let jEnd = m;
  for (let j = 0; j <= m; j++) if (prev[j] > prev[jEnd]) jEnd = j;
  const hitCount = new Map<number, number>();
  const firstHit = new Map<number, { pos: number; t: number }>();
  for (let i = n, j = jEnd; i > 0 && j >= 0; ) {
    const d = j === 0 ? 2 : back[i * (m + 1) + j];
    if (d === 1) {
      const a = A[i - 1];
      if (a.c === B[j - 1].c) {
        hitCount.set(a.w, (hitCount.get(a.w) || 0) + 1);
        firstHit.set(a.w, { pos: a.pos, t: B[j - 1].t }); // walking backwards: ends at the earliest hit
      }
      i--;
      j--;
    } else if (d === 2) i--;
    else j--;
  }
  const anchor = new Map<number, number>(); // lyric word index -> time the singer started it
  lyr.forEach((w, wi) => {
    const hits = hitCount.get(wi) || 0;
    const f = firstHit.get(wi);
    // Only clear hits: short words like "e"/"ti" match by chance too easily.
    if (!f || hits < Math.min(3, w.n.length) || w.n.length < 2 || hits / w.n.length < 0.6) return;
    // back off from the first matched letter to the start of the word
    const t = f.t - (f.pos / w.n.length) * Math.min(w.dur, 0.6);
    if (Math.abs(t - w.t) <= 3) anchor.set(wi, t);
  });

  // Rebuild each line around its anchors.
  let k = 0;
  let matched = 0;
  const lines = paced.map((line, li) => {
    const next = paced[li + 1]?.t ?? line.end + 4;
    const lo = line.t - 1.0; // a line may start up to 1 s earlier than the lyrics site says...
    const hi = next + 0.3; // ...and never runs into the next line
    const idx = line.words.map(() => k++);
    const known: (number | null)[] = idx.map((g) => {
      const t = anchor.get(g);
      return t != null && t >= lo && t <= hi ? t : null;
    });
    // keep anchors in order
    let last = -Infinity;
    for (let i = 0; i < known.length; i++) {
      const t = known[i];
      if (t == null) continue;
      if (t <= last) known[i] = null;
      else last = t;
    }
    const hits = known.filter((t) => t != null).length;
    matched += hits;
    if (!hits) return line;

    const syl = line.words.map((w) => syllables(w.text));
    const times: number[] = new Array(line.words.length);
    // Before the first anchor: from the line start (or keep the paced spacing if the anchor is the first word).
    // Line start: the first word's anchor, or the lyrics-site time; but if a later word was heard earlier
    // than that allows, the line really started earlier.
    const firstI = known.findIndex((t) => t != null);
    const sylBefore = syl.slice(0, firstI).reduce((a, b) => a + b, 0);
    const start = known[0] ?? Math.min(line.t, known[firstI]! - sylBefore * 0.12);
    times[0] = start;
    const fill = (from: number, to: number, t0: number, t1: number) => {
      // words from..to-1 spread between t0 and t1 by syllables (word `from` sits at t0)
      const tot = syl.slice(from, to).reduce((a, b) => a + b, 0) || 1;
      let acc = 0;
      for (let i = from; i < to; i++) {
        times[i] = t0 + (acc / tot) * (t1 - t0);
        acc += syl[i];
      }
    };
    let prevI = 0;
    let prevT = times[0];
    for (let i = 1; i < known.length; i++) {
      if (known[i] == null) continue;
      fill(prevI, i, prevT, known[i]!);
      prevI = i;
      prevT = known[i]!;
    }
    // After the last anchor: continue at the paced speed.
    const pacedRate = (line.end - line.t) / Math.max(1, syl.reduce((a, b) => a + b, 0));
    let tt = prevT;
    for (let i = prevI; i < known.length; i++) {
      times[i] = i === prevI ? prevT : tt;
      tt = times[i] + syl[i] * pacedRate;
    }
    const words: TimedWord[] = line.words.map((w, i) => ({ text: w.text, t: times[i] }));
    const end = Math.min(next, Math.max(tt, times[times.length - 1] + 0.2));
    return { t: start, end, text: line.text, words };
  });
  return { lines, matched, total };
}

/** Rough language guess from the lyrics so Whisper listens for the right language. */
export function guessLanguage(text: string): string | null {
  const t = ` ${text.toLowerCase()} `;
  const sq = (t.match(/[ëç]/g) || []).length + (t.match(/ (dhe|një|nje|në|ne|të|te|që|qe|je|jam|unë|une|ti|nuk|me|për|per|si|ka|kam) /g) || []).length;
  const en = (t.match(/ (the|and|you|i|me|my|your|to|it|is|in|on|love|baby|don't|can't) /g) || []).length;
  if (sq > en * 1.2 && sq > 5) return 'albanian';
  if (en > sq && en > 5) return 'english';
  return null; // let Whisper detect it
}

/*
 * Plain lyrics (no times from the lyrics site): the same letter-by-letter matching, but over the whole
 * song with no expected times. Clearly heard words become anchors; the words between anchors are placed
 * at the singer's own pace (learned from the anchors), and long pauses fall between lines, not mid-line.
 */
export function alignPlain(plain: string, heard: HeardWord[], songEnd: number): DeepAlignResult | null {
  const texts = plain
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const words: { li: number; text: string; n: string; syl: number }[] = [];
  texts.forEach((line, li) => {
    for (const w of line.match(/\S+\s*/g) || []) words.push({ li, text: w, n: phon(norm(w)), syl: syllables(w) });
  });
  const total = words.filter((w) => w.n).length;
  const hw = heard.map((h) => ({ ...h, n: phon(norm(h.text)) })).filter((h) => h.n);
  if (!words.length || hw.length < 5) return null;

  const A: { w: number; pos: number; c: string }[] = [];
  words.forEach((w, wi) => {
    for (let p = 0; p < w.n.length; p++) A.push({ w: wi, pos: p, c: w.n[p] });
  });
  const B: { c: string; t: number }[] = [];
  for (const h of hw) {
    const d = Math.max(0.05, h.end - h.t);
    for (let p = 0; p < h.n.length; p++) B.push({ c: h.n[p], t: h.t + (p / h.n.length) * d });
  }
  const n = A.length;
  const m = B.length;
  const MATCH = 1;
  const MISS = -0.7;
  const GAP = -0.45;
  const back = new Uint8Array((n + 1) * (m + 1));
  let prev = new Float32Array(m + 1);
  let cur = new Float32Array(m + 1);
  for (let j = 1; j <= m; j++) back[j] = 3; // free leading heard letters
  for (let i = 1; i <= n; i++) {
    // Lyric letters Whisper never heard (e.g. a verse it missed) cost a little each, not a lot.
    cur[0] = prev[0] + GAP * 0.5;
    back[i * (m + 1)] = 2;
    const a = A[i - 1];
    for (let j = 1; j <= m; j++) {
      const diag = prev[j - 1] + (a.c === B[j - 1].c ? MATCH : MISS);
      const up = prev[j] + GAP * 0.5;
      const left = cur[j - 1] + GAP;
      let best = diag;
      let d = 1;
      if (up > best) {
        best = up;
        d = 2;
      }
      if (left > best) {
        best = left;
        d = 3;
      }
      cur[j] = best;
      back[i * (m + 1) + j] = d;
    }
    [prev, cur] = [cur, prev];
  }
  let jEnd = m;
  for (let j = 0; j <= m; j++) if (prev[j] > prev[jEnd]) jEnd = j;
  const hitCount = new Map<number, number>();
  const firstHit = new Map<number, { pos: number; t: number }>();
  for (let i = n, j = jEnd; i > 0 && j >= 0; ) {
    const d = j === 0 ? 2 : back[i * (m + 1) + j];
    if (d === 1) {
      const a = A[i - 1];
      if (a.c === B[j - 1].c) {
        hitCount.set(a.w, (hitCount.get(a.w) || 0) + 1);
        firstHit.set(a.w, { pos: a.pos, t: B[j - 1].t });
      }
      i--;
      j--;
    } else if (d === 2) i--;
    else j--;
  }

  // Anchors: clearly heard words, in order.
  const anchors: { wi: number; t: number }[] = [];
  words.forEach((w, wi) => {
    const hits = hitCount.get(wi) || 0;
    const f = firstHit.get(wi);
    if (!f || w.n.length < 2 || hits < Math.min(3, w.n.length) || hits / w.n.length < 0.6) return;
    const t = f.t - (f.pos / w.n.length) * 0.4;
    if (!anchors.length || t > anchors[anchors.length - 1].t) anchors.push({ wi, t });
  });
  // Too few clear words to trust the timing: keep the lyrics unsynced.
  if (anchors.length < Math.max(6, total * 0.35)) return null;

  // The singer's pace (syllables per second) between nearby anchors.
  const sylBetween = (a: number, b: number) => words.slice(a, b).reduce((s, w) => s + w.syl, 0);
  const rates: number[] = [];
  for (let k = 1; k < anchors.length; k++) {
    const dt = anchors[k].t - anchors[k - 1].t;
    if (dt > 0.2 && dt < 6) rates.push(sylBetween(anchors[k - 1].wi, anchors[k].wi) / dt);
  }
  rates.sort((a, b) => a - b);
  const rate = Math.min(8, Math.max(2, rates.length ? rates[Math.floor(rates.length / 2)] : 4));

  const t = new Array<number>(words.length);
  for (const a of anchors) t[a.wi] = a.t;

  // Where the singer is singing: every letter Whisper heard, even words it got wrong (a mumbled chorus
  // is still singing). Words without an anchor are laid over that, so they land where the voice is.
  const voice = B.map((x) => x.t);
  const voiceIn = (from: number, to: number) => voice.filter((v) => v > from && v < to);
  /** Place words i0..i1-1 over the singing heard between `from` and `to`; false if there's too little. */
  const overVoice = (i0: number, i1: number, from: number, to: number) => {
    if (i1 <= i0) return true;
    const v = voiceIn(from, to);
    const syl = sylBetween(i0, i1);
    if (v.length < Math.max(4, syl * 0.8)) return false;
    let acc = 0;
    for (let i = i0; i < i1; i++) {
      t[i] = v[Math.min(v.length - 1, Math.floor((acc / syl) * v.length))];
      acc += words[i].syl;
    }
    return true;
  };

  // Before the first anchor.
  const first = anchors[0];
  if (!overVoice(0, first.wi, -1, first.t - 0.15))
    for (let i = first.wi - 1; i >= 0; i--) t[i] = Math.max(0, t[i + 1] - words[i].syl / rate);
  // Between anchors.
  for (let k = 1; k < anchors.length; k++) {
    const a = anchors[k - 1];
    const b = anchors[k];
    if (b.wi - a.wi < 2) continue;
    const need = sylBetween(a.wi, b.wi) / rate;
    const have = b.t - a.t;
    if (have <= need * 1.6) {
      // Sung straight through: spread by syllables.
      const tot = sylBetween(a.wi, b.wi);
      let acc = 0;
      for (let i = a.wi; i < b.wi; i++) {
        t[i] = a.t + (acc / tot) * have;
        acc += words[i].syl;
      }
      continue;
    }
    // More time than the words need: follow the singing heard in between...
    if (overVoice(a.wi + 1, b.wi, a.t + words[a.wi].syl / rate, b.t - 0.15)) continue;
    // ...or, with nothing heard in between (Whisper missed it, or a long break), spread the lines evenly:
    // a guess, but a gentler one than piling them up next to one anchor.
    {
      const from = a.t + words[a.wi].syl / rate;
      const tot = sylBetween(a.wi + 1, b.wi) + 1;
      let acc = 0;
      for (let i = a.wi + 1; i < b.wi; i++) {
        t[i] = from + (acc / tot) * (b.t - from);
        acc += words[i].syl;
      }
    }
  }
  // After the last anchor.
  const last = anchors[anchors.length - 1].wi;
  const lastHeard = voice.length ? voice[voice.length - 1] + 0.5 : t[last];
  if (!overVoice(last + 1, words.length, t[last] + words[last].syl / rate, lastHeard))
    for (let i = last + 1; i < words.length; i++) t[i] = t[i - 1] + words[i - 1].syl / rate;
  for (let i = 1; i < t.length; i++) if (t[i] <= t[i - 1]) t[i] = t[i - 1] + 0.05;
  const limit = songEnd > 0 ? songEnd : Infinity;

  const lines: TimedLine[] = texts.map((text, li) => {
    const ws = words.map((w, wi) => ({ w, wi })).filter((x) => x.w.li === li);
    const timed: TimedWord[] = ws.map(({ w, wi }) => ({ text: w.text, t: Math.min(t[wi], limit) }));
    const lastW = ws[ws.length - 1];
    const end = Math.min(limit, t[lastW.wi] + lastW.w.syl / rate + 0.2);
    return { t: timed[0].t, end, text, words: timed };
  });
  for (let i = 0; i + 1 < lines.length; i++) lines[i].end = Math.min(lines[i].end, lines[i + 1].t);
  return { lines, matched: anchors.length, total };
}
