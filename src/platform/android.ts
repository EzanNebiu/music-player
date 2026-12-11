// The Android side of window.music: the same API the Windows app gets from Electron, built on the phone's
// music library (MediaStore) through the app's native "Music" plugin (android/app/src/main/java/...).
import { registerPlugin, SystemBars, SystemBarsStyle, type PluginListenerHandle } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import type {
  DeepSyncProgress,
  DeepSyncResult,
  DownloadProgress,
  HeardWord,
  Library,
  MusicApi,
  Playlist,
  SavedPlayerState,
  ScanProgress,
  Track,
} from '../types';
import { createLyrics } from './lyrics';
import { accentColor, currentTheme } from '../lib/settings';

type NativeTrack = Track & { mtime?: number; mediaId?: number; size?: number };

interface MusicNative {
  ensurePermission(): Promise<{ granted: boolean }>;
  scan(o: { known: Record<string, { mtime: number; hasArt: boolean }> }): Promise<{ tracks: NativeTrack[] }>;
  register(o: { tracks: { id: string; path: string }[] }): Promise<void>;
  readText(o: { name: string }): Promise<{ text: string | null }>;
  writeText(o: { name: string; text: string }): Promise<void>;
  removeFile(o: { name: string }): Promise<void>;
  musicFolder(): Promise<{ path: string }>;
  trash(o: { paths: string[] }): Promise<{ deleted: string[]; cancelled?: boolean }>;
  pickImage(o: { dest: 'art' | 'bg'; ids?: string[] }): Promise<{ name: string | null }>;
  listBackgrounds(): Promise<{ names: string[] }>;
  resetCover(o: { ids: string[] }): Promise<{ hasArt: Record<string, boolean> }>;
  nowPlaying(o: {
    id: string;
    title: string;
    artist: string;
    album: string;
    hasArt: boolean;
    artV: string;
    favorite: boolean;
    playing: boolean;
    position: number;
    duration: number;
  }): Promise<void>;
  stopPlayback(): Promise<void>;
  lyricLine(o: { text: string; live: boolean }): Promise<void>;
  showOnLock(o: { on: boolean }): Promise<void>;
  takeAction(): Promise<{ action: string | null }>;
  listDir(o: { name: string }): Promise<{ names: string[] }>;
  listPlaylist(o: { url: string }): Promise<{ ok: boolean; json?: string; error?: string }>;
  appVersion(): Promise<{ version: string }>;
  installUpdate(o: { url: string; size: number; version: string }): Promise<{ ok: boolean; error?: string }>;
  addListener(event: 'update', cb: (p: { percent: number }) => void): Promise<PluginListenerHandle>;
  setWindowColor(o: { color: string; panel?: string; ink?: string; accent?: string }): Promise<void>;
  download(o: { id: string; url: string; embed: boolean; title?: string }): Promise<{ ok: boolean; track?: NativeTrack; error?: string }>;
  notify(o: { title: string; body: string }): Promise<void>;
  backgroundStatus(): Promise<{ notifications: boolean; background: boolean }>;
  requestNotifications(): Promise<{ granted: boolean }>;
  requestBackground(): Promise<void>;
  scheduleSync(o: { hours: number }): Promise<void>;
  addListener(event: 'scan', cb: (p: ScanProgress) => void): Promise<PluginListenerHandle>;
  addListener(event: 'download', cb: (p: DownloadProgress) => void): Promise<PluginListenerHandle>;
  addListener(event: 'media', cb: (p: { action: string; reason?: string; position?: number }) => void): Promise<PluginListenerHandle>;
}

export const Native = registerPlugin<MusicNative>('Music');

/* ---------------- small helpers ---------------- */

const files = {
  async read(name: string) {
    return (await Native.readText({ name })).text;
  },
  write(name: string, text: string) {
    return Native.writeText({ name, text });
  },
};

async function readJson<T>(name: string, fallback: T): Promise<T> {
  try {
    const t = await files.read(name);
    return t ? (JSON.parse(t) as T) : fallback;
  } catch {
    return fallback;
  }
}

const timers: Record<string, number> = {};
function writeSoon(name: string, get: () => unknown, ms = 400) {
  clearTimeout(timers[name]);
  timers[name] = window.setTimeout(() => void files.write(name, JSON.stringify(get())), ms);
}

