// Music Player desktop: window, library storage + folder scanning, local file streaming, yt-dlp downloads.
const { app, BrowserWindow, ipcMain, dialog, protocol, shell, Menu, nativeImage, session, net, utilityProcess, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = require('fs/promises');
const crypto = require('crypto');
const { Readable } = require('stream');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');
const { createLyrics } = require('./lyrics.cjs');

const DEV = !!process.env.MUSIC_DEV;
const ASSETS = path.join(__dirname, 'assets');
const AUDIO_EXT = new Set(['.mp3', '.m4a', '.aac', '.flac', '.wav', '.ogg', '.oga', '.opus', '.webm']);
const MIME = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.webm': 'audio/webm',
};

app.setAppUserModelId('com.ezan.musicplayer');
// Keep resource use low: no spare background renderer kept warm for new windows (this app has one).
app.commandLine.appendSwitch('disable-features', 'SpareRendererForSitePerProcess');
if (process.env.MUSIC_DATA_DIR) app.setPath('userData', process.env.MUSIC_DATA_DIR);
if (!app.requestSingleInstanceLock()) {
  app.quit();
  return;
}

const DATA = app.getPath('userData');
const LIBRARY_FILE = path.join(DATA, 'library.json');
const PLAYLISTS_FILE = path.join(DATA, 'playlists.json');
const STATE_FILE = path.join(DATA, 'state.json');
const ART_DIR = path.join(DATA, 'art');
const BIN_DIR = path.join(DATA, 'bin');
const BG_DIR = path.join(DATA, 'backgrounds');
// Created on first launch (right after install): where downloads go, and part of the library.
const MUSIC_DIR = process.env.MUSIC_DATA_DIR ? path.join(DATA, 'Music Player') : path.join(app.getPath('music'), 'Music Player');
const IMG_MIME = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.avif': 'image/avif' };
// Data from the old Tauri version of this app, imported once on first run.
const OLD_DIR = path.join(app.getPath('appData'), 'com.musicplayer.app');

protocol.registerSchemesAsPrivileged([
  { scheme: 'mp', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, bypassCSP: true, corsEnabled: true } },
]);

let win = null;

/* ---------------- json files ---------------- */

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

const timers = {};
function writeSoon(file, getData, ms = 400) {
  clearTimeout(timers[file]);
  timers[file] = setTimeout(() => {
    delete timers[file];
    try {
      writeJsonAtomic(file, getData());
    } catch (e) {
      console.error('write failed', file, e);
    }
  }, ms);
}
function flushWrites() {
  for (const file of Object.keys(timers)) {
    clearTimeout(timers[file]);
    delete timers[file];
  }
  try {
    writeJsonAtomic(LIBRARY_FILE, library);
    writeJsonAtomic(PLAYLISTS_FILE, playlists);
    if (playerState) writeJsonAtomic(STATE_FILE, playerState);
  } catch (e) {
    console.error('flush failed', e);
  }
}

/* ---------------- library ---------------- */

/** @type {{folders: string[], tracks: any[]}} */
let library = readJson(LIBRARY_FILE, null);
/** @type {any[]} */
let playlists = readJson(PLAYLISTS_FILE, null);
let playerState = readJson(STATE_FILE, null);

function trackId(filePath) {
  // Same id scheme as the old version (md5 of the path) so imported playlists keep matching.
  return crypto.createHash('md5').update(filePath).digest('hex');
}

function importOldData() {
  const old = readJson(path.join(OLD_DIR, 'settings.json'), null);
  library = { folders: [], tracks: [] };
  playlists = [];
  if (!old) return;
  library.folders = Array.isArray(old.libraryFolders) ? old.libraryFolders : [];
  fs.mkdirSync(ART_DIR, { recursive: true });
  for (const t of old.library || []) {
    if (!t || !t.file_path) continue;
    const id = trackId(t.file_path);
    let hasArt = false;
    const m = /^data:([^;]+);base64,(.*)$/s.exec(t.album_art || '');
    if (m) {
      try {
        fs.writeFileSync(path.join(ART_DIR, `${id}.img`), Buffer.from(m[2], 'base64'));
        hasArt = true;
      } catch {}
    }
    let stat = null;
    try {
      stat = fs.statSync(t.file_path);
    } catch {}
    library.tracks.push({
      id,
      path: t.file_path,
      title: t.title || path.parse(t.file_path).name,
      artist: t.artist || 'Unknown Artist',
      album: t.album || 'Unknown Album',
      duration: t.duration || 0,
      hasArt,
      addedAt: stat ? stat.birthtimeMs || stat.mtimeMs : Date.now(),
      mtime: stat ? stat.mtimeMs : 0,
      size: stat ? stat.size : 0,
    });
  }
  for (const p of old.playlists || []) {
    playlists.push({
      id: p.id || `pl-${crypto.randomUUID()}`,
      name: p.name || 'Playlist',
      // Playlists now reference library tracks instead of storing copies.
      trackIds: [...new Set((p.tracks || []).map((t) => trackId(t.file_path)))],
      createdAt: p.createdAt || Date.now(),
      updatedAt: p.updatedAt || Date.now(),
    });
  }
}

if (!library) {
  importOldData();
  writeJsonAtomic(LIBRARY_FILE, library);
  writeJsonAtomic(PLAYLISTS_FILE, playlists);
}
if (!Array.isArray(playlists)) playlists = [];

