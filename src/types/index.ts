export interface Track {
  id: string;
  path: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  hasArt: boolean;
  /** You picked this cover yourself (kept across rescans). */
  customArt?: boolean;
  /** Changes whenever the cover changes, so the picture refreshes. */
  artV?: number;
  addedAt: number;
}

export interface Library {
  folders: string[];
  tracks: Track[];
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export type LoopMode = 'off' | 'all' | 'one';

export interface SavedPlayerState {
  queue: string[];
  source: string[];
  index: number;
  position: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  loop: LoopMode;
  sinkId: string;
  showQueue?: boolean;
}

export interface DownloadProgress {
  id: string;
  stage: 'preparing' | 'downloading' | 'converting' | 'done' | 'error';
  percent: number;
  message: string;
}

export interface DownloadItem {
  id: string;
  url: string;
  title?: string;
  stage: DownloadProgress['stage'] | 'queued';
  percent: number;
  message: string;
  error?: string;
}

export interface ScanProgress {
  done: number;
  total: number;
}

export interface LyricsResult {
  found: boolean;
  synced?: string;
  plain?: string;
  instrumental?: boolean;
  trackName?: string;
  artistName?: string;
  /** Length of the song version the timings belong to. */
  duration?: number;
  error?: string;
  query?: { artist: string; title: string } | null;
}

export interface HeardWord {
  t: number;
  end: number;
  text: string;
}
export interface DeepSyncResult {
  at: number;
  words: HeardWord[];
}
export interface DeepSyncProgress {
  id: string;
  stage: 'download' | 'listen';
  percent: number;
}

export interface MusicApi {
  load(): Promise<{ library: Library; playlists: Playlist[]; state: SavedPlayerState | null }>;
  addFolder(): Promise<Library | null>;
  removeFolder(folder: string): Promise<Library>;
  rescan(): Promise<Library>;
  setDuration(id: string, duration: number): Promise<void>;
  savePlaylists(list: Playlist[]): Promise<void>;
  saveState(state: SavedPlayerState): Promise<void>;
  pickFolder(title?: string): Promise<string | null>;
  defaultMusicFolder(): Promise<string>;
  /** title: shown in the download notification; notify: say "Downloaded" when done (not for playlist syncs, which sum up). */
  download(job: { id: string; url: string; folder: string; embedMetadata: boolean; title?: string; notify?: boolean }): Promise<
    { ok: true; track: Track } | { ok: false; error: string }
  >;
  showInFolder(id: string): Promise<void>;
  /** yt-dlp's --flat-playlist -J output for an online playlist. */
  listPlaylist(url: string): Promise<{ ok: boolean; json?: string; error?: string }>;
  deepSyncGet(id: string): Promise<DeepSyncResult | null>;
  deepSyncRun(id: string, pcm: Float32Array, language: string | null): Promise<{ ok: true; result: DeepSyncResult } | { ok: false; error: string }>;
  deepSyncCancel(id: string): Promise<void>;
  deepSyncClear(id: string): Promise<void>;
  onDeepSync(cb: (p: DeepSyncProgress) => void): () => void;
  setCover(ids: string[]): Promise<Library | null>;
  resetCover(ids: string[]): Promise<Library>;
  lyrics(id: string, opts?: { force?: boolean; override?: { artist: string; title: string } }): Promise<LyricsResult>;
  /** Songs with their lyrics saved on this device (usable offline). */
  lyricsOffline(): Promise<{ saved: number; total: number; running: boolean }>;
  /** Fetch and save the lyrics of every song now. */
  lyricsSaveAll(): Promise<void>;
  /** Listening history for Wrapped (one JSON file per year, on this device). */
  historyLoad(year: number): Promise<string | null>;
  /** A system notification. */
  notify(title: string, body: string): Promise<void>;
  /** Synced playlists as a file the phone's background check can read (phone only; Windows keeps them in the app). */
  syncedLoad?(): Promise<string | null>;
  syncedSave?(text: string): Promise<void>;
  /** Phone: notification permission and Android's battery limits, for downloading in the background. */
  backgroundStatus?(): Promise<{ notifications: boolean; background: boolean }>;
  requestNotifications?(): Promise<boolean>;
  requestBackground?(): Promise<void>;
  /** Phone: check synced playlists every `hours` hours while the app is closed (0 = stop). */
  scheduleSync?(hours: number): Promise<void>;
  historySave(year: number, text: string): Promise<void>;
  deleteTracks(ids: string[]): Promise<{ library: Library; deleted: string[]; failed: { id: string; title: string; error: string }[] }>;
  pickBackground(): Promise<string | null>;
  listBackgrounds(): Promise<string[]>;
  setTitleBar(color: string, symbolColor: string): Promise<void>;
  appVersion(): Promise<string>;
  /** Download the new version and start installing it (Windows: the app closes and reopens updated). */
  installUpdate(o: { url: string; size: number; version: string }): Promise<{ ok: boolean; error?: string }>;
  onUpdateProgress(cb: (p: { percent: number }) => void): () => void;
  /** Windows only: run the uninstaller. */
  uninstall?(): Promise<void>;
  onLibrary(cb: (lib: Library) => void): () => void;
  onScan(cb: (p: ScanProgress | null) => void): () => void;
  onDownload(cb: (p: DownloadProgress) => void): () => void;
}

declare global {
  interface Window {
    music: MusicApi;
  }
}