function makeEvents<T>() {
  const ls = new Set<(v: T) => void>();
  return {
    on(cb: (v: T) => void) {
      ls.add(cb);
      return () => void ls.delete(cb);
    },
    emit(v: T) {
      for (const l of ls) l(v);
    },
  };
}

const libraryEvents = makeEvents<Library>();
const scanEvents = makeEvents<ScanProgress | null>();
const downloadEvents = makeEvents<DownloadProgress>();
const deepEvents = makeEvents<DeepSyncProgress>();

/* ---------------- library ---------------- */

let library: { folders: string[]; tracks: NativeTrack[] } = { folders: [], tracks: [] };
let playlists: Playlist[] = [];
let playerState: SavedPlayerState | null = null;
let scanning: Promise<Library> | null = null;
let lastScan = 0;

function saveLibrary() {
  writeSoon('library.json', () => library, 300);
}

function publish() {
  saveLibrary();
  libraryEvents.emit(library);
}

async function scanAll(): Promise<Library> {
  if (scanning) return scanning;
  scanning = (async () => {
    try {
      const { granted } = await Native.ensurePermission();
      if (!granted) return library;
      scanEvents.emit({ done: 0, total: 0 });
      const before = new Map(library.tracks.map((t) => [t.id, t]));
      const known: Record<string, { mtime: number; hasArt: boolean }> = {};
      for (const t of library.tracks) if (t.mtime) known[t.path] = { mtime: t.mtime, hasArt: !!t.hasArt && !t.customArt };
      const { tracks } = await Native.scan({ known });
      const merged = tracks.map((t) => {
        const old = before.get(t.id);
        if (!old) return t;
        // Keep what the app learned about a song: your own cover, the decoder's exact length.
        return {
          ...t,
          hasArt: old.customArt ? true : t.hasArt,
          customArt: old.customArt,
          artV: old.artV,
          duration: old.duration && Math.abs(old.duration - t.duration) < 2 ? old.duration : t.duration,
        };
      });
      const fresh = merged.filter((t) => !before.has(t.id)).map((t) => t.id);
      library = { folders: [], tracks: merged };
      lastScan = Date.now();
      publish();
      queueLyrics(fresh, before.size > 0);
      return library;
    } finally {
      scanEvents.emit(null);
      scanning = null;
    }
  })();
  return scanning;
}

/* ---------------- lyrics (looked up automatically in the background) ---------------- */

const lyrics = createLyrics(files);
const lyricsQueue: string[] = [];
let lyricsPumping = false;
let lyricsPausedUntil = 0;
let lyricsFast = false;
// Back online: carry on fetching lyrics right away.
window.addEventListener('online', () => {
  lyricsPausedUntil = 0;
  void pumpLyrics();
});

function queueLyrics(ids: string[], urgent = false) {
  for (const id of ids) {
    const i = lyricsQueue.indexOf(id);
    if (i >= 0) {
      if (!urgent) continue;
      lyricsQueue.splice(i, 1);
    }
    if (urgent) lyricsQueue.unshift(id);
    else lyricsQueue.push(id);
  }
  void pumpLyrics();
}

async function pumpLyrics() {
  if (lyricsPumping) return;
  lyricsPumping = true;
  try {
    while (lyricsQueue.length) {
      const wait = lyricsPausedUntil - Date.now();
      if (wait > 0) {
        setTimeout(() => void pumpLyrics(), wait);
        return;
      }
      if (!navigator.onLine) {
        lyricsPausedUntil = Date.now() + 60 * 1000;
        continue;
      }
      const id = lyricsQueue[0];
      const t = library.tracks.find((x) => x.id === id);
      if (!t || (await lyrics.isCached(id))) {
        lyricsQueue.shift();
        continue;
      }
      try {
        await lyrics.get(t);
        lyricsQueue.shift();
      } catch {
        lyricsPausedUntil = Date.now() + 60 * 1000; // probably offline
        continue;
      }
      await new Promise((r) => setTimeout(r, lyricsFast ? 350 : 1500));
    }
    lyricsFast = false;
  } finally {
    lyricsPumping = false;
  }
}

/* ---------------- Deep sync (Whisper in background workers) ---------------- */

/*
 * Phones have several CPU cores, but one model can only use one of them inside the app's web view.
 * So two workers each load the model and listen to half of the song's 30-second windows at the same time:
 * about twice as fast. Parts of the song without lyrics (intro, instrumental breaks, outro) are skipped.
 */
