import { useSyncExternalStore } from 'react';
import { addToPlaylistQuietly, createPlaylist, getData, startDownload } from './store';
import { toast } from './toast';
import { plural } from './utils';

/*
 * Synced playlists: a public online playlist (YouTube, Spotify, SoundCloud, ... anything yt-dlp reads) that is
 * checked every time the app opens. Songs that haven't been downloaded yet are downloaded and added to a
 * playlist in the app with the same name.
 *
 * A song is downloaded once. If you delete it later, it isn't downloaded again; songs removed from the
 * online playlist stay on your device.
 */

export interface SyncedPlaylist {
  id: string;
  url: string;
  name: string;
  /** The playlist in the app that mirrors it. */
  playlistId: string;
  /** Online song id -> song in your library ('' = skipped: unavailable / private). */
  done: Record<string, string>;
  /** Failed downloads per online song id (given up after a few tries). */
  fails: Record<string, number>;
  total?: number;
  lastChecked?: number;
  lastError?: string;
}

export interface SyncStatus {
  id: string;
  stage: 'listing' | 'downloading';
  index: number;
  count: number;
  title?: string;
}

const KEY = 'syncedPlaylists';
const MAX_TRIES = 3;

let list: SyncedPlaylist[] = load();
let status: SyncStatus | null = null;
let running = false;
let again = false;
let version = 0;
const listeners = new Set<() => void>();

