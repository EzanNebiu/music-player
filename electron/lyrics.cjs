// Lyrics lookup via LRCLIB (https://lrclib.net), a free public database of time-synced lyrics.
// Only the song's title, artist and length are sent. Results (including "not found") are cached on disk.
const path = require('path');
const fsp = require('fs/promises');
const { net } = require('electron');

const API = 'https://lrclib.net/api';
const HEADERS = { 'User-Agent': 'MusicPlayer/1.0 (desktop app)' };
const RETRY_NOT_FOUND_MS = 7 * 24 * 3600 * 1000;

const NOISE =
  /\b(official\s*(music\s*)?(video|audio|visuali[sz]er|lyric(s)?\s*video)|music\s*video|lyric(s)?\s*video|video\s*clip|videoclip|audio|visuali[sz]er|hd|hq|4k|explicit|remaster(ed)?|clip\s*official)\b/gi;

function cleanTitle(s) {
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

// "08. ", "1/3 ", "03 - " style track numbers.
const stripNumber = (s) => s.replace(/^\s*\d{1,3}(\s*\/\s*\d{1,3})?\s*[.)\-–:]?\s+/, '');

function cleanArtist(s) {
  return stripNumber(s)
    .replace(/\s*-\s*topic$/i, '')
    .replace(/(vevo|official|offical|music|tv|channel)$/i, '')
    .replace(/\s*(official|offical)\s*$/i, '')
    .trim();
}

/** Possible (artist, title) pairs for a library track, best guess first. */
function candidates(track) {
  const out = [];
  const add = (artist, title) => {
    artist = cleanArtist(artist || '');
    title = cleanTitle(title || '');
    if (title && !out.some((c) => c.artist === artist && c.title === title)) out.push({ artist, title });
  };
  const rawTitle = track.title || '';
  const artist = /^unknown artist$/i.test(track.artist) ? '' : track.artist;
  // Many downloads are named "Artist - Song".
  const m = /^(.+?)\s+[-–—]\s+(.+)$/.exec(rawTitle);
  if (m) {
    add(m[1], m[2]);
    add(artist, m[2]);
  }
  add(artist, rawTitle);
  // Without anything in brackets at all, e.g. "Song (EP Name)".
  const bare = (x) => x.replace(/\([^)]*\)|\[[^\]]*\]|“[^”]*”/g, ' ');
  if (m) add(m[1], bare(m[2]));
  else add(artist, bare(rawTitle));
  // "A x B - Song" / "A ft. B": also try with just the first artist.
  if (m) {
    const first = m[1].split(/\s+(?:x|ft\.?|feat\.?|&|,)\s+/i)[0];
    if (first !== m[1]) add(first, m[2]);
  }
  return out;
}

async function getJson(url) {
  const res = await net.fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(12000) });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`LRCLIB HTTP ${res.status}`);
  return res.json();
}

function pick(results, duration) {
  if (!Array.isArray(results) || !results.length) return null;
  let best = null;
  let bestScore = -Infinity;
  for (const r of results) {
    if (!r || (!r.syncedLyrics && !r.plainLyrics && !r.instrumental)) continue;
    const diff = duration && r.duration ? Math.abs(r.duration - duration) : 0;
    if (duration && r.duration && diff > 15) continue; // a different song / version
    const score = (r.syncedLyrics ? 100 : 0) - diff * 3;
    if (score > bestScore) {
      bestScore = score;
      best = r;
    }
  }
  return best;
}

async function search(track, override) {
  const duration = track.duration || 0;
  const tries = override ? [{ artist: override.artist || '', title: override.title || '' }] : candidates(track);
  for (const c of tries) {
    const qs = new URLSearchParams({ track_name: c.title });
    if (c.artist) qs.set('artist_name', c.artist);
    const hit = pick(await getJson(`${API}/search?${qs}`), duration);
    if (hit) return hit;
  }
  // Last resort: free-text search.
  for (const c of tries.slice(0, 2)) {
    const hit = pick(await getJson(`${API}/search?${new URLSearchParams({ q: `${c.artist} ${c.title}`.trim() })}`), duration);
    if (hit) return hit;
  }
  return null;
}

function createLyrics(dataDir) {
  const dir = path.join(dataDir, 'lyrics');
  const file = (id) => path.join(dir, `${id.replace(/[^a-z0-9]/gi, '')}.json`);

  /** True when there's a usable cached answer (lyrics found, or a recent "not found"). */
  async function isCached(id) {
    try {
      const c = JSON.parse(await fsp.readFile(file(id), 'utf8'));
      return c.found || Date.now() - c.at < RETRY_NOT_FOUND_MS;
    } catch {
      return false;
    }
  }

  async function get(track, { force = false, override = null } = {}) {
    if (!force && !override) {
      try {
        const cached = JSON.parse(await fsp.readFile(file(track.id), 'utf8'));
        if (cached.found || Date.now() - cached.at < RETRY_NOT_FOUND_MS) return cached;
      } catch {}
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
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(file(track.id), JSON.stringify(result));
    return result;
  }

  return { get, candidates, isCached };
}

module.exports = { createLyrics, cleanTitle, candidates };