const DEEP_SR = 16000;
const DEEP_WINDOW = 30;
const DEEP_OVERLAP = 3;
/** Two workers while the app is on screen on a phone with the memory for it (each needs ~0.6 GB while
 *  listening); one in the background, so Android never has a reason to close the app mid-song. */
function poolSize() {
  const cores = navigator.hardwareConcurrency || 4;
  const mem = (navigator as any).deviceMemory || 4;
  return document.visibilityState === 'visible' && cores >= 4 && mem >= 4 ? 2 : 1;
}

type DeepWindow = { i: number; s0: number; words: HeardWord[] };
interface DeepJob {
  parts: Map<Worker, (w: DeepWindow[]) => void>;
  fail: (e: Error) => void;
  done: number;
  total: number;
}

let deepPool: Worker[] = [];
let deepIdle = 0;
const deepJobs = new Map<string, DeepJob>();
const deepFile = (id: string) => `deepsync/${id.replace(/[^a-z0-9]/gi, '')}.json`;

function stopWorkers() {
  for (const w of deepPool) w.terminate();
  deepPool = [];
}

function failAll(message: string) {
  for (const [, job] of deepJobs) job.fail(new Error(message));
  deepJobs.clear();
  stopWorkers();
}

function makeWorker() {
  const w = new Worker(new URL('./deepsync.worker.ts', import.meta.url), { type: 'module' });
  w.onmessage = (e) => {
    const m = e.data;
    const job = deepJobs.get(m.id);
    if (m.type === 'progress') {
      // Model download progress (only the first worker downloads; the others read it from the cache).
      if (w === deepPool[0]) deepEvents.emit(m);
      return;
    }
    if (!job) return;
    if (m.type === 'ready') {
      if (w === deepPool[0]) startHelpers(m.id);
      return;
    }
    if (m.type === 'tick') {
      job.done++;
      deepEvents.emit({ id: m.id, stage: 'listen', percent: (job.done / Math.max(1, job.total)) * 100 });
      return;
    }
    if (m.type === 'done') job.parts.get(w)?.(m.windows);
    else job.fail(new Error(m.error));
  };
  w.onerror = (e) => failAll(e.message || 'Deep sync stopped');
  return w;
}

const pendingHelpers = new Map<string, () => void>();
function startHelpers(id: string) {
  const go = pendingHelpers.get(id);
  pendingHelpers.delete(id);
  go?.();
}

/** Lyric line start times, to skip the windows nobody sings in. */
async function lyricTimes(id: string) {
  try {
    const r = await androidApi.lyrics(id);
    if (!r.found || !r.synced) return null;
    const times: number[] = [];
    for (const m of r.synced.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)) times.push(Number(m[1]) * 60 + Number(m[2]));
    return times.length ? times : null;
  } catch {
    return null;
  }
}

async function deepListen(id: string, pcm: Float32Array, language: string | null): Promise<HeardWord[]> {
  clearTimeout(deepIdle);
  const total = pcm.length / DEEP_SR;
  const step = DEEP_WINDOW - DEEP_OVERLAP;
  const times = await lyricTimes(id);
  const windows: { i: number; s0: number }[] = [];
  let i = 0;
  for (let s0 = 0; s0 < total; s0 += step, i++) {
    // A window is needed if a lyric line starts in it (or just before: lines carry on for a few seconds).
    if (times && !times.some((t) => t >= s0 - 8 && t < s0 + DEEP_WINDOW)) continue;
    windows.push({ i, s0 });
  }
  const size = poolSize();
  while (deepPool.length < size) deepPool.push(makeWorker());
  // A spare worker from an earlier on-screen job isn't needed in the background.
  while (deepPool.length > size && !deepJobs.size) deepPool.pop()!.terminate();
  const workers = deepPool.slice(0, Math.min(size, Math.max(1, windows.length)));
  // Interleave the windows so both workers finish at about the same time.
  const shares = workers.map((_, k) => windows.filter((_, j) => j % workers.length === k));

  const results = await new Promise<DeepWindow[]>((resolve, reject) => {
    const job: DeepJob = { parts: new Map(), fail: reject, done: 0, total: windows.length };
    const got: DeepWindow[] = [];
    let left = workers.length;
    workers.forEach((w) =>
      job.parts.set(w, (ws) => {
        got.push(...ws);
        if (--left === 0) resolve(got);
      }),
    );
    deepJobs.set(id, job);
    // The first worker starts at once (and downloads the model the first time); the others start once
    // it has the model, so it's only downloaded once.
    workers[0].postMessage({ type: 'run', id, pcm, language, windows: shares[0] });
    pendingHelpers.set(id, () => {
      workers.slice(1).forEach((w, k) => w.postMessage({ type: 'run', id, pcm: pcm.slice(), language, windows: shares[k + 1] }));
    });
  }).finally(() => {
    deepJobs.delete(id);
    pendingHelpers.delete(id);
    // Free the models' memory soon after the last job.
    if (!deepJobs.size) deepIdle = window.setTimeout(stopWorkers, 20000);
  });

  // Join the windows in order (same rule as the Windows app: each window owns its time after the overlap).
  results.sort((a, b) => a.i - b.i);
  const words: HeardWord[] = [];
  for (const { i: wi, s0, words: got } of results) {
    const keepFrom = wi ? s0 + DEEP_OVERLAP / 2 : 0;
    while (words.length && words[words.length - 1].t >= keepFrom) words.pop();
    for (const w of got) if (w.t >= keepFrom && (!words.length || w.t >= words[words.length - 1].t)) words.push(w);
  }
  deepEvents.emit({ id, stage: 'listen', percent: 100 });
  return words;
}

