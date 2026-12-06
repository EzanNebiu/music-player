import { useState, useEffect } from 'react';
import type { Playlist, Track } from '../types';
import * as store from '../lib/store';

export function usePlaylists() {
  const [playlists, setPlaylists] = useState<Playlist[]>([]);

  useEffect(() => {
    loadPlaylists();
  }, []);

  async function loadPlaylists() {
    const saved = await store.getPlaylists();
    setPlaylists(saved);
  }

  async function create(name: string) {
    const newPlaylist = await store.createPlaylist(name);
    setPlaylists(prev => [...prev, newPlaylist]);
  }

  async function remove(id: string) {
    await store.deletePlaylist(id);
    setPlaylists(prev => prev.filter(p => p.id !== id));
  }

  async function rename(id: string, newName: string) {
    await store.updatePlaylist(id, { name: newName });
    setPlaylists(prev =>
      prev.map(p => (p.id === id ? { ...p, name: newName } : p))
    );
  }

  async function addTrack(playlistId: string, track: Track) {
    const playlist = playlists.find(p => p.id === playlistId);
    if (playlist) {
      const updatedTracks = [...playlist.tracks, track];
      await store.updatePlaylist(playlistId, { tracks: updatedTracks });
      setPlaylists(prev =>
        prev.map(p =>
          p.id === playlistId ? { ...p, tracks: updatedTracks } : p
        )
      );
    }
  }

  async function removeTrack(playlistId: string, trackId: string) {
    const playlist = playlists.find(p => p.id === playlistId);
    if (playlist) {
      const updatedTracks = playlist.tracks.filter(t => t.id !== trackId);
      await store.updatePlaylist(playlistId, { tracks: updatedTracks });
      setPlaylists(prev =>
        prev.map(p =>
          p.id === playlistId ? { ...p, tracks: updatedTracks } : p
        )
      );
    }
  }

  async function reorderTracks(playlistId: string, fromIndex: number, toIndex: number) {
    const playlist = playlists.find(p => p.id === playlistId);
    if (playlist) {
      const tracks = [...playlist.tracks];
      const [moved] = tracks.splice(fromIndex, 1);
      tracks.splice(toIndex, 0, moved);
      
      await store.updatePlaylist(playlistId, { tracks });
      setPlaylists(prev =>
        prev.map(p =>
          p.id === playlistId ? { ...p, tracks } : p
        )
      );
    }
  }

  return {
    playlists,
    create,
    remove,
    rename,
    addTrack,
    removeTrack,
    reorderTracks,
  };
}
