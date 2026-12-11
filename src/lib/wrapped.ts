import { useSyncExternalStore } from 'react';
import type { Track } from '../types';
import { candidates } from '../platform/lyrics';
import { loadYear, flushSaves, type SongInfo } from './history';
import { getData } from './store';

/*
 * Wrapped: your year in music, from the listening history kept on this device.
 * Like Spotify, a year's Wrapped unlocks on December 1st (and stays available after).
 */

export const UNLOCK_MONTH = 11; // December (0-based)

export function isUnlocked(year: number, now = new Date()) {
  return now.getFullYear() > year || (now.getFullYear() === year && now.getMonth() >= UNLOCK_MONTH);
}

/** Wrapped shows up (banner, sidebar button, "it's here" note) only December 1-15. */
export function wrappedShowing(now = new Date()) {
  return now.getMonth() === UNLOCK_MONTH && now.getDate() <= 15;
}

/** The newest Wrapped you can open right now. */
export function latestWrappedYear(now = new Date()) {
  return now.getMonth() >= UNLOCK_MONTH ? now.getFullYear() : now.getFullYear() - 1;
}

export interface Ranked {
  id: string;
  name: string;
  sub: string;
  plays: number;
  minutes: number;
  track?: Pick<Track, 'id' | 'hasArt' | 'artV'>;
}