/* ---------------- the API ---------------- */

const byId = (id: string) => library.tracks.find((t) => t.id === id);

export const androidApi: MusicApi = {
  async load() {
    library = await readJson('library.json', { folders: [], tracks: [] as NativeTrack[] });
    playlists = await readJson<Playlist[]>('playlists.json', []);
    playerState = await readJson<SavedPlayerState | null>('state.json', null);
    await Native.register({ tracks: library.tracks.map((t) => ({ id: t.id, path: t.path })) });
    // Look for new / removed songs right away, then fill in lyrics for the rest quietly.
    setTimeout(() => {
      void scanAll().then(() => setTimeout(() => queueLyrics(library.tracks.map((t) => t.id)), 20000));
    }, 200);
    // Songs added by other apps (or a USB copy) show up when you come back to the app.
    void CapApp.addListener('resume', () => {
      if (Date.now() - lastScan > 30000) void scanAll();
    });
    return { library, playlists, state: playerState };
  },
  addFolder: () => scanAll(),
  async removeFolder() {
    return library;
  },
  rescan: () => scanAll(),
  async setDuration(id, duration) {
    const t = byId(id);
    if (t && Number.isFinite(duration) && duration > 0 && Math.abs((t.duration || 0) - duration) > 1) {
      t.duration = duration;
      saveLibrary();
    }
  },
  async savePlaylists(list) {
    playlists = list;
    writeSoon('playlists.json', () => playlists, 200);
  },
  async saveState(s) {
    playerState = s;
    writeSoon('state.json', () => playerState, 1000);
  },
  async pickFolder() {
    return null;
  },
  async defaultMusicFolder() {
    return (await Native.musicFolder()).path;
  },
  async download(job) {
    const r = await Native.download({ id: job.id, url: job.url, embed: job.embedMetadata, title: job.title });
    if (!r.ok || !r.track) return { ok: false, error: r.error || 'Download failed' };
    if (job.notify && document.visibilityState !== 'visible') void Native.notify({ title: 'Downloaded', body: r.track.title });
    const t = r.track;
    library.tracks = library.tracks.filter((x) => x.id !== t.id).concat(t);
    publish();
    queueLyrics([t.id], true); // get its lyrics right away
    return { ok: true, track: t };
  },
  async showInFolder() {},
  async deepSyncGet(id) {
    return readJson<DeepSyncResult | null>(deepFile(id), null);
  },
  async deepSyncRun(id, pcm, language) {
    if (deepJobs.has(id)) return { ok: false, error: 'Already running' };
    try {
      const words = await deepListen(id, pcm, language);
      const result = { at: Date.now(), words };
      await files.write(deepFile(id), JSON.stringify(result));
      return { ok: true, result };
    } catch (e) {
      return { ok: false, error: String((e as Error).message || e) };
    }
  },
  async deepSyncCancel(id) {
    for (const w of deepPool) w.postMessage({ type: 'cancel', id });
  },
  async deepSyncClear(id) {
    await Native.removeFile({ name: deepFile(id) });
  },
  onDeepSync: (cb) => deepEvents.on(cb),
  async setCover(ids) {
    const { name } = await Native.pickImage({ dest: 'art', ids });
    if (!name) return null;
    const v = Date.now();
    for (const t of library.tracks) if (ids.includes(t.id)) Object.assign(t, { hasArt: true, customArt: true, artV: v });
    library = { ...library, tracks: [...library.tracks] };
    publish();
    return library;
  },
  async resetCover(ids) {
    const { hasArt } = await Native.resetCover({ ids });
    const v = Date.now();
    for (const t of library.tracks)
      if (ids.includes(t.id)) {
        t.hasArt = !!hasArt[t.id];
        delete t.customArt;
        t.artV = v;
      }
    library = { ...library, tracks: [...library.tracks] };
    publish();
    return library;
  },
  notify: (title, body) => Native.notify({ title, body }),
  syncedLoad: () => files.read('synced.json'),
  async syncedSave(text) {
    await files.write('synced.json', text);
  },
  backgroundStatus: () => Native.backgroundStatus(),
  async requestNotifications() {
    return (await Native.requestNotifications()).granted;
  },
  requestBackground: () => Native.requestBackground(),
  scheduleSync: (hours) => Native.scheduleSync({ hours }),
  async historyLoad(year) {
    return files.read(`history/${Math.floor(year)}.json`);
  },
  async historySave(year, text) {
    await files.write(`history/${Math.floor(year)}.json`, text);
  },
  async lyricsOffline() {
    const { names } = await Native.listDir({ name: 'lyrics' }).catch(() => ({ names: [] as string[] }));
    const have = new Set(names);
    const saved = library.tracks.filter((t) => have.has(t.id.replace(/[^a-z0-9]/gi, '') + '.json')).length;
    return { saved, total: library.tracks.length, running: lyricsQueue.length > 0 };
  },
  async lyricsSaveAll() {
    lyricsFast = true;
    lyricsPausedUntil = 0;
    queueLyrics(library.tracks.map((t) => t.id));
  },
  async lyrics(id, opts) {
    const t = byId(id);
    if (!t) return { found: false, error: 'Song not in library' };
    try {
      return await lyrics.get(t, { force: !!opts?.force, override: opts?.override ?? null });
    } catch (e) {
      return { found: false, error: String((e as Error).message || e) };
    }
  },
  async deleteTracks(ids) {
    const tracks = library.tracks.filter((t) => ids.includes(t.id));
    const r = await Native.trash({ paths: tracks.map((t) => t.path) });
    const gonePaths = new Set(r.deleted);
    const deleted = tracks.filter((t) => gonePaths.has(t.path)).map((t) => t.id);
    for (const id of deleted) void Native.removeFile({ name: `art/${id}.img` });
    const gone = new Set(deleted);
    library = { ...library, tracks: library.tracks.filter((t) => !gone.has(t.id)) };
    saveLibrary();
    const failed = r.cancelled ? [] : tracks.filter((t) => !gonePaths.has(t.path)).map((t) => ({ id: t.id, title: t.title, error: "Android didn't allow it" }));
    return { library, deleted, failed };
  },
  async pickBackground() {
    return (await Native.pickImage({ dest: 'bg' })).name;
  },
  async listBackgrounds() {
    return (await Native.listBackgrounds()).names;
  },
  async setTitleBar(color) {
    // Status bar icons: light on dark themes, dark on the light theme.
    const n = parseInt(color.slice(1), 16);
    const lum = ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114;
    const t = currentTheme();
    void Native.setWindowColor({ color, panel: t.panel, ink: t.ink, accent: accentColor() });
    await SystemBars.setStyle({ style: lum > 140 ? SystemBarsStyle.Light : SystemBarsStyle.Dark }).catch(() => {});
  },
  async appVersion() {
    return (await Native.appVersion()).version;
  },
  installUpdate: (o) => Native.installUpdate(o),
  listPlaylist: (url) => Native.listPlaylist({ url }),
  onUpdateProgress(cb) {
    const h = Native.addListener('update', cb);
    return () => void h.then((x) => x.remove());
  },
  onLibrary: (cb) => libraryEvents.on(cb),
  onScan: (cb) => scanEvents.on(cb),
  onDownload: (cb) => downloadEvents.on(cb),
};

void Native.addListener('scan', (p) => scanEvents.emit(p));
void Native.addListener('download', (p) => downloadEvents.emit(p));
