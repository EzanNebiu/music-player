import { player } from './player';
import type { Track } from '../types';

/*
 * Listening history for Wrapped. Stays on this device: one small file per year (history/<year>.json).
 * A play counts after 30 seconds (or half of a very short song), like Spotify; the time listened is
 * counted to the second, pauses and skipped-over parts don't count.
 */

export interface Play {
  /** song id */
  i: string;
  /** started (unix seconds) */
  t: number;
  /** seconds listened */
  s: number;
}
export interface SongInfo {
  title: string;
  artist: string;
  album: string;
  hasArt?: boolean;
  artV?: number;
  duration?: number;
}
export interface YearHistory {
  v: 1;
  plays: Play[];
  /** what each song was called when it was played (it may be renamed or deleted later) */
  songs: Record<string, SongInfo>;
}

const years = new Map<number, YearHistory>();
const loading = new Map<number, Promise<YearHistory>>();
const dirty = new Set<number>();
let saveTimer = 0;

const empty = (): YearHistory => ({ v: 1, plays: [], songs: {} });

export function loadYear(year: number): Promise<YearHistory> {
  const have = years.get(year);
  if (have) return Promise.resolve(have);
  let p = loading.get(year);
  if (!p) {
    p = window.music
      .historyLoad(year)
      .then((text) => {
        let h = empty();
        try {
          if (text) {
            const v = JSON.parse(text);
            if (v && Array.isArray(v.plays)) h = { v: 1, plays: v.plays, songs: v.songs || {} };
          }
        } catch {
          /* unreadable: start fresh */
        }
        // Plays recorded while it was loading.
        const early = years.get(year);
        if (early) {
          h.plays.push(...early.plays);
          Object.assign(h.songs, early.songs);
        }
        years.set(year, h);
        return h;
      })
      .catch(() => {
        const h = years.get(year) || empty();
        years.set(year, h);
        return h;
      });
    loading.set(year, p);
  }
  return p;
}

function saveSoon(year: number) {
  dirty.add(year);
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(flushSaves, 15000);
}

export function flushSaves() {
  clearTimeout(saveTimer);
  for (const y of dirty) {
    const h = years.get(y);
    if (h) void window.music.historySave(y, JSON.stringify(h));
  }
  dirty.clear();
}

/* ---------------- recording ---------------- */

let cur: { id: string; t: number; secs: number; play: Play | null; year: number } | null = null;
let lastPos = 0;

function info(t: Track): SongInfo {
  return { title: t.title, artist: t.artist, album: t.album, hasArt: t.hasArt, artV: t.artV, duration: t.duration };
}

function begin(id: string) {
  const now = Date.now();
  cur = { id, t: Math.floor(now / 1000), secs: 0, play: null, year: new Date(now).getFullYear() };
  lastPos = player.audio.currentTime || 0;
}

function count(delta: number) {
  if (!cur) return;
  cur.secs += delta;
  const t = player.current;
  const dur = t?.duration || player.audio.duration || 0;
  const enough = cur.secs >= 30 || (dur > 0 && dur < 60 && cur.secs >= dur / 2);
  if (!enough) return;
  if (!cur.play) {
    cur.play = { i: cur.id, t: cur.t, s: 0 };
    const year = cur.year;
    const play = cur.play;
    // Make sure the year's file is loaded before adding to it.
    if (!years.has(year)) years.set(year, empty());
    years.get(year)!.plays.push(play);
    void loadYear(year);
    if (t) years.get(year)!.songs[cur.id] = info(t);
  }
  cur.play.s = Math.round(cur.secs);
  saveSoon(cur.year);
}

export function installHistory() {
  const a = player.audio;
  a.addEventListener('timeupdate', () => {
    const pos = a.currentTime;
    const d = pos - lastPos;
    lastPos = pos;
    // Only real listening: small forward steps while playing (not seeks).
    if (!a.paused && d > 0 && d < 3) count(d);
  });
  a.addEventListener('seeked', () => (lastPos = a.currentTime));
  a.addEventListener('ended', () => {
    // Same song again (repeat one) is a new play.
    if (cur) begin(cur.id);
  });
  player.subscribe(() => {
    const id = player.current?.id;
    if (id && id !== cur?.id) begin(id);
    if (!id) cur = null;
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSaves();
  });
  window.addEventListener('beforeunload', flushSaves);
  void loadYear(new Date().getFullYear());
}
