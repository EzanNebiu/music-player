// Lyrics lookup via LRCLIB (https://lrclib.net) for the Android app: the same search as the Windows app
// (electron/lyrics.cjs). Only the song's title, artist and length are sent. Results, including "not found",
// are cached in the app's storage.
import type { LyricsResult, Track } from '../types';

const API = 'https://lrclib.net/api';
const RETRY_NOT_FOUND_MS = 7 * 24 * 3600 * 1000;

const NOISE =
  /\b(official\s*(music\s*)?(video|audio|visuali[sz]er|lyric(s)?\s*video)|music\s*video|lyric(s)?\s*video|video\s*clip|videoclip|audio|visuali[sz]er|hd|hq|4k|explicit|remaster(ed)?|clip\s*official)\b/gi;

// "08. ", "1/3 ", "03 - " style track numbers.
const stripNumber = (s: string) => s.replace(/^\s*\d{1,3}(\s*\/\s*\d{1,3})?\s*[.)\-–:]?\s+/, '');

function cleanTitle(s: string) {
  return stripNumber(s)
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\(([^)]*)\)/g, (m, inner) => (/(official|video|audio|lyric|prod|visuali|hd|4k|remaster|explicit|clip|music)/i.test(inner) ? ' ' : m))
    .replace(/\b(prod\.?|produced)\s+by\b.*$/i, ' ')
    .replace(NOISE, ' ')
    .replace(/[|•]+.*$/, ' ')
    .replace(/\s{2,}/g, ' ')
    .replace(/[\s\-–—_:]+$/g, '')
    .replace(/^[\s\-–—_:]+/g, '')
    .trim();
}

function cleanArtist(s: string) {
  return stripNumber(s)
    .replace(/\s*-\s*topic$/i, '')
    .replace(/(vevo|official|offical|music|tv|channel)$/i, '')
    .replace(/\s*(official|offical)\s*$/i, '')
    .trim();
}

type Query = { artist: string; title: string };

/** Possible (artist, title) pairs for a library track, best guess first. */
export function candidates(track: Track): Query[] {
  const out: Query[] = [];
  const add = (artist: string, title: string) => {
    artist = cleanArtist(artist || '');
    title = cleanTitle(title || '');
    if (title && !out.some((c) => c.artist === artist && c.title === title)) out.push({ artist, title });
  };
  const rawTitle = track.title || '';
  const artist = /^unknown artist$/i.test(track.artist) ? '' : track.artist;
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(rawTitle);
  if (m) {
    add(m[1], m[2]);
    add(artist, m[2]);
  }
  add(artist, rawTitle);
  const bare = (x: string) => x.replace(/\([^)]*\)|\[[^\]]*\]|“[^”]*”/g, ' ');
  if (m) add(m[1], bare(m[2]));
  else add(artist, bare(rawTitle));
  if (m) {
    const first = m[1].split(/\s+(?:x|ft\.?|feat\.?|&|,)\s+/i)[0];
    if (first !== m[1]) add(first, m[2]);
  }
  return out;
}

interface Hit {
  syncedLyrics?: string;
  plainLyrics?: string;
  instrumental?: boolean;
  trackName?: string;
  artistName?: string;
  duration?: number;
}

async function getJson(url: string): Promise<Hit[] | null> {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB HTTP ${res.status}`);
  return res.json();
}

function pick(results: Hit[] | null, duration: number) {
  if (!Array.isArray(results) || !results.length) return null;
  let best: Hit | null = null;
  let bestScore = -Infinity;
  for (const r of results) {
    if (!r || (!r.syncedLyrics && !r.plainLyrics && !r.instrumental)) continue;
    const diff = duration && r.duration ? Math.abs(r.duration - duration) : 0;
    if (duration && r.duration && diff > 15) continue;
    const score = (r.syncedLyrics ? 100 : 0) - diff * 3;
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

async function search(track: Track, override: Query | null) {
  const duration = track.duration || 0;
  const tries = override ? [{ artist: override.artist || '', title: override.title || '' }] : candidates(track);
  for (const c of tries) {
    const qs = new URLSearchParams({ track_name: c.title });
    if (c.artist) qs.set('artist_name', c.artist);
    const hit = pick(await getJson(`${API}/search?${qs}`), duration);
    if (hit) return hit;
  }
  for (const c of tries.slice(0, 2)) {
    const hit = pick(await getJson(`${API}/search?${new URLSearchParams({ q: `${c.artist} ${c.title}`.trim() })}`), duration);
    if (hit) return hit;
  }
  return null;
}

export interface TextStore {
  read(name: string): Promise<string | null>;
  write(name: string, text: string): Promise<void>;
}

export function createLyrics(store: TextStore) {
  const file = (id: string) => `lyrics/${id.replace(/[^a-z0-9]/gi, '')}.json`;

  async function cached(id: string): Promise<(LyricsResult & { at: number }) | null> {
    try {
      const t = await store.read(file(id));
      return t ? JSON.parse(t) : null;
    } catch {
      return null;
    }
  }

  async function isCached(id: string) {
    const c = await cached(id);
    return !!c && (c.found || Date.now() - c.at < RETRY_NOT_FOUND_MS);
  }

  async function get(track: Track, { force = false, override = null as Query | null } = {}): Promise<LyricsResult> {
    if (!force && !override) {
      const c = await cached(track.id);
      if (c && (c.found || Date.now() - c.at < RETRY_NOT_FOUND_MS)) return c;
    }
    const hit = await search(track, override);
    const result = hit
      ? {
          found: true,
          at: Date.now(),
          synced: hit.syncedLyrics || '',
          plain: hit.plainLyrics || '',
          instrumental: !!hit.instrumental,
          trackName: hit.trackName,
          artistName: hit.artistName,
          duration: hit.duration || 0,
        }
      : { found: false, at: Date.now(), query: candidates(track)[0] || null };
    await store.write(file(track.id), JSON.stringify(result));
    return result;
  }

  return { get, isCached };
}
