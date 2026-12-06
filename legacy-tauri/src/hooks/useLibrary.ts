import { useState, useEffect } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import type { Track, ScanProgress } from '../types';
import * as tauriApi from '../lib/tauri';
import * as store from '../lib/store';

export function useLibrary() {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [folders, setFolders] = useState<string[]>([]);

  // Load library from store on mount
  useEffect(() => {
    loadLibrary();
    loadFolders();
  }, []);

  async function loadLibrary() {
    const savedTracks = await store.getLibrary();
    setTracks(savedTracks);
  }

  async function loadFolders() {
    const savedFolders = await store.getLibraryFolders();
    setFolders(savedFolders);
  }

  // Listen to scan progress
  useEffect(() => {
    const unsubscribe = tauriApi.onScanProgress((progress) => {
      setScanProgress(progress);
    });

    return () => {
      unsubscribe.then(fn => fn());
    };
  }, []);

  async function scanFolder() {
    try {
      console.log('Opening folder picker...');
      const selected = await open({
        directory: true,
        multiple: false,
        title: 'Select Music Folder',
      });

      console.log('Selected folder:', selected);

      if (selected && typeof selected === 'string') {
        setIsScanning(true);
        setScanProgress(null);

        console.log('Starting scan of folder:', selected);
        const scannedTracks = await tauriApi.scanFolder(selected);
        console.log('Scanned tracks:', scannedTracks.length);
        
        // Merge with existing library (avoid duplicates by file path)
        const existingPaths = new Set(tracks.map(t => t.file_path));
        const newTracks = scannedTracks.filter(t => !existingPaths.has(t.file_path));
        const updatedLibrary = [...tracks, ...newTracks];
        
        setTracks(updatedLibrary);
        await store.saveLibrary(updatedLibrary);

        // Track this folder so it can be offered as a download destination
        setFolders((prev) => {
          if (prev.includes(selected)) return prev;
          const updated = [...prev, selected];
          store.saveLibraryFolders(updated);
          return updated;
        });

        setIsScanning(false);
        setScanProgress(null);
        console.log('Scan complete. Total tracks:', updatedLibrary.length);
      } else {
        console.log('No folder selected or cancelled');
      }
    } catch (error) {
      console.error('Failed to scan folder:', error);
      alert('Error scanning folder: ' + error);
      setIsScanning(false);
      setScanProgress(null);
    }
  }

  /**
   * Add a single track (e.g. from a completed download) to the library,
   * avoiding duplicates by file path.
   */
  async function addTrack(track: Track) {
    setTracks((prev) => {
      if (prev.some((t) => t.file_path === track.file_path)) return prev;
      const updated = [...prev, track];
      store.saveLibrary(updated);
      return updated;
    });
  }

  /**
   * Register a folder as a known library folder (used as a download destination)
   * without triggering a full rescan.
   */
  async function registerFolder(folder: string) {
    setFolders((prev) => {
      if (prev.includes(folder)) return prev;
      const updated = [...prev, folder];
      store.saveLibraryFolders(updated);
      return updated;
    });
  }

  return {
    tracks,
    isScanning,
    scanProgress,
    scanFolder,
    folders,
    addTrack,
    registerFolder,
  };
}
