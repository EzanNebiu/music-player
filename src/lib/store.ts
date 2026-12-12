import { useSyncExternalStore } from 'react';
import type { DownloadItem, Library, Playlist, ScanProgress, Track } from '../types';
import { player } from './player';
import { toast } from './toast';
import { plural } from './utils';
import { confirmDialog } from './ui';
import { IS_ANDROID } from './platform';

const BIN = IS_ANDROID ? "the phone's trash" : 'the Recycle Bin';

export interface AppData {
  loaded: boolean;
  library: Library;
  byId: Map<string, Track>;
  playlists: Playlist[];
  scan: ScanProgress | null;
  scanning: boolean;
  downloads: DownloadItem[];
}

let data: AppData = {
  loaded: false,
  library: { folders: [], tracks: [] },
  byId: new Map(),
  playlists: [],
  scan: null,
  scanning: false,
  downloads: [],
};
const listeners = new Set<() => void>();

function set(patch: Partial<AppData>) {
  data = { ...data, ...patch };
  for (const l of listeners) l();
}

export function useData<T>(select: (d: AppData) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => select(data),
  );
}

export const getData = () => data;

/** Run `l` whenever the library or playlists change (outside React). */
export function subscribeData(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

function setLibrary(library: Library) {
  set({ library, byId: new Map(library.tracks.map((t) => [t.id, t])) });
  player.setTracks(library.tracks);
}

export async function init() {
  const api = window.music;
  api.onLibrary((lib) => setLibrary(lib));
  api.onScan((p) => set({ scan: p, scanning: !!p }));
  api.onDownload((p) =>
    set({
      downloads: data.downloads.map((d) =>
        d.id === p.id ? { ...d, stage: p.stage, percent: p.percent, message: p.message } : d,
      ),
    }),
  );
  const { library, playlists, state } = await api.load();
  setLibrary(library);
  set({ playlists, loaded: true });
  player.restore(state);
}

/* ---------- library ---------- */

export async function addFolder() {
  set({ scanning: true });
  try {
    const before = data.library.tracks.length;
    const lib = await window.music.addFolder();
    if (lib) {
      setLibrary(lib);
      const added = lib.tracks.length - before;
      toast(added > 0 ? `Added ${plural(added, 'song')}` : 'No new songs found in that folder');
    }
  } catch (e) {
    toast(`Couldn't scan folder: ${String(e)}`, 'error');
  } finally {
    set({ scanning: false, scan: null });
  }
}

export async function removeFolder(folder: string) {
  setLibrary(await window.music.removeFolder(folder));
  toast('Folder removed from library');
}

export async function rescan() {
  set({ scanning: true });
  try {
    setLibrary(await window.music.rescan());
    toast('Library is up to date');
  } finally {
    set({ scanning: false, scan: null });
  }
}

/** Delete songs from disk (to the Recycle Bin) after asking. Returns true when something was deleted. */
export async function deleteSongs(ids: string[]): Promise<boolean> {
  if (!ids.length) return false;
  const first = data.byId.get(ids[0]);
  const ok = await confirmDialog(
    ids.length === 1 ? 'Delete song?' : `Delete ${ids.length} songs?`,
    (ids.length === 1 ? `"${first?.title ?? 'This song'}" will be` : 'These songs will be') +
      ` removed from your library and playlists, and ${ids.length === 1 ? 'the file' : 'the files'} moved to ${BIN}.`,
    'Delete',
    true,
  );
  if (!ok) return false;
  player.releaseTracks(ids);
  const r = await window.music.deleteTracks(ids);
  setLibrary(r.library);
  if (r.deleted.length) {
    const gone = new Set(r.deleted);
    if (data.playlists.some((p) => p.trackIds.some((t) => gone.has(t))))
      savePlaylists(data.playlists.map((p) => (p.trackIds.some((t) => gone.has(t)) ? { ...p, trackIds: p.trackIds.filter((t) => !gone.has(t)), updatedAt: Date.now() } : p)));
    toast(r.deleted.length === 1 ? `Song moved to ${BIN}` : `${r.deleted.length} songs moved to ${BIN}`);
  }
  if (r.failed.length) {
    const what = r.failed.length === 1 ? `"${r.failed[0].title}"` : plural(r.failed.length, 'song');
    toast(`Couldn't delete ${what}: ${r.failed[0].error}`, 'error', 6000);
  }
  return r.deleted.length > 0;
}

/* ---------- playlists ---------- */

function savePlaylists(playlists: Playlist[]) {
  set({ playlists });
  void window.music.savePlaylists(playlists);
}

/* ---------- Favorites: a playlist that's always first, filled from the ♥ buttons ---------- */

export const FAVORITES = 'favorites';

export function isFavorite(id: string | undefined) {
  return !!id && !!data.playlists.find((p) => p.id === FAVORITES)?.trackIds.includes(id);
}

export function useIsFavorite(id: string | undefined) {
  return useData((d) => !!id && !!d.playlists.find((p) => p.id === FAVORITES)?.trackIds.includes(id));
}

/** ♥ a song (newest first in Favorites), or un-♥ it. Returns whether it's a favorite now. */
export function toggleFavorite(id: string, quiet = false): boolean {
  const fav = data.playlists.find((p) => p.id === FAVORITES);
  const now = Date.now();
  if (!fav) {
    savePlaylists([{ id: FAVORITES, name: 'Favorites', trackIds: [id], createdAt: now, updatedAt: now }, ...data.playlists]);
    if (!quiet) toast('Added to Favorites');
    return true;
  }
  const on = fav.trackIds.includes(id);
  const trackIds = on ? fav.trackIds.filter((x) => x !== id) : [id, ...fav.trackIds];
  // Favorites stays at the top of your playlists.
  savePlaylists([{ ...fav, trackIds, updatedAt: now }, ...data.playlists.filter((p) => p.id !== FAVORITES)]);
  if (!quiet) toast(on ? 'Removed from Favorites' : 'Added to Favorites');
  return !on;
}

function updatePlaylist(id: string, fn: (p: Playlist) => Playlist) {
  savePlaylists(data.playlists.map((p) => (p.id === id ? { ...fn(p), updatedAt: Date.now() } : p)));
}

export function createPlaylist(name: string, trackIds: string[] = []): string {
  const id = `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();
  savePlaylists([...data.playlists, { id, name: name.trim() || 'New playlist', trackIds: [...new Set(trackIds)], createdAt: now, updatedAt: now }]);
  if (trackIds.length) toast(`Added ${plural(trackIds.length, 'song')} to ${name}`);
  return id;
}

export function renamePlaylist(id: string, name: string) {
  if (!name.trim()) return;
  updatePlaylist(id, (p) => ({ ...p, name: name.trim() }));
}

export function deletePlaylist(id: string) {
  savePlaylists(data.playlists.filter((p) => p.id !== id));
}

export function addToPlaylist(id: string, trackIds: string[]) {
  const p = data.playlists.find((x) => x.id === id);
  if (!p) return;
  const have = new Set(p.trackIds);
  const fresh = trackIds.filter((t, i) => !have.has(t) && trackIds.indexOf(t) === i);
  if (!fresh.length) {
    toast(trackIds.length === 1 ? `Already in ${p.name}` : `Those songs are already in ${p.name}`);
    return;
  }
  updatePlaylist(id, (x) => ({ ...x, trackIds: [...x.trackIds, ...fresh] }));
  toast(`Added ${fresh.length === 1 ? 'to' : `${plural(fresh.length, 'song')} to`} ${p.name}`);
}

/** Add without messages (synced playlists). Returns false if the playlist is gone. */
export function addToPlaylistQuietly(id: string, trackIds: string[]) {
  const p = data.playlists.find((x) => x.id === id);
  if (!p) return false;
  const have = new Set(p.trackIds);
  const fresh = trackIds.filter((t, i) => !have.has(t) && trackIds.indexOf(t) === i);
  if (fresh.length) updatePlaylist(id, (x) => ({ ...x, trackIds: [...x.trackIds, ...fresh] }));
  return true;
}

export function removeFromPlaylist(id: string, trackIds: string[]) {
  const drop = new Set(trackIds);
  updatePlaylist(id, (p) => ({ ...p, trackIds: p.trackIds.filter((t) => !drop.has(t)) }));
}

/** Move the given tracks so they sit before `beforeId` (or at the end when null). */
export function moveInPlaylist(id: string, moving: string[], beforeId: string | null) {
  updatePlaylist(id, (p) => {
    const set = new Set(moving);
    const rest = p.trackIds.filter((t) => !set.has(t));
    const ordered = p.trackIds.filter((t) => set.has(t));
    let at = beforeId ? rest.indexOf(beforeId) : rest.length;
    if (at < 0) at = rest.length;
    return { ...p, trackIds: [...rest.slice(0, at), ...ordered, ...rest.slice(at)] };
  });
}

/* ---------- downloads ---------- */

export async function startDownload(url: string, folder: string, embedMetadata: boolean, quiet = false, title?: string) {
  const id = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  set({ downloads: [{ id, url, title, stage: 'queued', percent: 0, message: 'Starting...' }, ...data.downloads] });
  const r = await window.music.download({ id, url, folder, embedMetadata, title, notify: !quiet });
  set({
    downloads: data.downloads.map((d) =>
      d.id !== id
        ? d
        : r.ok
          ? { ...d, stage: 'done', percent: 100, message: 'Added to your library', title: r.track.title }
          : { ...d, stage: 'error', message: 'Failed', error: r.error },
    ),
  });
  if (r.ok && !quiet) toast(`Downloaded "${r.track.title}"`);
  return r;
}

export function dismissDownload(id: string) {
  set({ downloads: data.downloads.filter((d) => d.id !== id) });
}

export function clearFinishedDownloads() {
  set({ downloads: data.downloads.filter((d) => d.stage !== 'done' && d.stage !== 'error') });
}
