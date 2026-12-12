import { useState } from 'react';
import { ListMusic, Loader2, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { addSyncedPlaylist, removeSyncedPlaylist, syncAll, useSynced, type SyncedPlaylist } from '../lib/playlistSync';
import { confirmDialog } from '../lib/ui';

function ago(t?: number) {
  if (!t) return 'not checked yet';
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'checked just now';
  if (m < 60) return `checked ${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `checked ${h} h ago`;
  return `checked ${new Date(t).toLocaleDateString()}`;
}

/** Downloads page: public playlists that are checked for new songs every time the app opens. */
export function SyncedPlaylists({ compact = false }: { compact?: boolean }) {
  const { list, status } = useSynced();
  const [url, setUrl] = useState('');
  const valid = /^https?:\/\/\S+$/i.test(url.trim());
  const busy = !!status;

  function add() {
    if (!valid) return;
    void addSyncedPlaylist(url.trim());
    setUrl('');
  }

  function line(sp: SyncedPlaylist) {
    if (status?.id === sp.id) {
      if (status.stage === 'listing') return 'Checking for new songs...';
      return `Downloading ${status.index} of ${status.count}${status.title ? `: ${status.title}` : ''}`;
    }
    const songs = Object.values(sp.done).filter(Boolean).length;
    const parts = [`${songs}${sp.total ? ` of ${sp.total}` : ''} songs`, ago(sp.lastChecked)];
    return parts.join(' · ');
  }

  return (
    <div className={compact ? '' : 'max-w-3xl'}>
      <div className="flex items-center justify-between mb-1">
        <h2 className="text-[12px] uppercase tracking-widest text-ink-faint font-semibold">Synced playlists</h2>
        {list.length > 0 && (
          <button className="flex items-center gap-1.5 text-ink-faint hover:text-ink text-[12.5px] h-8 disabled:opacity-40" onClick={() => void syncAll()} disabled={busy}>
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Check now
          </button>
        )}
      </div>
      <p className="text-ink-soft text-[13px] mb-3">
        Paste a public YouTube or Spotify playlist link. Every time the app opens it looks for new songs in it and downloads the ones you don&apos;t
        have yet, into a playlist with the same name. Spotify songs are found on YouTube (up to the first 100 songs of a playlist).
      </p>
      <div className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <ListMusic className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
          <input
            className="field h-11 pl-9 rounded-xl"
            placeholder="YouTube or Spotify playlist link"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && add()}
          />
        </div>
        <button className="btn-accent h-11 px-4 shrink-0" disabled={!valid} onClick={add}>
          <Plus className="w-4 h-4" /> {compact ? 'Add' : 'Add playlist'}
        </button>
      </div>
      <div className="mt-3 space-y-2">
        {list.map((sp) => (
          <div key={sp.id} className="flex items-center gap-3 rounded-xl bg-bg-raised px-3 py-2.5">
            <div className="w-9 h-9 rounded-lg bg-accent/15 text-accent flex items-center justify-center shrink-0">
              {status?.id === sp.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <ListMusic className="w-4 h-4" />}
            </div>
            <div className="min-w-0 flex-1">
              <div className="font-medium truncate">{sp.name}</div>
              <div className={`text-[12px] truncate ${sp.lastError && status?.id !== sp.id ? 'text-accent' : 'text-ink-faint'}`} title={sp.lastError || sp.url}>
                {sp.lastError && status?.id !== sp.id ? `Couldn't check: ${sp.lastError}` : line(sp)}
              </div>
            </div>
            <button
              className="icon-btn shrink-0"
              aria-label={`Stop syncing ${sp.name}`}
              title="Stop syncing"
              onClick={async () => {
                if (await confirmDialog(`Stop syncing "${sp.name}"?`, "New songs in it won't be downloaded anymore. The songs you already have and the playlist in the app stay.", 'Stop syncing', true))
                  removeSyncedPlaylist(sp.id);
              }}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
