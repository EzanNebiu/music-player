import { WrappedBanner } from './WrappedBanner';
import { useState } from 'react';
import { Download, Library, Settings, Pencil, Play, Plus, Shuffle, Trash2 } from 'lucide-react';
import { player, usePlayer } from '../lib/player';
import { addToPlaylist, createPlaylist, deletePlaylist, getData, renamePlaylist, useData } from '../lib/store';
import { confirmDialog, openMenu, prompt } from '../lib/ui';
import { plural } from '../lib/utils';
import type { Playlist } from '../types';
import { Mosaic } from './Art';
import { DRAG_TYPE, Equalizer } from './TrackList';

export type View = { kind: 'library' } | { kind: 'downloads' } | { kind: 'settings' } | { kind: 'playlist'; id: string };

function NavItem({ active, icon, label, onClick, badge }: { active: boolean; icon: React.ReactNode; label: string; onClick: () => void; badge?: number }) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-3 h-10 px-3 rounded-lg font-semibold transition-colors ${
        active ? 'bg-bg-active text-ink' : 'text-ink-soft hover:text-ink hover:bg-bg-hover'
      }`}
    >
      <span className="[&>svg]:w-5 [&>svg]:h-5">{icon}</span>
      <span className="flex-1 text-left">{label}</span>
      {!!badge && <span className="min-w-5 h-5 px-1.5 rounded-full bg-accent text-white text-[11px] flex items-center justify-center">{badge}</span>}
    </button>
  );
}

function trackIdsOf(p: Playlist) {
  const byId = getData().byId;
  return p.trackIds.filter((id) => byId.has(id));
}

export function Sidebar({ view, setView }: { view: View; setView: (v: View) => void }) {
  const playlists = useData((d) => d.playlists);
  const byId = useData((d) => d.byId);
  const activeDownloads = useData((d) => d.downloads.filter((x) => x.stage !== 'done' && x.stage !== 'error').length);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const currentId = usePlayer((s) => s.queue[s.index]);
  const sourceKey = usePlayer((s) => s.source.join(','));
  const [dropOn, setDropOn] = useState<string | null>(null);

  async function newPlaylist() {
    const name = await prompt('New playlist', '', 'Create');
    if (name) setView({ kind: 'playlist', id: createPlaylist(name) });
  }

  function menu(e: React.MouseEvent, p: Playlist) {
    e.preventDefault();
    const ids = trackIdsOf(p);
    openMenu(e, [
      { label: 'Play', icon: <Play />, disabled: !ids.length, onClick: () => player.playList(ids) },
      { label: 'Shuffle', icon: <Shuffle />, disabled: !ids.length, onClick: () => player.shufflePlay(ids) },
      { separator: true },
      {
        label: 'Rename',
        icon: <Pencil />,
        onClick: async () => {
          const name = await prompt('Rename playlist', p.name);
          if (name) renamePlaylist(p.id, name);
        },
      },
      {
        label: 'Delete',
        icon: <Trash2 />,
        danger: true,
        onClick: async () => {
          if (await confirmDialog('Delete playlist?', `"${p.name}" will be deleted. Your songs stay in the library.`, 'Delete', true)) {
            deletePlaylist(p.id);
            if (view.kind === 'playlist' && view.id === p.id) setView({ kind: 'library' });
          }
        },
      },
    ]);
  }

  return (
    <aside className="w-[248px] shrink-0 flex flex-col bg-bg-panel border-r border-line min-h-0">
      <nav className="p-3 space-y-0.5">
        <NavItem active={view.kind === 'library'} icon={<Library />} label="Library" onClick={() => setView({ kind: 'library' })} />
        <NavItem
          active={view.kind === 'downloads'}
          icon={<Download />}
          label="Downloads"
          badge={activeDownloads}
          onClick={() => setView({ kind: 'downloads' })}
        />
        <div className="pt-2">
          <WrappedBanner compact />
        </div>
      </nav>
      <div className="flex items-center justify-between px-6 pt-3 pb-2">
        <span className="text-[12px] uppercase tracking-widest text-ink-faint font-semibold">Playlists</span>
        <button className="icon-btn w-7 h-7" onClick={newPlaylist} aria-label="New playlist" title="New playlist">
          <Plus className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3 space-y-0.5">
        {playlists.length === 0 && (
          <button
            onClick={newPlaylist}
            className="w-full text-left rounded-lg border border-dashed border-line p-3 text-ink-faint hover:text-ink hover:border-ink-faint"
          >
            Create your first playlist
          </button>
        )}
        {playlists.map((p) => {
          const tracks = p.trackIds.map((id) => byId.get(id)).filter((t) => !!t);
          const active = view.kind === 'playlist' && view.id === p.id;
          // "Now playing from this playlist" marker.
          const playingHere = !!currentId && tracks.length > 0 && sourceKey === tracks.map((t) => t!.id).join(',');
          return (
            <button
              key={p.id}
              onClick={() => setView({ kind: 'playlist', id: p.id })}
              onDoubleClick={() => tracks.length && player.playList(trackIdsOf(p))}
              onContextMenu={(e) => menu(e, p)}
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
                setDropOn(p.id);
              }}
              onDragLeave={() => setDropOn((d) => (d === p.id ? null : d))}
              onDrop={(e) => {
                setDropOn(null);
                const raw = e.dataTransfer.getData(DRAG_TYPE);
                if (!raw) return;
                e.preventDefault();
                const { ids, from } = JSON.parse(raw) as { ids: string[]; from: string | null };
                if (from !== p.id) addToPlaylist(p.id, ids);
              }}
              className={`w-full flex items-center gap-3 p-1.5 pr-2 rounded-lg text-left transition-colors ${
                dropOn === p.id ? 'bg-accent-soft ring-1 ring-accent' : active ? 'bg-bg-active' : 'hover:bg-bg-hover'
              }`}
            >
              <Mosaic tracks={tracks as any} className="w-10 h-10 rounded-md shrink-0" size={40} />
              <span className="flex-1 min-w-0">
                <span className={`block truncate font-medium ${playingHere ? 'text-accent' : 'text-ink'}`}>{p.name}</span>
                <span className="block truncate text-[12px] text-ink-faint">{plural(tracks.length, 'song')}</span>
              </span>
              {playingHere && <Equalizer playing={isPlaying} />}
            </button>
          );
        })}
      </div>
      <div className="p-3 border-t border-line">
        <NavItem active={view.kind === 'settings'} icon={<Settings />} label="Settings" onClick={() => setView({ kind: 'settings' })} />
      </div>
    </aside>
  );
}