function ensureMusicFolder() {
  try {
    fs.mkdirSync(MUSIC_DIR, { recursive: true });
  } catch (e) {
    console.error('music folder', e);
    return;
  }
  // Add it to the library once; if you remove it later it stays removed.
  if (!library.musicFolderAdded) {
    library.musicFolderAdded = true;
    if (!library.folders.some((d) => d === MUSIC_DIR || isInside(MUSIC_DIR, d))) library.folders.push(MUSIC_DIR);
    writeJsonAtomic(LIBRARY_FILE, library);
  }
}

function saveLibrary() {
  writeSoon(LIBRARY_FILE, () => library);
}

let mm = null;
async function musicMetadata() {
  if (!mm) mm = await import('music-metadata');
  return mm;
}

async function readTrack(filePath, stat, keepCover = null) {
  const id = trackId(filePath);
  const name = path.parse(filePath).name;
  const base = {
    id,
    path: filePath,
    title: name,
    artist: 'Unknown Artist',
    album: 'Unknown Album',
    duration: 0,
    hasArt: false,
    addedAt: stat.birthtimeMs || stat.mtimeMs,
    mtime: stat.mtimeMs,
    size: stat.size,
  };
  try {
    const { parseFile } = await musicMetadata();
    const meta = await parseFile(filePath, { skipPostHeaders: true });
    const c = meta.common;
    base.title = (c.title || '').trim() || name;
    base.artist = (c.artist || (c.artists && c.artists.join(', ')) || '').trim() || 'Unknown Artist';
    base.album = (c.album || '').trim() || 'Unknown Album';
    base.duration = meta.format.duration || 0;
    const pic = c.picture && c.picture[0];
    if (keepCover && keepCover.customArt) {
      // You picked your own cover for this song: keep it.
      base.hasArt = true;
      base.customArt = true;
      base.artV = keepCover.artV;
    } else if (pic && pic.data && pic.data.length) {
      await fsp.mkdir(ART_DIR, { recursive: true });
      await fsp.writeFile(path.join(ART_DIR, `${id}.img`), pic.data);
      base.hasArt = true;
    }
  } catch (e) {
    console.warn('metadata failed', filePath, e.message);
  }
  return base;
}

async function walk(dir, out) {
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full, out);
    else if (e.isFile() && AUDIO_EXT.has(path.extname(e.name).toLowerCase())) out.push(full);
  }
}

function isInside(file, folder) {
  const rel = path.relative(folder, file);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

/* ---------------- automatic lyrics lookup ---------------- */

// Lyrics are fetched in the background so they're ready when you open Lyrics: new downloads first,
// then newly found songs, then the rest of the library. One song at a time, spaced out, and it backs
// off while the computer is offline.
const lyrics = createLyrics(DATA);
const lyricsQueue = [];
let lyricsPumping = false;
let lyricsPausedUntil = 0;
let lyricsFast = false; // "Save all lyrics now": shorter gaps between lookups

function queueLyrics(ids, urgent = false) {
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
      const id = lyricsQueue[0];
      const t = library.tracks.find((x) => x.id === id);
      if (!t || (await lyrics.isCached(id))) {
        lyricsQueue.shift();
        continue;
      }
      try {
        await lyrics.get(t);
        lyricsQueue.shift();
      } catch (e) {
        // Probably offline: keep the queue and try again in a minute.
        console.warn('lyrics lookup paused:', e.message);
        lyricsPausedUntil = Date.now() + 60 * 1000;
        continue;
      }
      await new Promise((r) => setTimeout(r, lyricsFast ? 350 : 1500)); // be gentle with the free lyrics service
    }
    lyricsFast = false;
  } finally {
    lyricsPumping = false;
  }
}

let scanning = null;
/** Scan every library folder: picks up new/changed files, drops deleted ones. Only re-reads tags of changed files. */
async function scanAll() {
  if (scanning) return scanning;
  scanning = (async () => {
    const files = [];
    for (const folder of library.folders) await walk(folder, files);
    const byPath = new Map(library.tracks.map((t) => [t.path, t]));
    const next = [];
    let done = 0;
    const todo = [];
    for (const f of files) {
      let stat;
      try {
        stat = await fsp.stat(f);
      } catch {
        continue;
      }
      const cur = byPath.get(f);
      if (cur && cur.mtime === stat.mtimeMs && cur.size === stat.size) next.push(cur);
      else todo.push([f, stat, cur]);
    }
    send('scan:progress', { done: 0, total: todo.length });
    const newIds = todo.filter(([, , cur]) => !cur).map(([f]) => trackId(f));
    // Read a few files at a time.
    let i = 0;
    async function worker() {
      while (i < todo.length) {
        const [f, stat, cur] = todo[i++];
        const t = await readTrack(f, stat, cur);
        if (cur) t.addedAt = cur.addedAt;
        if (cur && !t.duration) t.duration = cur.duration;
        next.push(t);
        done++;
        if (done % 5 === 0 || done === todo.length) send('scan:progress', { done, total: todo.length });
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()]);
    // Keep tracks from inside library folders only (a folder may have been removed meanwhile).
    const seen = new Set();
    library.tracks = next.filter((t) => {
      if (seen.has(t.id) || !library.folders.some((d) => isInside(t.path, d))) return false;
      seen.add(t.id);
      return true;
    });
    saveLibrary();
    send('library:changed', library);
    send('scan:progress', null);
    queueLyrics(newIds.filter((id) => library.tracks.some((t) => t.id === id)), true);
    return library;
  })();
  try {
    return await scanning;
  } finally {
    scanning = null;
  }
}

