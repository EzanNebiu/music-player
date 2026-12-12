import { ListPlus } from 'lucide-react';
import { openAddSongs } from './AddSongs';
import { SyncedPlaylists } from './SyncedPlaylists';
import { downloadLink } from '../lib/playlistSync';
import { forwardRef, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FolderOpen,
  FolderPlus,
  Link as LinkIcon,
  Loader2,
  MoreHorizontal,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Shuffle,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { player } from '../lib/player';
import {
  addFolder,
  clearFinishedDownloads,
  deletePlaylist,
  dismissDownload,
  removeFolder,
  renamePlaylist,
  rescan,
  useData,
} from '../lib/store';
import { confirmDialog, openMenu, prompt, type MenuItem } from '../lib/ui';
import { formatTotal, plural } from '../lib/utils';
import type { Track } from '../types';
import { Mosaic } from './Art';
import { TrackList } from './TrackList';

export const SearchBox = forwardRef<HTMLInputElement, { value: string; onChange: (v: string) => void }>(function SearchBox(
  { value, onChange },
  ref,
) {
  return (
    <div className="relative w-56">
      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
      <input
        ref={ref}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && onChange('')}
        placeholder="Search  (Ctrl+F)"
        className="field rounded-full pl-9 pr-8"
      />
      {value && (
        <button className="icon-btn w-6 h-6 absolute right-1.5 top-1/2 -translate-y-1/2" onClick={() => onChange('')} aria-label="Clear search">
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
});

function Header({
  cover,
  kicker,
  title,
  meta,
  actions,
  search,
}: {
  cover: React.ReactNode;
  kicker: string;
  title: string;
  meta: string;
  actions: React.ReactNode;
  search?: React.ReactNode;
}) {
  return (
    <div className="flex items-end gap-6 px-8 pt-6 pb-5">
      <div className="w-40 h-40 rounded-xl overflow-hidden shadow-pop shrink-0">{cover}</div>
      <div className="min-w-0 flex-1">
        <div className="text-[12px] uppercase tracking-widest text-ink-faint font-semibold">{kicker}</div>
        <h1 className="font-display text-[44px] leading-tight font-bold truncate" title={title}>
          {title}
        </h1>
        <div className="text-ink-soft mt-1">{meta}</div>
        <div className="flex items-center gap-2 mt-4 flex-wrap">{actions}</div>
      </div>
      {search && <div className="self-start shrink-0">{search}</div>}
    </div>
  );
}

function totalOf(tracks: Track[]) {
  return tracks.reduce((s, t) => s + (t.duration || 0), 0);
}

/* ---------------- library ---------------- */

export function LibraryView({ query, search }: { query: string; search: React.ReactNode }) {
  const library = useData((d) => d.library);
  const scanning = useData((d) => d.scanning);
  const scan = useData((d) => d.scan);
  const tracks = library.tracks;
  const latest = useMemo(() => [...tracks].sort((a, b) => b.addedAt - a.addedAt).slice(0, 4), [tracks]);
  const total = useMemo(() => totalOf(tracks), [tracks]);
  const allIds = () => [...tracks].sort((a, b) => a.title.localeCompare(b.title)).map((t) => t.id);

  function foldersMenu(e: React.MouseEvent) {
    const items: MenuItem[] = [
      { label: 'Add a music folder...', icon: <FolderPlus />, onClick: () => void addFolder() },
      { label: 'Rescan folders', icon: <RefreshCw />, onClick: () => void rescan(), disabled: !library.folders.length },
    ];
    if (library.folders.length) {
      items.push({ separator: true });
      for (const f of library.folders) {
        items.push({
          label: f.split(/[\\/]/).filter(Boolean).pop() || f,
          hint: '',
          icon: <FolderOpen />,
          submenu: [
            { label: f, disabled: true },
            {
              label: 'Remove from library',
              icon: <Trash2 />,
              danger: true,
              onClick: async () => {
                if (await confirmDialog('Remove folder?', `Songs from "${f}" will be removed from your library. The files on disk aren't touched.`, 'Remove', true))
                  void removeFolder(f);
              },
            },
          ],
        });
      }
    }
    openMenu(e.currentTarget.getBoundingClientRect(), items);
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <Header
        cover={<Mosaic tracks={latest} className="w-full h-full" size={160} />}
        kicker="Your music"
        title="Library"
        meta={
          scanning
            ? scan && scan.total
              ? `Reading songs... ${scan.done} / ${scan.total}`
              : 'Looking for songs...'
            : `${plural(tracks.length, 'song')}${tracks.length ? ` · ${formatTotal(total)}` : ''} · ${plural(library.folders.length, 'folder')}`
        }
        search={search}
        actions={
          <>
            <button className="btn-accent" disabled={!tracks.length} onClick={() => player.playList(allIds())}>
              <Play className="w-4 h-4 fill-current" /> Play
            </button>
            <button className="btn-ghost" disabled={!tracks.length} onClick={() => player.shufflePlay(allIds())}>
              <Shuffle className="w-4 h-4" /> Shuffle
            </button>
            <button className="icon-btn w-9 h-9 bg-bg-raised" onClick={foldersMenu} title="Music folders" aria-label="Music folders">
              {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderOpen className="w-4 h-4" />}
            </button>
          </>
        }
      />
      <TrackList
        tracks={tracks}
        query={query}
        defaultSort="title"
        emptyText={
          <div className="text-center">
            <FolderPlus className="w-12 h-12 mx-auto text-ink-faint mb-4" />
            <div className="font-display text-xl font-semibold mb-1">Add your music</div>
            <div className="text-ink-soft mb-5">Pick a folder with songs (MP3, M4A, FLAC, WAV, OGG).</div>
            <button className="btn-accent" onClick={() => void addFolder()} disabled={scanning}>
              {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <FolderPlus className="w-4 h-4" />} Add a folder
            </button>
          </div>
        }
      />
    </div>
  );
}

/* ---------------- playlist ---------------- */

export function PlaylistView({ id, query, search, onDeleted }: { id: string; query: string; search: React.ReactNode; onDeleted: () => void }) {
  const playlist = useData((d) => d.playlists.find((p) => p.id === id));
  const byId = useData((d) => d.byId);
  const tracks = useMemo(() => (playlist ? playlist.trackIds.map((t) => byId.get(t)).filter((t): t is Track => !!t) : []), [playlist, byId]);
  const total = useMemo(() => totalOf(tracks), [tracks]);
  if (!playlist) return null;
  const ids = tracks.map((t) => t.id);
  const missing = playlist.trackIds.length - tracks.length;

  async function rename() {
    const name = await prompt('Rename playlist', playlist!.name);
    if (name) renamePlaylist(id, name);
  }
  async function remove() {
    if (await confirmDialog('Delete playlist?', `"${playlist!.name}" will be deleted. Your songs stay in the library.`, 'Delete', true)) {
      deletePlaylist(id);
      onDeleted();
    }
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <Header
        cover={<Mosaic tracks={tracks} className="w-full h-full" size={160} />}
        kicker="Playlist"
        title={playlist.name}
        meta={`${plural(tracks.length, 'song')}${tracks.length ? ` · ${formatTotal(total)}` : ''}${missing > 0 ? ` · ${missing} missing from library` : ''}`}
        search={search}
        actions={
          <>
            <button className="btn-accent" disabled={!tracks.length} onClick={() => player.playList(ids)}>
              <Play className="w-4 h-4 fill-current" /> Play
            </button>
            <button className="btn-ghost" disabled={!tracks.length} onClick={() => player.shufflePlay(ids)}>
              <Shuffle className="w-4 h-4" /> Shuffle
            </button>
            <button className="btn-ghost" onClick={() => openAddSongs(id)}>
              <ListPlus className="w-4 h-4" /> Add songs
            </button>
            <button
              className="icon-btn w-9 h-9 bg-bg-raised"
              aria-label="Playlist options"
              onClick={(e) =>
                openMenu(e.currentTarget.getBoundingClientRect(), [
                  { label: 'Rename', icon: <Pencil />, onClick: rename },
                  { label: 'Delete playlist', icon: <Trash2 />, danger: true, onClick: remove },
                ])
              }
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </>
        }
      />
      <TrackList
        tracks={tracks}
        query={query}
        playlistId={id}
        defaultSort="order"
        emptyText={
          <div className="text-center text-ink-soft">
            <div className="font-display text-xl font-semibold text-ink mb-1">This playlist is empty</div>
            Pick songs from your library to fill it.
            <div className="mt-4">
              <button className="btn-accent" onClick={() => openAddSongs(id)}>
                <ListPlus className="w-4 h-4" /> Add songs
              </button>
            </div>
          </div>
        }
      />
    </div>
  );
}

/* ---------------- downloads ---------------- */

export function DownloadsView() {
  const folders = useData((d) => d.library.folders);
  const downloads = useData((d) => d.downloads);
  const [url, setUrl] = useState('');
  const [folder, setFolder] = useState<string>(() => localStorage.getItem('dl-folder') || '');
  const [embed, setEmbed] = useState(true);
  // Default: the "Music Player" folder the app creates in your Music folder.
  const [defaultDir, setDefaultDir] = useState('');
  useEffect(() => {
    void window.music.defaultMusicFolder().then(setDefaultDir);
  }, []);
  const dest = folder || defaultDir || folders[0] || '';
  const valid = /^https?:\/\/\S+$/i.test(url.trim());

  function choose(f: string) {
    setFolder(f);
    localStorage.setItem('dl-folder', f);
  }

  async function browse() {
    const f = await window.music.pickFolder('Save downloads to');
    if (f) choose(f);
  }

  async function submit() {
    if (!valid) return;
    let target = dest;
    if (!target) {
      target = (await window.music.pickFolder('Save downloads to')) || '';
      if (!target) return;
      choose(target);
    }
    void downloadLink(url.trim(), target, embed);
    setUrl('');
  }

  function folderMenu(e: React.MouseEvent) {
    openMenu(e.currentTarget.getBoundingClientRect(), [
      ...[...new Set([dest, ...folders].filter(Boolean))].map((f) => ({ label: f, checked: f === dest, onClick: () => choose(f) })),
      { separator: true },
      { label: 'Choose another folder...', icon: <FolderOpen />, onClick: browse },
    ]);
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-8 pt-8 pb-8">
      <h1 className="font-display text-[34px] font-bold mb-1">Download music</h1>
      <p className="text-ink-soft mb-6 max-w-2xl">
        Paste a YouTube, Spotify, SoundCloud or other link. The audio is saved as an MP3 and added to your library.
      </p>
      <div className="flex gap-2 max-w-3xl">
        <div className="relative flex-1">
          <LinkIcon className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
          <input
            className="field h-11 pl-9 rounded-xl"
            placeholder="https://www.youtube.com/watch?v=..."
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
            autoFocus
          />
        </div>
        <button className="btn-accent h-11 px-5" disabled={!valid} onClick={submit}>
          <Download className="w-4 h-4" /> Download
        </button>
      </div>
      <div className="flex items-center gap-5 mt-3 max-w-3xl text-ink-soft">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-ink-faint">Save to</span>
          <button className="btn-ghost h-8 px-3 font-medium max-w-[420px]" onClick={folderMenu}>
            <FolderOpen className="w-4 h-4 shrink-0" />
            <span className="truncate">{dest || 'Choose a folder'}</span>
            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
        <button className="flex items-center gap-2 hover:text-ink" onClick={() => setEmbed(!embed)} role="switch" aria-checked={embed}>
          <span className={`w-8 h-[18px] rounded-full relative transition-colors ${embed ? 'bg-accent' : 'bg-bg-active'}`}>
            <span className={`absolute top-[2px] w-[14px] h-[14px] rounded-full bg-white transition-all ${embed ? 'left-[16px]' : 'left-[2px]'}`} />
          </span>
          Add title, artist &amp; cover
        </button>
      </div>

      <div className="mt-10">
        <SyncedPlaylists />
      </div>

      <div className="flex items-center justify-between mt-10 mb-3 max-w-3xl">
        <h2 className="text-[12px] uppercase tracking-widest text-ink-faint font-semibold">Downloads</h2>
        {downloads.some((d) => d.stage === 'done' || d.stage === 'error') && (
          <button className="text-ink-faint hover:text-ink text-[12.5px]" onClick={clearFinishedDownloads}>
            Clear finished
          </button>
        )}
      </div>
      {downloads.length === 0 ? (
        <div className="text-ink-faint max-w-3xl">Nothing yet. The first download also fetches the helper tools (about 100 MB), so it takes a bit longer.</div>
      ) : (
        <div className="space-y-2 max-w-3xl">
          {downloads.map((d) => {
            const busy = d.stage !== 'done' && d.stage !== 'error';
            return (
              <div key={d.id} className="flex items-center gap-3 rounded-xl bg-bg-panel border border-line p-3">
                {d.stage === 'done' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                ) : d.stage === 'error' ? (
                  <XCircle className="w-5 h-5 text-accent shrink-0" />
                ) : (
                  <Loader2 className="w-5 h-5 animate-spin text-ink-soft shrink-0" />
                )}
                <div className="flex-1 min-w-0">
                  <div className="truncate font-medium">{d.title || d.url}</div>
                  <div className={`text-[12.5px] ${d.stage === 'error' ? 'text-accent whitespace-pre-wrap break-words select-text' : 'text-ink-faint truncate'}`}>
                    {d.stage === 'error' ? d.error : d.message}
                  </div>
                  {busy && (
                    <div className="h-1 rounded-full bg-bg-active mt-2 overflow-hidden">
                      <div className="h-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(3, Math.min(100, d.percent))}%` }} />
                    </div>
                  )}
                </div>
                {!busy && (
                  <button className="icon-btn" onClick={() => dismissDownload(d.id)} aria-label="Dismiss">
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}