export interface WrappedStats {
  year: number;
  minutes: number;
  plays: number;
  songs: number;
  artists: number;
  topSongs: Ranked[];
  topArtists: Ranked[];
  topAlbum: Ranked | null;
  topArtistSong: Ranked | null;
  hours: number[]; // minutes per hour of day
  weekdays: number[]; // minutes per weekday, Monday first
  months: number[]; // minutes per month
  peakHour: number;
  persona: { name: string; line: string };
  topMonth: number;
  bestDay: { date: string; minutes: number } | null;
  streak: number;
  firstSong: Ranked | null;
  repeat: { song: Ranked; plays: number; date: string } | null;
  newSongs: number;
  since: number; // first recorded play (unix seconds)
  explorer: { name: string; line: string };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthName = (m: number) => MONTHS[m];
export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** "Artist - Song (Official Video)" downloads → artist + clean song name. */
function names(id: string, info: SongInfo | undefined): { artist: string; title: string } {
  const t = getData().byId.get(id);
  const src = t ?? ({ id, title: info?.title ?? 'Unknown song', artist: info?.artist ?? '', album: info?.album ?? '' } as Track);
  const c = candidates(src)[0];
  const artist = (c?.artist || src.artist || '').trim();
  return {
    artist: !artist || /^unknown artist$/i.test(artist) ? 'Unknown artist' : artist,
    title: c?.title || src.title,
  };
}

const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const prettyDay = (key: string) => new Date(key + 'T12:00:00').toLocaleDateString(undefined, { month: 'long', day: 'numeric' });

export async function computeWrapped(year: number): Promise<WrappedStats> {
  flushSaves();
  const h = await loadYear(year);
  const plays = h.plays.filter((p) => new Date(p.t * 1000).getFullYear() === year);
  const songMap = new Map<string, { plays: number; secs: number }>();
  const artistMap = new Map<string, { plays: number; secs: number; songs: Map<string, number> }>();
  const albumMap = new Map<string, { plays: number; secs: number; artist: string; id: string }>();
  const hours = new Array(24).fill(0);
  const weekdays = new Array(7).fill(0);
  const months = new Array(12).fill(0);
  const days = new Map<string, number>();
  const perDaySong = new Map<string, number>();
  let secs = 0;

  const info = (id: string) => h.songs[id];
  const trackRef = (id: string) => {
    const t = getData().byId.get(id);
    const i = info(id);
    return t ? { id, hasArt: t.hasArt, artV: t.artV } : i ? { id, hasArt: !!i.hasArt, artV: i.artV } : undefined;
  };

  for (const p of plays) {
    const d = new Date(p.t * 1000);
    secs += p.s;
    const s = songMap.get(p.i) || { plays: 0, secs: 0 };
    s.plays++;
    s.secs += p.s;
    songMap.set(p.i, s);
    const { artist } = names(p.i, info(p.i));
    const a = artistMap.get(artist) || { plays: 0, secs: 0, songs: new Map() };
    a.plays++;
    a.secs += p.s;
    a.songs.set(p.i, (a.songs.get(p.i) || 0) + 1);
    artistMap.set(artist, a);
    const albumName = (getData().byId.get(p.i)?.album ?? info(p.i)?.album) || '';
    if (albumName && !/^unknown album$/i.test(albumName)) {
      const key = `${albumName}\u0000${artist}`;
      const al = albumMap.get(key) || { plays: 0, secs: 0, artist, id: p.i };
      al.plays++;
      al.secs += p.s;
      albumMap.set(key, al);
    }
    hours[d.getHours()] += p.s / 60;
    weekdays[(d.getDay() + 6) % 7] += p.s / 60;
    months[d.getMonth()] += p.s / 60;
    const dk = dayKey(d);
    days.set(dk, (days.get(dk) || 0) + p.s / 60);
    const sk = `${dk}\u0000${p.i}`;
    perDaySong.set(sk, (perDaySong.get(sk) || 0) + 1);
  }

  const songRanked: Ranked[] = [...songMap.entries()]
    .map(([id, v]) => {
      const n = names(id, info(id));
      return { id, name: n.title, sub: n.artist, plays: v.plays, minutes: v.secs / 60, track: trackRef(id) };
    })
    .sort((a, b) => b.plays - a.plays || b.minutes - a.minutes);
  const artistRanked: Ranked[] = [...artistMap.entries()]
    .map(([name, v]) => {
      const best = [...v.songs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      return { id: name, name, sub: `${v.songs.size} song${v.songs.size === 1 ? '' : 's'}`, plays: v.plays, minutes: v.secs / 60, track: best ? trackRef(best) : undefined };
    })
    .sort((a, b) => b.minutes - a.minutes);
  const albumTop = [...albumMap.entries()].sort((a, b) => b[1].secs - a[1].secs)[0];

  // Longest run of days in a row with listening.
  const dayKeys = [...days.keys()].sort();
  let streak = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const k of dayKeys) {
    const d = new Date(k + 'T12:00:00');
    run = prev && Math.round((d.getTime() - prev.getTime()) / 86400000) === 1 ? run + 1 : 1;
    streak = Math.max(streak, run);
    prev = d;
  }
  const best = [...days.entries()].sort((a, b) => b[1] - a[1])[0];
  const rep = [...perDaySong.entries()].sort((a, b) => b[1] - a[1])[0];
  const peakHour = hours.indexOf(Math.max(...hours));
  const topMonth = months.indexOf(Math.max(...months));

  const persona =
    peakHour >= 22 || peakHour < 4
      ? { name: 'Night Owl', line: 'Your music came alive after dark.' }
      : peakHour < 9
        ? { name: 'Early Bird', line: 'You started your days with a soundtrack.' }
        : peakHour < 17
          ? { name: 'Daytime Groover', line: 'Music kept you going through the day.' }
          : { name: 'Evening Viber', line: 'Evenings were made for your playlist.' };
  const variety = songMap.size / Math.max(1, plays.length);
  const explorer =
    variety > 0.6
      ? { name: 'The Explorer', line: 'Always on to the next song.' }
      : variety > 0.3
        ? { name: 'The Balancer', line: 'A mix of new finds and old favourites.' }
        : { name: 'The Loyalist', line: 'When you love a song, you really love it.' };

  const first = [...plays].sort((a, b) => a.t - b.t)[0];
  const newSongs = getData().library.tracks.filter((t) => t.addedAt && new Date(t.addedAt).getFullYear() === year).length;
  const topArtist = artistRanked[0];
  let topArtistSong: Ranked | null = null;
  if (topArtist) topArtistSong = songRanked.find((s) => s.sub === topArtist.name) ?? null;

  return {
    year,
    minutes: Math.round(secs / 60),
    plays: plays.length,
    songs: songMap.size,
    artists: artistMap.size,
    topSongs: songRanked.slice(0, 5),
    topArtists: artistRanked.slice(0, 5),
    topAlbum: albumTop
      ? { id: albumTop[0], name: albumTop[0].split('\u0000')[0], sub: albumTop[1].artist, plays: albumTop[1].plays, minutes: albumTop[1].secs / 60, track: trackRef(albumTop[1].id) }
      : null,
    topArtistSong,
    hours,
    weekdays,
    months,
    peakHour,
    persona,
    topMonth,
    bestDay: best ? { date: prettyDay(best[0]), minutes: Math.round(best[1]) } : null,
    streak,
    firstSong: first ? (songRanked.find((s) => s.id === first.i) ?? null) : null,
    repeat: rep && rep[1] >= 3 ? { song: songRanked.find((s) => s.id === rep[0].split('\u0000')[1])!, plays: rep[1], date: prettyDay(rep[0].split('\u0000')[0]) } : null,
    newSongs,
    since: first?.t ?? 0,
    explorer,
  };
}

/* ---------------- open / close from anywhere ---------------- */

let openYear: number | null = null;
const listeners = new Set<() => void>();
export function openWrapped(year = latestWrappedYear()) {
  openYear = year;
  for (const l of listeners) l();
}
export function closeWrapped() {
  openYear = null;
  for (const l of listeners) l();
}
export function useWrappedOpen() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => openYear,
  );
}

/** Years that have listening history (for the year picker). */
export async function wrappedYears(): Promise<number[]> {
  const now = new Date();
  const out: number[] = [];
  for (let y = latestWrappedYear(now); y >= now.getFullYear() - 5; y--) {
    const h = await loadYear(y);
    if (h.plays.length || y === latestWrappedYear(now)) out.push(y);
  }
  return out;
}