function load(): SyncedPlaylist[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function emit() {
  version++;
  for (const l of listeners) l();
}

function save() {
  const text = JSON.stringify(list);
  localStorage.setItem(KEY, text);
  // The phone's background check (while the app is closed) reads them from a file.
  void window.music.syncedSave?.(text);
  emit();
}

/** On the phone the background check may have downloaded songs while the app was closed: use its file. */
async function loadShared() {
  const text = await window.music.syncedLoad?.().catch(() => null);
  if (!text) {
    if (list.length) void window.music.syncedSave?.(JSON.stringify(list)); // first run: hand them over
    return;
  }
  try {
    const v = JSON.parse(text);
    if (Array.isArray(v)) {
      list = v;
      localStorage.setItem(KEY, text);
      emit();
    }
  } catch {
    /* keep what we have */
  }
}

const RECHECK_HOURS = 6;
function scheduleBackground() {
  void window.music.scheduleSync?.(list.length ? RECHECK_HOURS : 0);
}

function patch(id: string, p: Partial<SyncedPlaylist>) {
  list = list.map((x) => (x.id === id ? { ...x, ...p } : x));
  save();
}

export function useSynced() {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  return { list, status };
}

interface Entry {
  key: string;
  url: string;
  title: string;
  /** Spotify songs: the artists and the song's own title (title is "Artist - Song"). */
  artist?: string;
  track?: string;
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export async function fetchList(url: string): Promise<{ title: string; entries: Entry[] }> {
  const r = await window.music.listPlaylist(url);
  if (!r.ok || !r.json) throw new Error(r.error || "Couldn't read the playlist");
  const j = JSON.parse(r.json) as {
    title?: string;
    id?: string;
    webpage_url?: string;
    entries?: { id?: string; url?: string; title?: string; ie_key?: string; _type?: string; webpage_url?: string; artist?: string; track?: string }[];
  };
  if (!j.entries) {
    // A single song link: treat it as a one-song playlist.
    return { title: j.title || 'Playlist', entries: [{ key: j.id || url, url: j.webpage_url || url, title: j.title || '' }] };
  }
  const entries: Entry[] = [];
  for (const e of j.entries) {
    if (!e || e._type === 'playlist') continue;
    const title = e.title || '';
    if (/^\[(private|deleted) video\]$/i.test(title)) continue;
    let link = e.url || e.webpage_url || '';
    if (!/^(https?:\/\/|spotify-song:)/i.test(link)) {
      if (e.id && (!e.ie_key || /youtube/i.test(e.ie_key))) link = `https://www.youtube.com/watch?v=${e.id}`;
      else continue;
    }
    entries.push({ key: e.id || link, url: link, title, artist: e.artist, track: e.track });
  }
  return { title: j.title || 'Playlist', entries };
}

export const isSpotifyLink = (url: string) =>
  /^(https?:\/\/(open|play)\.spotify\.com\/(intl-[\w-]+\/)?(embed\/)?|spotify:)(playlist|album|track)[/:][A-Za-z0-9]+/i.test(url.trim());

/**
 * The Download box: a link is downloaded as it is, except Spotify ones. Their songs are looked up on
 * YouTube one by one, and an album or playlist also becomes a playlist in the app.
 */
export async function downloadLink(url: string, folder: string, embed: boolean) {
  url = url.trim();
  if (!isSpotifyLink(url)) return void startDownload(url, folder, embed);
  let list: { title: string; entries: Entry[] };
  try {
    list = await fetchList(url);
  } catch (e) {
    toast(`Couldn't read the Spotify link: ${e instanceof Error ? e.message : String(e)}`, 'error', 7000);
    return;
  }
  const { title, entries } = list;
  if (!entries.length) return toast('No songs found at that Spotify link', 'error');
  if (entries.length === 1) return void startDownload(entries[0].url, folder, embed, false, entries[0].title);
  toast(`Downloading ${plural(entries.length, 'song')} from "${title}"`);
  const playlistId = createPlaylist(title);
  let got = 0;
  for (const e of entries) {
    const r = await startDownload(e.url, folder, embed, true, e.title);
    if (r.ok) {
      got++;
      addToPlaylistQuietly(playlistId, [r.track.id]);
    }
  }
  toast(`${title}: ${plural(got, 'song')} downloaded${got < entries.length ? `, ${entries.length - got} not found` : ''}`);
  void window.music.notify(title, `${plural(got, 'song')} downloaded`);
}

async function downloadFolder() {
  return localStorage.getItem('dl-folder') || (await window.music.defaultMusicFolder());
}

/** Follow a public playlist: it's checked now and every time the app opens. */
export async function addSyncedPlaylist(url: string) {
  url = url.trim();
  if (list.some((x) => x.url === url)) {
    toast('That playlist is already synced');
    return;
  }
  const id = `sp-${Date.now().toString(36)}`;
  status = { id, stage: 'listing', index: 0, count: 0 };
  list = [...list, { id, url, name: 'Reading playlist...', playlistId: '', done: {}, fails: {} }];
  save();
  try {
    const { title } = await fetchList(url);
    const playlistId = createPlaylist(title);
    patch(id, { name: title, playlistId });
  } catch (e) {
    list = list.filter((x) => x.id !== id);
    status = null;
    save();
    toast(`Couldn't add the playlist: ${e instanceof Error ? e.message : String(e)}`, 'error', 7000);
    return;
  }
  status = null;
  scheduleBackground();
  void syncAll(id);
}

/** Stop syncing. The songs and the playlist in the app stay. */
export function removeSyncedPlaylist(id: string) {
  list = list.filter((x) => x.id !== id);
  save();
  scheduleBackground();
}

/** Check playlists for new songs and download them (one song at a time). */
export async function syncAll(only?: string) {
  if (running) {
    again = true;
    return;
  }
  running = true;
  try {
    for (const sp of list.filter((x) => !only || x.id === only)) await syncOne(sp.id);
  } finally {
    running = false;
    status = null;
    emit();
  }
  if (again) {
    again = false;
    void syncAll();
  }
}

async function syncOne(id: string) {
  let sp = list.find((x) => x.id === id);
  if (!sp) return;
  status = { id, stage: 'listing', index: 0, count: 0 };
  emit();
  let entries: Entry[];
  let title: string;
  try {
    ({ title, entries } = await fetchList(sp.url));
  } catch (e) {
    patch(id, { lastChecked: Date.now(), lastError: e instanceof Error ? e.message : String(e) });
    return;
  }
  // The playlist in the app was deleted: make a new one.
  let playlistId = sp.playlistId;
  if (!getData().playlists.some((p) => p.id === playlistId)) playlistId = createPlaylist(sp.name && sp.name !== 'Reading playlist...' ? sp.name : title);
  patch(id, { playlistId, total: entries.length, lastError: undefined });

  // Songs you already have (downloaded before, e.g. by hand) are matched by title instead of downloaded again.
  const byTitle = new Map<string, string>();
  const byArtistTitle = new Map<string, string>();
  for (const t of getData().library.tracks) {
    byTitle.set(norm(t.title), t.id);
    byArtistTitle.set(`${norm(t.artist || '')}|${norm(t.title)}`, t.id);
  }
  // Spotify songs: also match a song you have by its artists (or main artist) + title.
  const findSong = (e: Entry) =>
    (e.title ? byTitle.get(norm(e.title)) : undefined) ??
    (e.track
      ? (byArtistTitle.get(`${norm(e.artist || '')}|${norm(e.track)}`) ??
        byArtistTitle.get(`${norm((e.artist || '').split(/,\s*/)[0])}|${norm(e.track)}`))
      : undefined);

  const todo: Entry[] = [];
  const have: string[] = [];
  const done = { ...sp.done };
  for (const e of entries) {
    if (e.key in done) {
      if (done[e.key] && getData().byId.has(done[e.key])) have.push(done[e.key]);
      continue;
    }
    const match = findSong(e);
    if (match) {
      done[e.key] = match;
      have.push(match);
    } else if ((sp.fails[e.key] || 0) < MAX_TRIES) todo.push(e);
  }
  patch(id, { done });
  addToPlaylistQuietly(playlistId, have);

  let got = 0;
  const folder = await downloadFolder();
  if (todo.length)
    void window.music.notify(
      `New songs in ${title}`,
      todo.length === 1 ? `Downloading "${todo[0].title || 'a new song'}"` : `Downloading ${todo.length} new songs`,
    );
  for (let i = 0; i < todo.length; i++) {
    sp = list.find((x) => x.id === id);
    if (!sp) return; // removed while syncing
    const e = todo[i];
    status = { id, stage: 'downloading', index: i + 1, count: todo.length, title: e.title };
    emit();
    const r = await startDownload(e.url, folder, true, true, e.title);
    sp = list.find((x) => x.id === id);
    if (!sp) return;
    if (r.ok) {
      got++;
      patch(id, { done: { ...sp.done, [e.key]: r.track.id } });
      addToPlaylistQuietly(playlistId, [r.track.id]);
    } else {
      const n = (sp.fails[e.key] || 0) + 1;
      // Unavailable songs (removed, region-locked...) are skipped after a few tries.
      if (n >= MAX_TRIES) patch(id, { done: { ...sp.done, [e.key]: '' }, fails: { ...sp.fails, [e.key]: n } });
      else patch(id, { fails: { ...sp.fails, [e.key]: n } });
    }
  }
  patch(id, { lastChecked: Date.now() });
  if (got) {
    toast(`${title}: ${plural(got, 'new song')} downloaded`);
    void window.music.notify(title, got === 1 ? '1 new song downloaded' : `${got} new songs downloaded`);
  }
}

/** On start: look for new songs in every synced playlist, then again every few hours while the app runs. */
export async function syncOnStart() {
  await loadShared();
  scheduleBackground();
  if (list.length) setTimeout(() => void syncAll(), 4000);
  setInterval(() => {
    if (list.length) void syncAll();
  }, RECHECK_HOURS * 3600 * 1000);
}
