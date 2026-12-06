import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Track, PlaybackState, LoopMode, DownloadProgress } from '../types';

/**
 * Tauri command wrapper for scanning a folder for MP3 files
 */
export async function scanFolder(folderPath: string): Promise<Track[]> {
  return await invoke<Track[]>('scan_folder', { folderPath });
}

/**
 * Play a specific track
 */
export async function playTrack(track: Track): Promise<void> {
  await invoke('play_track', { track });
}

/**
 * Pause current playback
 */
export async function pausePlayback(): Promise<void> {
  await invoke('pause_playback');
}

/**
 * Resume playback
 */
export async function resumePlayback(): Promise<void> {
  await invoke('resume_playback');
}

/**
 * Stop playback
 */
export async function stopPlayback(): Promise<void> {
  await invoke('stop_playback');
}

/**
 * Set playback volume (0.0 to 1.0)
 */
export async function setVolume(volume: number): Promise<void> {
  await invoke('set_volume', { volume });
}

/**
 * Get current volume
 */
export async function getVolume(): Promise<number> {
  return await invoke<number>('get_volume');
}

/**
 * Set loop mode
 */
export async function setLoopMode(mode: LoopMode): Promise<void> {
  await invoke('set_loop_mode', { mode });
}

/**
 * Get current playback state
 */
export async function getPlaybackState(): Promise<PlaybackState> {
  return await invoke<PlaybackState>('get_playback_state');
}

/**
 * Listen to playback state changes
 */
export function onPlaybackStateChange(callback: (state: PlaybackState) => void) {
  return listen<PlaybackState>('playback-state', (event) => {
    callback(event.payload);
  });
}

/**
 * Listen to track ended event
 */
export function onTrackEnded(callback: () => void) {
  return listen('track-ended', () => {
    callback();
  });
}

/**
 * Listen to track loop (loop one mode)
 */
export function onTrackLoopOne(callback: (track: Track) => void) {
  return listen<Track>('track-loop-one', (event) => {
    callback(event.payload);
  });
}

/**
 * Listen to scan progress
 */
export function onScanProgress(callback: (progress: { current_file: string; files_scanned: number; total_files: number }) => void) {
  return listen<{ current_file: string; files_scanned: number; total_files: number }>('scan-progress', (event) => {
    callback(event.payload);
  });
}

/**
 * Download audio from a URL (via yt-dlp) and convert it to MP3
 */
export async function downloadAudioFromUrl(
  downloadId: string,
  url: string,
  outputDir: string,
  embedMetadata: boolean
): Promise<Track> {
  return await invoke<Track>('download_audio_from_url', {
    downloadId,
    url,
    outputDir,
    embedMetadata,
  });
}

/**
 * Listen to download progress events
 */
export function onDownloadProgress(callback: (progress: DownloadProgress) => void) {
  return listen<DownloadProgress>('download-progress', (event) => {
    callback(event.payload);
  });
}
