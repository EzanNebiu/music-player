import { load, Store } from '@tauri-apps/plugin-store';
import type { Playlist, AppSettings } from '../types';

let store: Store | null = null;

async function getStore(): Promise<Store> {
  if (!store) {
    store = await load('settings.json', { autoSave: false });
  }
  return store;
}

/**
 * Get all playlists
 */
export async function getPlaylists(): Promise<Playlist[]> {
  const s = await getStore();
  const playlists = await s.get<Playlist[]>('playlists');
  return playlists || [];
}

/**
 * Save playlists
 */
export async function savePlaylists(playlists: Playlist[]): Promise<void> {
  const s = await getStore();
  await s.set('playlists', playlists);
  await s.save();
}

/**
 * Create a new playlist
 */
export async function createPlaylist(name: string): Promise<Playlist> {
  const playlists = await getPlaylists();
  const newPlaylist: Playlist = {
    id: `playlist-${Date.now()}`,
    name,
    tracks: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  playlists.push(newPlaylist);
  await savePlaylists(playlists);
  return newPlaylist;
}

/**
 * Update a playlist
 */
export async function updatePlaylist(playlistId: string, updates: Partial<Omit<Playlist, 'id' | 'createdAt'>>): Promise<void> {
  const playlists = await getPlaylists();
  const index = playlists.findIndex(p => p.id === playlistId);
  if (index !== -1) {
    playlists[index] = {
      ...playlists[index],
      ...updates,
      updatedAt: Date.now(),
    };
    await savePlaylists(playlists);
  }
}

/**
 * Delete a playlist
 */
export async function deletePlaylist(playlistId: string): Promise<void> {
  const playlists = await getPlaylists();
  const filtered = playlists.filter(p => p.id !== playlistId);
  await savePlaylists(filtered);
}

/**
 * Get app settings
 */
export async function getSettings(): Promise<AppSettings> {
  const s = await getStore();
  const settings = await s.get<AppSettings>('settings');
  return settings || {
    volume: 0.8,
    theme: 'system',
  };
}

/**
 * Save app settings
 */
export async function saveSettings(settings: AppSettings): Promise<void> {
  const s = await getStore();
  await s.set('settings', settings);
  await s.save();
}

/**
 * Get library (all scanned tracks)
 */
export async function getLibrary() {
  const s = await getStore();
  const library = await s.get<any[]>('library');
  return library || [];
}

/**
 * Save library
 */
export async function saveLibrary(tracks: any[]): Promise<void> {
  const s = await getStore();
  await s.set('library', tracks);
  await s.save();
}

/**
 * Get the list of folders that have been scanned into the library
 */
export async function getLibraryFolders(): Promise<string[]> {
  const s = await getStore();
  const folders = await s.get<string[]>('libraryFolders');
  return folders || [];
}

/**
 * Save the list of scanned library folders
 */
export async function saveLibraryFolders(folders: string[]): Promise<void> {
  const s = await getStore();
  await s.set('libraryFolders', folders);
  await s.save();
}
