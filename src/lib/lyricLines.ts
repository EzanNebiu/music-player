import type { DeepSyncResult, LyricsResult } from '../types';
import { paceLines } from './align';
import { alignPlain, deepAlign, type DeepAlignResult } from './deepAlign';

/* Turning a lyrics file into timed lines and words: shared by the Lyrics view and the phone's lock screen / widgets. */

export interface Word {
  t: number;
  text: string;
}
export interface Line {
  t: number;
  end?: number;
  text: string;
  words?: Word[];
}

const TS = /\[(\d+):(\d+(?:\.\d+)?)\]/g;
const WORD = /<(\d+):(\d+(?:\.\d+)?)>([^<]*)/g;

/** Parse LRC, including the "enhanced" per-word <mm:ss.xx> tags when present. */
export function parseLrc(lrc: string): Line[] {
  const lines: Line[] = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const stamps = [...raw.matchAll(TS)];
    if (!stamps.length) continue;
    let text = raw.replace(TS, '');
    let words: Word[] | undefined;
    if (WORD.test(text)) {
      WORD.lastIndex = 0;
      words = [...text.matchAll(WORD)].map((m) => ({ t: Number(m[1]) * 60 + Number(m[2]), text: m[3] }));
      text = words.map((w) => w.text).join('');
    }
    for (const s of stamps) lines.push({ t: Number(s[1]) * 60 + Number(s[2]), text: text.trim(), words });
  }
  return lines.sort((a, b) => a.t - b.t);
}

export function buildLines(result: LyricsResult | null | undefined, duration: number, deep: DeepSyncResult | null | undefined) {
  // Plain lyrics (no times from the lyrics site): Deep sync times them on its own.
  if (!result?.synced && result?.plain) {
    const aligned: DeepAlignResult | null = deep?.words.length ? alignPlain(result.plain, deep.words, duration) : null;
    return { rawLines: [] as Line[], hasWordTiming: false, aligned, lines: (aligned?.lines ?? []) as Line[], plainOnly: true };
  }
  const rawLines = result?.synced ? parseLrc(result.synced) : [];
  const hasWordTiming = rawLines.some((l) => l.words?.length);
  // Pace each line at the song's own singing speed so the highlight moves with the singer.
  const paced = hasWordTiming ? null : paceLines(rawLines, duration || 0);
  // Deep sync: words the on-device AI heard become anchors for the highlight.
  const aligned = paced && deep?.words.length ? deepAlign(paced, deep.words) : null;
  const lines: Line[] = aligned ? aligned.lines : paced ?? rawLines;
  return { rawLines, hasWordTiming, aligned, lines, plainOnly: false };
}

/** The line being sung at `now` (-1 before the first). */
export function activeIndex(lines: Line[], now: number) {
  let i = -1;
  let lo = 0;
  let hi = lines.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= now) {
      i = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return i;
}

/** How far through line i the singer is: p = 0..1 by characters, word = index of the word being sung (-1 = none yet). */
export function lineProgress(lines: Line[], i: number, now: number) {
  const line = lines[i];
  const end = line.end ?? lines[i + 1]?.t ?? line.t + 5;
  if (now >= end) return { p: 1, word: (line.words?.length ?? 1) - 1 };
  if (line.words && line.words.length) {
    const ws = line.words;
    let k = 0;
    while (k < ws.length - 1 && ws[k + 1].t <= now) k++;
    const wEnd = ws[k + 1]?.t ?? end;
    const before = ws.slice(0, k).reduce((n, w) => n + w.text.length, 0);
    const frac = Math.max(0, Math.min(1, (now - ws[k].t) / Math.max(0.05, wEnd - ws[k].t)));
    return { p: Math.min(1, (before + ws[k].text.length * frac) / Math.max(1, line.text.length)), word: now >= ws[0].t ? k : -1 };
  }
  // Line timing only: sweep evenly, finishing a little before the next line.
  return { p: Math.max(0, Math.min(1, (now - line.t) / Math.max(0.4, (end - line.t) * 0.9))), word: -1 };
}
