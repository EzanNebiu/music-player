export interface Track {
  id: string;
  file_path: string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  album_art?: string;
}

export interface Playlist {
  id: string;
  name: string;
  tracks: Track[];
  createdAt: number;
  updatedAt: number;
}

export type LoopMode = 'off' | 'all' | 'one';

export interface PlaybackState {
  is_playing: boolean;
  current_track: Track | null;
  position: number;
  volume: number;
  is_shuffled: boolean;
  loop_mode: LoopMode;
}

export interface ScanProgress {
  current_file: string;
  files_scanned: number;
  total_files: number;
}

export interface DownloadProgress {
  downloadId: string;
  url: string;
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

export interface AppSettings {
  volume: number;
  lastPlayedTrackId?: string;
  lastPlayedPosition?: number;
  theme: 'light' | 'dark' | 'system';
}
