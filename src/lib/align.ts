/*
 * Word timing for line-synced lyrics.
 *
 * Lyrics sites give a start time per line. The highlight used to sweep evenly until the next line, which
 * runs ahead of the singer and crawls through instrumental gaps. Instead:
 *  - learn how fast this song is sung (syllables per second) from the lines that are sung back-to-back,
 *  - give each line only the time it takes to sing it at that speed (never past the next line),
 *  - spread the words over that time by syllables. The highlight finishes with the singer, then waits.
 */

export interface TimedWord {
  t: number;
  text: string;
}
export interface TimedLine {
  t: number;
  end: number;
  text: string;
  words: TimedWord[];
}

function syllables(word: string) {
  const m = word.toLowerCase().match(/[aeiouyëäöüàáâèéêìíîòóôùúûæøå]+/g);
  return Math.max(1, m ? m.length : 1);
}

/** Words that join back into the exact text (spaces stay attached, so the sweep can count characters). */
function splitWords(text: string) {
  return text.match(/\S+\s*/g) || [text];
}

export function paceLines(lines: { t: number; text: string }[], songEnd: number): TimedLine[] {
  const gaps = lines.map((l, i) => (i + 1 < lines.length ? lines[i + 1].t : Math.max(l.t + 4, songEnd)) - l.t);
  const syl = lines.map((l) => splitWords(l.text).reduce((n, w) => n + syllables(w), 0));
  // Typical singing speed: lines with a short gap are sung right through.
  const rates = lines
    .map((l, i) => (l.text.trim() && gaps[i] > 0.8 && gaps[i] < 6 ? syl[i] / gaps[i] : NaN))
    .filter((r) => Number.isFinite(r))
    .sort((a, b) => a - b);
  const median = rates.length ? rates[Math.floor(rates.length / 2)] : 4;
  const rate = Math.min(8, Math.max(2.2, median));

  return lines.map((l, i) => {
    const gap = Math.max(0.3, gaps[i]);
    const text = l.text;
    if (!text.trim()) return { t: l.t, end: l.t + gap, text, words: [{ t: l.t, text }] };
    // Sung length at this song's speed, a little slack for held notes, never into the next line.
    const sung = Math.min(gap * 0.97, Math.max(0.6, (syl[i] / rate) * 1.12));
    const words = splitWords(text);
    let acc = 0;
    const out: TimedWord[] = words.map((w) => {
      const t = l.t + (acc / syl[i]) * sung;
      acc += syllables(w);
      return { t, text: w };
    });
    return { t: l.t, end: l.t + sung, text, words: out };
  });
}

/** Your own fine-tune of the lyric timing, per song (seconds; + = lyrics later). */
export function getNudge(trackId: string) {
  return Number(localStorage.getItem(`nudge:${trackId}`)) || 0;
}
export function setNudge(trackId: string, v: number) {
  if (Math.abs(v) < 0.01) localStorage.removeItem(`nudge:${trackId}`);
  else localStorage.setItem(`nudge:${trackId}`, v.toFixed(2));
}
