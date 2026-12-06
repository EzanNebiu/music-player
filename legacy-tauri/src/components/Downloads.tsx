import { useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import {
  Download,
  Link as LinkIcon,
  FolderOpen,
  CheckCircle2,
  XCircle,
  Loader2,
  Trash2,
} from 'lucide-react';
import type { DownloadItem } from '../types';

interface DownloadsProps {
  folders: string[];
  downloads: DownloadItem[];
  onDownload: (url: string, outputDir: string, embedMetadata: boolean) => void;
  onClearCompleted: () => void;
  onDismiss: (id: string) => void;
}

export function Downloads({
  folders,
  downloads,
  onDownload,
  onClearCompleted,
  onDismiss,
}: DownloadsProps) {
  const [url, setUrl] = useState('');
  const [selectedFolder, setSelectedFolder] = useState<string>(folders[0] || '');
  const [embedMetadata, setEmbedMetadata] = useState(true);

  async function handleChooseFolder() {
    const selected = await open({
      directory: true,
      multiple: false,
      title: 'Select Download Folder',
    });
    if (selected && typeof selected === 'string') {
      setSelectedFolder(selected);
    }
  }

  function handleSubmit() {
    if (!url.trim()) return;
    if (!selectedFolder) {
      alert('Please choose a destination folder first.');
      return;
    }
    onDownload(url.trim(), selectedFolder, embedMetadata);
    setUrl('');
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="p-6 border-b border-text-tertiary/10">
        <h2 className="text-lg font-semibold mb-1">Download Music</h2>
        <p className="text-sm text-text-secondary mb-4">
          Paste a YouTube, SoundCloud, or other supported URL. Audio will be downloaded as MP3
          via yt-dlp and added to your library.
        </p>

        <div className="flex gap-2 mb-3">
          <div className="flex-1 relative">
            <LinkIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-text-tertiary" />
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSubmit();
              }}
              placeholder="https://www.youtube.com/watch?v=..."
              className="w-full bg-surface-raised border border-text-tertiary/20 rounded-win pl-9 pr-3 py-2 text-sm focus:outline-none focus:border-accent"
            />
          </div>
          <button onClick={handleSubmit} className="btn-primary flex items-center gap-2 px-4">
            <Download className="w-4 h-4" />
            Download
          </button>
        </div>

        <div className="flex items-center gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            <span className="text-xs text-text-tertiary uppercase tracking-wider">Save to</span>
            {folders.length > 0 ? (
              <select
                value={selectedFolder}
                onChange={(e) => setSelectedFolder(e.target.value)}
                className="bg-surface-raised border border-text-tertiary/20 rounded-win px-2 py-1 text-sm max-w-xs truncate focus:outline-none"
              >
                {folders.map((folder) => (
                  <option key={folder} value={folder}>
                    {folder}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-sm text-text-tertiary italic">No folder selected</span>
            )}
            <button
              onClick={handleChooseFolder}
              className="btn-icon p-1.5 flex items-center gap-1 text-xs"
              title="Choose a different folder"
            >
              <FolderOpen className="w-4 h-4" />
              Browse
            </button>
          </div>

          <label className="flex items-center gap-2 text-sm text-text-secondary cursor-pointer">
            <input
              type="checkbox"
              checked={embedMetadata}
              onChange={(e) => setEmbedMetadata(e.target.checked)}
              className="accent-accent"
            />
            Embed title/artist &amp; thumbnail
          </label>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold uppercase tracking-wider text-text-tertiary">
            Queue
          </h3>
          {downloads.some((d) => d.stage === 'done') && (
            <button
              onClick={onClearCompleted}
              className="text-xs text-text-tertiary hover:text-text-primary flex items-center gap-1"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear completed
            </button>
          )}
        </div>

        {downloads.length === 0 ? (
          <p className="text-sm text-text-tertiary italic">No downloads yet.</p>
        ) : (
          <div className="space-y-2">
            {downloads.map((item) => (
              <div
                key={item.id}
                className="bg-surface-raised rounded-win p-3 flex items-center gap-3"
              >
                <div className="shrink-0">
                  {item.stage === 'done' && (
                    <CheckCircle2 className="w-5 h-5 text-green-500" />
                  )}
                  {item.stage === 'error' && <XCircle className="w-5 h-5 text-red-500" />}
                  {item.stage !== 'done' && item.stage !== 'error' && (
                    <Loader2 className="w-5 h-5 animate-spin text-accent" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">
                    {item.title || item.url}
                  </p>
                  <p className="text-xs text-text-tertiary truncate">
                    {item.stage === 'error' ? item.error : item.message}
                  </p>
                  {item.stage !== 'done' && item.stage !== 'error' && (
                    <div className="w-full h-1.5 bg-surface-base rounded-full mt-1.5 overflow-hidden">
                      <div
                        className="h-full bg-accent transition-all"
                        style={{ width: `${Math.min(100, Math.max(0, item.percent))}%` }}
                      />
                    </div>
                  )}
                </div>
                <button
                  onClick={() => onDismiss(item.id)}
                  className="btn-icon p-1 shrink-0"
                  title="Dismiss"
                >
                  <XCircle className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