/* ---------------- downloads (yt-dlp) ---------------- */

const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe';
const FFMPEG_ZIP_URL = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip';

function findBin(name) {
  for (const dir of [BIN_DIR, path.join(OLD_DIR, 'bin')]) {
    const p = path.join(dir, name);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function downloadFile(url, dest, onProgress) {
  const res = await net.fetch(url);
  if (!res.ok) throw new Error(`Couldn't download ${url} (HTTP ${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const out = fs.createWriteStream(dest);
  let got = 0;
  for await (const chunk of res.body) {
    got += chunk.length;
    if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
    if (total) onProgress(got / total);
  }
  await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, ...opts });
    let err = '';
    p.stderr && p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.trim() || `${cmd} exited with ${code}`))));
  });
}

async function ensureYtDlp(progress) {
  const existing = findBin('yt-dlp.exe');
  const stampFile = path.join(BIN_DIR, 'yt-dlp.checked');
  if (existing) {
    // YouTube changes often; keep yt-dlp current (at most once a day).
    let last = 0;
    try {
      last = fs.statSync(stampFile).mtimeMs;
    } catch {}
    if (Date.now() - last > 24 * 3600 * 1000) {
      progress('preparing', 0, 'Updating yt-dlp...');
      try {
        await run(existing, ['-U']);
      } catch (e) {
        console.warn('yt-dlp update failed', e.message);
      }
      fs.mkdirSync(BIN_DIR, { recursive: true });
      fs.writeFileSync(stampFile, String(Date.now()));
    }
    return existing;
  }
  const dest = path.join(BIN_DIR, 'yt-dlp.exe');
  await downloadFile(YTDLP_URL, dest + '.part', (f) => progress('preparing', f * 30, 'Downloading yt-dlp (first-time setup)...'));
  fs.renameSync(dest + '.part', dest);
  fs.writeFileSync(stampFile, String(Date.now()));
  return dest;
}

async function ensureFfmpeg(progress) {
  const existing = findBin('ffmpeg.exe');
  if (existing) return path.dirname(existing);
  const zip = path.join(BIN_DIR, 'ffmpeg.zip');
  await downloadFile(FFMPEG_ZIP_URL, zip, (f) => progress('preparing', 30 + f * 60, 'Downloading ffmpeg (first-time setup)...'));
  progress('preparing', 92, 'Extracting ffmpeg...');
  const tmp = path.join(BIN_DIR, 'ffmpeg-extract');
  await fsp.rm(tmp, { recursive: true, force: true });
  await fsp.mkdir(tmp, { recursive: true });
  // Windows 10+ ships bsdtar, which reads zip files.
  await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', tmp]);
  const found = [];
  await (async function find(dir) {
    for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) await find(full);
      else if (/^ff(mpeg|probe)\.exe$/i.test(e.name)) found.push(full);
    }
  })(tmp);
  for (const f of found) await fsp.rename(f, path.join(BIN_DIR, path.basename(f).toLowerCase()));
  await fsp.rm(tmp, { recursive: true, force: true });
  await fsp.rm(zip, { force: true });
  if (!fs.existsSync(path.join(BIN_DIR, 'ffmpeg.exe'))) throw new Error('ffmpeg.exe was not found in the downloaded archive');
  return BIN_DIR;
}

/* ---------------- notifications + downloads in the background ---------------- */

function notify(title, body) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title: String(title), body: String(body), icon: path.join(ASSETS, 'icon.png') });
  n.on('click', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
  n.show();
}
ipcMain.handle('app:notify', (_e, title, body) => notify(title, body));

const activeDownloads = new Map(); // id -> percent
let finishThenQuit = false;
let reallyQuitting = false;
function showDownloadProgress() {
  if (!win || win.isDestroyed()) return;
  if (!activeDownloads.size) return win.setProgressBar(-1);
  const avg = [...activeDownloads.values()].reduce((a, b) => a + b, 0) / activeDownloads.size / 100;
  win.setProgressBar(Math.max(0.02, Math.min(1, avg)));
}
function downloadEnded(id) {
  activeDownloads.delete(id);
  showDownloadProgress();
  // Closed while downloading: the window went away, the app stayed to finish. Now it can go.
  if (finishThenQuit && !activeDownloads.size) app.quit();
}

async function downloadAudio({ id, url, folder, embedMetadata }) {
  activeDownloads.set(id, 0);
  showDownloadProgress();
  const progress = (stage, percent, message) => {
    send('download:progress', { id, stage, percent, message });
    activeDownloads.set(id, stage === 'downloading' ? percent : stage === 'converting' || stage === 'done' ? 100 : 0);
    showDownloadProgress();
  };
  await fsp.mkdir(folder, { recursive: true });
  const ytdlp = await ensureYtDlp(progress);
  const ffmpegDir = await ensureFfmpeg(progress);
  // A Spotify song: download it from YouTube, named and tagged with Spotify's title and artists.
  let song = null;
  if (url.startsWith('spotify-song:')) {
    song = JSON.parse(decodeURIComponent(url.slice('spotify-song:'.length)));
    progress('downloading', 0, 'Finding the song on YouTube...');
    url = await findOnYouTube(ytdlp, song);
  }
  progress('downloading', 0, 'Starting download...');

  const fileName = song
    ? `${(song.artist ? `${song.artist.split(', ')[0]} - ${song.title}` : song.title).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').replace(/%/g, '%%').slice(0, 150)}.%(ext)s`
    : '%(title)s.%(ext)s';
  const args = [
    '-x', '--audio-format', 'mp3', '--audio-quality', '0',
    '--no-playlist', '--newline', '--no-colors',
    '--ffmpeg-location', ffmpegDir,
    '-o', path.join(folder, fileName),
    '--print', 'after_move:filepath',
    '--encoding', 'utf-8',
  ];
  if (embedMetadata) args.push('--embed-thumbnail');
  if (embedMetadata || song) args.push('--add-metadata');
  if (song) args.push('--postprocessor-args', `Metadata+ffmpeg_o:${spotifyTags(song)}`);
  args.push(url);

  const finalPath = await new Promise((resolve, reject) => {
    const p = spawn(ytdlp, args, { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let outPath = null;
    let err = '';
    let buf = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      buf += d;
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const line of lines) {
        const m = /\[download\]\s+(\d+(?:\.\d+)?)%/.exec(line);
        if (m) progress('downloading', Number(m[1]), 'Downloading audio...');
        else if (/\[(ExtractAudio|Metadata|EmbedThumbnail)\]/.test(line)) progress('converting', 100, 'Converting to MP3...');
        else if (line.trim() && !line.startsWith('[') && fs.existsSync(line.trim())) outPath = line.trim();
      }
    });
    p.stderr.setEncoding('utf8');
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => {
      if (buf.trim() && fs.existsSync(buf.trim())) outPath = buf.trim();
      if (code !== 0) {
        const msg = err.split(/\r?\n/).filter((l) => /ERROR/.test(l)).join('\n') || err.trim();
        return reject(new Error(msg || `yt-dlp exited with ${code}`));
      }
      if (!outPath) return reject(new Error("Download finished but the file couldn't be found"));
      resolve(outPath);
    });
  });

  if (!library.folders.some((d) => d === folder || isInside(finalPath, d))) library.folders.push(folder);
  const t = await readTrack(finalPath, await fsp.stat(finalPath));
  library.tracks = library.tracks.filter((x) => x.id !== t.id);
  library.tracks.push(t);
  saveLibrary();
  send('library:changed', library);
  progress('done', 100, 'Done');
  queueLyrics([t.id], true); // get its lyrics right away
  return t;
}

/** yt-dlp's --flat-playlist JSON for a link (titles + links only, nothing is downloaded). */
function flatList(ytdlp, url) {
  return new Promise((resolve, reject) => {
    const p = spawn(ytdlp, ['--flat-playlist', '-J', '--no-warnings', '--encoding', 'utf-8', url], { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
    let out = '';
    let err = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => (out += d));
    p.stderr.setEncoding('utf8');
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => {
      if (code === 0) return resolve(out);
      const errors = err.split(/\r?\n/).filter((l) => /ERROR/.test(l)).join('\n');
      reject(new Error(errors || err.trim() || `yt-dlp exited with ${code}`));
    });
  });
}

/*
 * Spotify: its songs can't be downloaded, so a Spotify playlist, album or song is read from its public
 * embed page (title, artists, length of each song) and every song is looked up on YouTube when it's
 * downloaded. The page lists the first 100 songs of a playlist.
 * Each song becomes a "spotify-song:" link (see spotifySong) that downloadAudio turns into a YouTube video.
 */
const SPOTIFY_RE = /^(?:https?:\/\/(?:open|play)\.spotify\.com\/(?:intl-[\w-]+\/)?(?:embed\/)?|spotify:)(playlist|album|track)[/:]([A-Za-z0-9]+)/i;

function spotifySong(t) {
  const artists = (t.artists || '').split(/,\s*/).filter(Boolean);
  const first = artists[0] || '';
  const info = { q: `${first ? `${first} - ` : ''}${t.title}`, d: Math.round((t.duration || 0) / 1000), title: t.title, artist: artists.join(', ') };
  return {
    id: t.uri || `${first}-${t.title}`,
    url: `spotify-song:${encodeURIComponent(JSON.stringify(info))}`,
    title: info.q,
    artist: info.artist,
    track: t.title,
    duration: info.d,
    ie_key: 'Spotify',
  };
}

async function spotifyList(url) {
  const m = SPOTIFY_RE.exec(url.trim());
  if (!m) throw new Error("That isn't a Spotify playlist, album or song link");
  const kind = m[1].toLowerCase();
  const res = await fetch(`https://open.spotify.com/embed/${kind}/${m[2]}`, { headers: { 'User-Agent': 'Mozilla/5.0', 'Accept-Language': 'en' } });
  if (res.status === 404) throw new Error("Spotify couldn't find that link (is the playlist public?)");
  if (!res.ok) throw new Error(`Spotify answered ${res.status}`);
  const html = await res.text();
  const json = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
  const e = json && JSON.parse(json[1])?.props?.pageProps?.state?.data?.entity;
  if (!e) throw new Error("Couldn't read the Spotify page");
  const songs =
    kind === 'track'
      ? [{ uri: e.uri, title: e.name || e.title, artists: (e.artists || []).map((a) => a.name).join(', '), duration: e.duration }]
      : (e.trackList || []).filter((t) => t && t.title && t.isPlayable !== false).map((t) => ({ uri: t.uri, title: t.title, artists: t.subtitle, duration: t.duration }));
  return JSON.stringify({ id: e.uri || m[2], title: e.name || e.title || 'Spotify', extractor: 'spotify', entries: songs.map(spotifySong) });
}

/**
 * The YouTube video for a Spotify song: the first of the top results whose length matches (so not a
 * music video with a long intro, a live version or a 1-hour loop), else the closest one.
 */
async function findOnYouTube(ytdlp, info) {
  const found = JSON.parse(await flatList(ytdlp, `ytsearch6:${info.q} audio`));
  const vids = (found.entries || []).filter((v) => v && v.id);
  if (!vids.length) throw new Error(`Couldn't find "${info.q}" on YouTube`);
  let pick = vids[0];
  if (info.d) {
    const off = (v) => (v.duration ? Math.abs(v.duration - info.d) : 9999);
    pick = vids.find((v) => off(v) <= Math.max(7, info.d * 0.05)) || vids.reduce((a, b) => (off(b) < off(a) ? b : a));
  }
  return `https://www.youtube.com/watch?v=${pick.id}`;
}

/** ffmpeg options (yt-dlp splits them like a shell) that tag the MP3 with Spotify's title and artists. */
function spotifyTags(song) {
  const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
  return [`-metadata title=${q(song.title)}`, song.artist ? `-metadata artist=${q(song.artist)}` : ''].filter(Boolean).join(' ');
}

ipcMain.handle('playlist:list', async (_e, url) => {
  try {
    if (typeof url !== 'string') throw new Error('Not a link');
    if (SPOTIFY_RE.test(url.trim())) return { ok: true, json: await spotifyList(url) };
    if (!/^https?:\/\//i.test(url)) throw new Error('Not a link');
    const ytdlp = await ensureYtDlp(() => {});
    return { ok: true, json: await flatList(ytdlp, url) };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

/* ---------------- streaming local files ---------------- */

/*
 * Pictures are served at the size they're shown (?s=96 etc.). A 1500 px cover shown at 36 px would
 * otherwise sit in graphics memory at full size for every song in the list. Resized copies are cached.
 */
const THUMB_DIR = path.join(DATA, 'thumbs');
const SIZES = [64, 128, 256, 640, 1280];

async function servePicture(file, key, wanted) {
  if (!fs.existsSync(file)) return new Response('not found', { status: 404 });
  const size = SIZES.find((s) => s >= wanted);
  if (!wanted || !size) return net.fetch(pathToFileURL(file).toString());
  const out = path.join(THUMB_DIR, `${key}-${size}.jpg`);
  try {
    const [src, dst] = await Promise.all([fsp.stat(file), fsp.stat(out).catch(() => null)]);
    if (!dst || dst.mtimeMs < src.mtimeMs) {
      const img = nativeImage.createFromBuffer(await fsp.readFile(file));
      if (img.isEmpty()) return net.fetch(pathToFileURL(file).toString()); // format nativeImage can't read
      const { width, height } = img.getSize();
      if (Math.max(width, height) <= size) return net.fetch(pathToFileURL(file).toString());
      const scaled = width >= height ? img.resize({ width: size, quality: 'good' }) : img.resize({ height: size, quality: 'good' });
      await fsp.mkdir(THUMB_DIR, { recursive: true });
      await fsp.writeFile(out, scaled.toJPEG(84));
    }
    return net.fetch(pathToFileURL(out).toString());
  } catch {
    return net.fetch(pathToFileURL(file).toString());
  }
}

function handleMedia(req) {
  const u = new URL(req.url);
  const id = decodeURIComponent(u.pathname.replace(/^\//, ''));
  const wanted = Number(u.searchParams.get('s')) || 0;
  if (u.hostname === 'art') {
    const clean = id.replace(/[^a-f0-9]/gi, '');
    return servePicture(path.join(ART_DIR, `${clean}.img`), `a-${clean}`, wanted);
  }
  if (u.hostname === 'bg') {
    const name = path.basename(id);
    return servePicture(path.join(BG_DIR, name), `b-${name.replace(/[^a-z0-9]/gi, '')}`, wanted);
  }
  if (u.hostname !== 'track') return new Response('not found', { status: 404 });
  const t = library.tracks.find((x) => x.id === id);
  if (!t) return new Response('not found', { status: 404 });
  return streamFile(t.path, req.headers.get('range'));
}

async function streamFile(file, range) {
  let size;
  try {
    size = (await fsp.stat(file)).size;
  } catch {
    return new Response('missing', { status: 404 });
  }
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const m = range && /bytes=(\d*)-(\d*)/.exec(range);
  if (m && (m[1] || m[2])) {
    let start, end;
    if (m[1]) {
      start = Number(m[1]);
      end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    } else {
      start = Math.max(0, size - Number(m[2]));
      end = size - 1;
    }
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    return new Response(Readable.toWeb(fs.createReadStream(file, { start, end })), {
      status: 206,
      headers: {
        'Content-Type': type,
        'Content-Length': String(end - start + 1),
        'Content-Range': `bytes ${start}-${end}/${size}`,
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }
  return new Response(Readable.toWeb(fs.createReadStream(file)), {
    status: 200,
    headers: { 'Content-Type': type, 'Content-Length': String(size), 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' },
  });
}

/* ---------------- ipc ---------------- */

ipcMain.handle('data:load', () => ({ library, playlists, state: playerState }));

ipcMain.handle('library:addFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Add a music folder', properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths[0]) return null;
  const folder = r.filePaths[0];
  // A folder inside an existing one adds nothing; a parent of existing ones replaces them.
  if (!library.folders.some((d) => d === folder || isInside(folder, d))) {
    library.folders = library.folders.filter((d) => !isInside(d, folder)).concat(folder);
    saveLibrary();
  }
  return scanAll();
});

ipcMain.handle('library:removeFolder', (_e, folder) => {
  library.folders = library.folders.filter((d) => d !== folder);
  library.tracks = library.tracks.filter((t) => library.folders.some((d) => isInside(t.path, d)));
  saveLibrary();
  return library;
});

ipcMain.handle('library:rescan', () => scanAll());

ipcMain.handle('library:setDuration', (_e, id, duration) => {
  const t = library.tracks.find((x) => x.id === id);
  if (t && Number.isFinite(duration) && duration > 0 && Math.abs((t.duration || 0) - duration) > 1) {
    t.duration = duration;
    saveLibrary();
  }
});

ipcMain.handle('playlists:save', (_e, list) => {
  if (Array.isArray(list)) {
    playlists = list;
    writeSoon(PLAYLISTS_FILE, () => playlists, 200);
  }
});

ipcMain.handle('state:save', (_e, s) => {
  playerState = s;
  writeSoon(STATE_FILE, () => playerState, 1000);
});

ipcMain.handle('dialog:pickFolder', async (_e, title) => {
  const r = await dialog.showOpenDialog(win, { title: title || 'Choose a folder', properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0] || null;
});

ipcMain.handle('download:start', async (_e, job) => {
  try {
    const track = await downloadAudio(job);
    // Tell you when it's done if you're doing something else (playlist syncs send one summary instead).
    if (job.notify && (!win || win.isDestroyed() || !win.isVisible() || !win.isFocused())) notify('Downloaded', track.title);
    return { ok: true, track };
  } catch (e) {
    send('download:progress', { id: job.id, stage: 'error', percent: 0, message: 'Failed' });
    return { ok: false, error: String(e.message || e) };
  } finally {
    downloadEnded(job.id);
  }
});

ipcMain.handle('track:setCover', async (_e, ids) => {
  const r = await dialog.showOpenDialog(win, {
    title: ids.length === 1 ? 'Choose a cover image' : `Choose a cover for ${ids.length} songs`,
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: Object.keys(IMG_MIME).map((e) => e.slice(1)) }],
  });
  const src = !r.canceled && r.filePaths[0];
  if (!src || !IMG_MIME[path.extname(src).toLowerCase()]) return null;
  const buf = await fsp.readFile(src);
  await fsp.mkdir(ART_DIR, { recursive: true });
  const v = Date.now();
  for (const t of library.tracks.filter((x) => ids.includes(x.id))) {
    await fsp.writeFile(path.join(ART_DIR, t.id + '.img'), buf);
    t.hasArt = true;
    t.customArt = true;
    t.artV = v;
  }
  saveLibrary();
  send('library:changed', library);
  return library;
});

ipcMain.handle('track:resetCover', async (_e, ids) => {
  for (const t of library.tracks.filter((x) => ids.includes(x.id))) {
    await fsp.rm(path.join(ART_DIR, t.id + '.img'), { force: true });
    try {
      // Re-read the cover embedded in the file (if any).
      const fresh = await readTrack(t.path, await fsp.stat(t.path));
      t.hasArt = fresh.hasArt;
    } catch {
      t.hasArt = false;
    }
    delete t.customArt;
    t.artV = Date.now();
  }
  saveLibrary();
  send('library:changed', library);
  return library;
});

ipcMain.handle('shell:showInFolder', (_e, id) => {
  const t = library.tracks.find((x) => x.id === id);
  if (t) shell.showItemInFolder(t.path);
});

ipcMain.handle('bg:pick', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'Choose a background image',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: Object.keys(IMG_MIME).map((e) => e.slice(1)) }],
  });
  const src = !r.canceled && r.filePaths[0];
  if (!src) return null;
  const ext = path.extname(src).toLowerCase();
  if (!IMG_MIME[ext]) return null;
  const buf = await fsp.readFile(src);
  const name = crypto.createHash('md5').update(buf).digest('hex').slice(0, 16) + ext;
  await fsp.mkdir(BG_DIR, { recursive: true });
  await fsp.writeFile(path.join(BG_DIR, name), buf);
  // Keep only the newest few backgrounds.
  const files = (await fsp.readdir(BG_DIR)).filter((f) => f !== name);
  const stats = await Promise.all(files.map(async (f) => [f, (await fsp.stat(path.join(BG_DIR, f))).mtimeMs]));
  for (const [f] of stats.sort((a, b) => b[1] - a[1]).slice(5)) await fsp.rm(path.join(BG_DIR, f), { force: true });
  return name;
});

ipcMain.handle('bg:list', async () => {
  try {
    const files = await fsp.readdir(BG_DIR);
    const stats = await Promise.all(files.map(async (f) => [f, (await fsp.stat(path.join(BG_DIR, f))).mtimeMs]));
    return stats.sort((a, b) => b[1] - a[1]).map(([f]) => f);
  } catch {
    return [];
  }
});

ipcMain.handle('app:titleBar', (_e, color, symbolColor) => {
  try {
    if (win && /^#[0-9a-f]{6}$/i.test(color) && /^#[0-9a-f]{6}$/i.test(symbolColor)) win.setTitleBarOverlay({ color, symbolColor, height: 40 });
  } catch {}
});

/* ---------------- listening history (for Wrapped) ---------------- */

const HISTORY_DIR = path.join(DATA, 'history');
const historyFile = (year) => path.join(HISTORY_DIR, `${Math.floor(Number(year)) || 0}.json`);

ipcMain.handle('history:load', async (_e, year) => {
  try {
    return await fsp.readFile(historyFile(year), 'utf8');
  } catch {
    return null;
  }
});

ipcMain.handle('history:save', async (_e, year, text) => {
  if (typeof text !== 'string') return;
  await fsp.mkdir(HISTORY_DIR, { recursive: true });
  const f = historyFile(year);
  // Write a copy first, then swap it in, so a crash mid-write can't lose the year.
  await fsp.writeFile(f + '.tmp', text, 'utf8');
  await fsp.rename(f + '.tmp', f);
});

/** How many songs have their lyrics saved (they work offline: lyrics, highlighting, Deep sync). */
ipcMain.handle('lyrics:offline', async () => {
  let names = new Set();
  try {
    names = new Set(await fsp.readdir(path.join(DATA, 'lyrics')));
  } catch {}
  const saved = library.tracks.filter((t) => names.has(t.id.replace(/[^a-z0-9]/gi, '') + '.json')).length;
  return { saved, total: library.tracks.length, running: lyricsQueue.length > 0 };
});

ipcMain.handle('lyrics:saveAll', () => {
  lyricsFast = true;
  lyricsPausedUntil = 0;
  queueLyrics(library.tracks.map((t) => t.id));
});

ipcMain.handle('lyrics:get', async (_e, id, opts) => {
  const t = library.tracks.find((x) => x.id === id);
  if (!t) return { found: false, error: 'Song not in library' };
  try {
    return await lyrics.get(t, opts || {});
  } catch (e) {
    return { found: false, error: String(e.message || e), query: lyrics.candidates(t)[0] || null };
  }
});

/* ---------------- Deep sync (on-device speech recognition for lyrics) ---------------- */

const DEEP_DIR = path.join(DATA, 'deepsync');
let deepProc = null;
let deepIdle = null;
const deepJobs = new Map(); // id -> { resolve, reject }

function deepWorker() {
  clearTimeout(deepIdle);
  if (deepProc) return deepProc;
  deepProc = utilityProcess.fork(path.join(__dirname, 'deepsync.cjs'), [], { serviceName: 'Music Player Deep sync' });
  deepProc.on('message', (m) => {
    if (m.type === 'debug') return console.log('[deepsync]', m.text);
    if (m.type === 'progress') return send('deepsync:progress', m);
    const job = deepJobs.get(m.id);
    if (!job) return;
    deepJobs.delete(m.id);
    if (m.type === 'done') job.resolve(m.words);
    else job.reject(new Error(m.error));
    // Free the model's memory soon after the last job.
    if (!deepJobs.size) deepIdle = setTimeout(stopDeepWorker, 20000);
  });
  deepProc.on('exit', () => {
    deepProc = null;
    for (const [, job] of deepJobs) job.reject(new Error('Deep sync stopped'));
    deepJobs.clear();
  });
  return deepProc;
}

function stopDeepWorker() {
  if (deepProc) deepProc.kill();
  deepProc = null;
}

const deepFile = (id) => path.join(DEEP_DIR, id.replace(/[^a-z0-9]/gi, '') + '.json');

ipcMain.handle('deepsync:get', async (_e, id) => {
  try {
    return JSON.parse(await fsp.readFile(deepFile(id), 'utf8'));
  } catch {
    return null;
  }
});

ipcMain.handle('deepsync:run', async (_e, id, pcm, language) => {
  if (deepJobs.has(id)) return { ok: false, error: 'Already running' };
  try {
    const words = await new Promise((resolve, reject) => {
      deepJobs.set(id, { resolve, reject });
      deepWorker().postMessage({ type: 'run', id, pcm, language, cacheDir: path.join(DATA, 'models') });
    });
    const result = { at: Date.now(), words };
    await fsp.mkdir(DEEP_DIR, { recursive: true });
    await fsp.writeFile(deepFile(id), JSON.stringify(result));
    return { ok: true, result };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

ipcMain.handle('deepsync:cancel', (_e, id) => {
  if (deepProc) deepProc.postMessage({ type: 'cancel', id });
});

ipcMain.handle('deepsync:clear', async (_e, id) => {
  await fsp.rm(deepFile(id), { force: true });
});

/* ---------------- updates + uninstall ---------------- */

ipcMain.handle('app:version', () => app.getVersion());

// Only files from the app's GitHub releases are downloaded and run.
const UPDATE_URL = /^https:\/\/github\.com\/EzanNebiu\/music-player\/releases\/download\/[^?#]+\.exe$/i;

ipcMain.handle('update:install', async (e, { url, size, version }) => {
  if (DEV || !app.isPackaged) return { ok: false, error: 'Updates only work in the installed app' };
  if (typeof url !== 'string' || !UPDATE_URL.test(url)) return { ok: false, error: 'Unexpected download address' };
  const file = path.join(app.getPath('temp'), `Music Player Setup ${String(version).replace(/[^0-9a-z.-]/gi, '')}.exe`);
  try {
    const res = await net.fetch(url);
    if (!res.ok || !res.body) throw new Error(`Download failed (${res.status})`);
    const total = Number(res.headers.get('content-length')) || size || 0;
    const out = fs.createWriteStream(file);
    let got = 0;
    let lastSent = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (!out.write(value)) await new Promise((r) => out.once('drain', r));
      if (total && Date.now() - lastSent > 150) {
        lastSent = Date.now();
        e.sender.send('update:progress', { percent: Math.min(100, (got / total) * 100) });
      }
    }
    await new Promise((r, j) => out.end((err) => (err ? j(err) : r())));
    if (size && got !== size) throw new Error('The download was incomplete');
    e.sender.send('update:progress', { percent: 100 });
    // Silent install over this version, then the installer opens the app again.
    spawn(file, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
    setTimeout(() => app.quit(), 400);
    return { ok: true };
  } catch (err) {
    fs.rm(file, { force: true }, () => {});
    return { ok: false, error: String(err && err.message ? err.message : err) };
  }
});

ipcMain.handle('app:uninstall', () => {
  const exe = path.join(path.dirname(process.execPath), 'Uninstall Music Player.exe');
  if (!app.isPackaged || !fs.existsSync(exe)) return;
  spawn(exe, ['/currentuser'], { detached: true, stdio: 'ignore' }).unref();
  setTimeout(() => app.quit(), 300);
});

ipcMain.handle('app:defaultMusicFolder', () => {
  fs.mkdirSync(MUSIC_DIR, { recursive: true });
  return MUSIC_DIR;
});

ipcMain.handle('library:deleteTracks', async (_e, ids) => {
  const drop = new Set(ids);
  const deleted = [];
  const failed = [];
  for (const t of library.tracks.filter((x) => drop.has(x.id))) {
    try {
      // Recycle Bin, not a permanent delete, so a mistake can be undone.
      if (fs.existsSync(t.path)) await shell.trashItem(t.path);
      deleted.push(t.id);
      await fsp.rm(path.join(ART_DIR, t.id + '.img'), { force: true });
    } catch (e) {
      failed.push({ id: t.id, title: t.title, error: String(e.message || e) });
    }
  }
  const gone = new Set(deleted);
  library.tracks = library.tracks.filter((t) => !gone.has(t.id));
  saveLibrary();
  return { library, deleted, failed };
});

/* ---------------- window ---------------- */

function icon(name) {
  const p = path.join(ASSETS, name);
  return fs.existsSync(p) ? nativeImage.createFromPath(p) : nativeImage.createEmpty();
}

function createWindow() {
  const bounds = readJson(path.join(DATA, 'window.json'), {});
  win = new BrowserWindow({
    width: bounds.width || 1280,
    height: bounds.height || 800,
    x: bounds.x,
    y: bounds.y,
    minWidth: 900,
    minHeight: 560,
    show: false,
    backgroundColor: '#0e0f13',
    icon: icon('icon.png'),
    title: 'Music Player',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0e0f13', symbolColor: '#c9ccd6', height: 40 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Keep playback, track changes and media keys working while minimized.
      backgroundThrottling: false,
      spellcheck: false,
    },
  });
  if (bounds.maximized) win.maximize();
  Menu.setApplicationMenu(null);

  if (DEV) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  win.once('ready-to-show', () => win.show());
  win.on('close', (e) => {
    // Closing while songs download: hide the window and finish them, then quit.
    if (activeDownloads.size && !reallyQuitting) {
      e.preventDefault();
      finishThenQuit = true;
      win.hide();
      notify('Still downloading', `Music Player will finish ${activeDownloads.size === 1 ? 'the download' : `${activeDownloads.size} downloads`} in the background, then close.`);
      return;
    }
    try {
      const b = win.getNormalBounds();
      writeJsonAtomic(path.join(DATA, 'window.json'), { ...b, maximized: win.isMaximized() });
    } catch {}
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://localhost:5173') && !url.startsWith('file:')) e.preventDefault();
  });
  win.webContents.on('before-input-event', (_e, input) => {
    if (input.key === 'F12' && input.type === 'keyDown') win.webContents.toggleDevTools();
  });
}

app.on('second-instance', () => {
  if (!win) return;
  finishThenQuit = false;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

app.whenReady().then(() => {
  protocol.handle('mp', handleMedia);
  ensureMusicFolder();
  // Lets the page list audio output devices (with names) so you can pick Bluetooth headphones etc.
  session.defaultSession.setPermissionCheckHandler((_wc, permission) =>
    ['media', 'speaker-selection', 'audio-output'].includes(permission) || permission === 'clipboard-sanitized-write',
  );
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) =>
    cb(['media', 'speaker-selection', 'clipboard-sanitized-write'].includes(permission)),
  );
  createWindow();
  // Pick up files added/removed while the app was closed.
  setTimeout(async () => {
    try {
      if (library.folders.length) await scanAll();
    } catch (e) {
      console.error('scan', e);
    }
    // Then quietly fill in lyrics for the rest of the library (cached ones are skipped instantly).
    setTimeout(() => queueLyrics(library.tracks.map((t) => t.id)), 20000);
  }, 1500);
});

app.on('before-quit', () => {
  reallyQuitting = true;
  flushWrites();
  stopDeepWorker();
});
app.on('window-all-closed', () => app.quit());
