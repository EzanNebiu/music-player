import { useEffect, useRef, useState } from 'react';
import type { DownloadItem, DownloadProgress, Track } from '../types';
import * as tauriApi from '../lib/tauri';

interface UseDownloadsOptions {
  onTrackDownloaded: (track: Track, folder: string) => void;
}

export function useDownloads({ onTrackDownloaded }: UseDownloadsOptions) {
  const [downloads, setDownloads] = useState<DownloadItem[]>([]);
  const folderByIdRef = useRef<Map<string, string>>(new Map());

  useEffect(() => {
    const unsubscribe = tauriApi.onDownloadProgress((progress: DownloadProgress) => {
      setDownloads((prev) =>
        prev.map((d) =>
          d.id === progress.downloadId
            ? { ...d, stage: progress.stage, percent: progress.percent, message: progress.message }
            : d
        )
      );
    });

    return () => {
      unsubscribe.then((fn) => fn());
    };
  }, []);

  async function addDownload(url: string, outputDir: string, embedMetadata: boolean) {
    const trimmedUrl = url.trim();
    if (!trimmedUrl) return;

    const id = `dl-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    folderByIdRef.current.set(id, outputDir);

    setDownloads((prev) => [
      { id, url: trimmedUrl, stage: 'queued', percent: 0, message: 'Queued...' },
      ...prev,
    ]);

    try {
      const track = await tauriApi.downloadAudioFromUrl(id, trimmedUrl, outputDir, embedMetadata);
      setDownloads((prev) =>
        prev.map((d) =>
          d.id === id
            ? { ...d, stage: 'done', percent: 100, message: 'Complete', title: track.title }
            : d
        )
      );
      onTrackDownloaded(track, outputDir);
    } catch (error) {
      setDownloads((prev) =>
        prev.map((d) =>
          d.id === id
            ? { ...d, stage: 'error', message: 'Failed', error: String(error) }
            : d
        )
      );
    }
  }

  function clearCompleted() {
    setDownloads((prev) => prev.filter((d) => d.stage !== 'done'));
  }

  function dismiss(id: string) {
    setDownloads((prev) => prev.filter((d) => d.id !== id));
  }

  return {
    downloads,
    addDownload,
    clearCompleted,
    dismiss,
  };
}
