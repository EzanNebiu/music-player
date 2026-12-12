import { ListPlus as ListPlusIcon } from 'lucide-react';
import { AddSongsHost, openAddSongs } from '../components/AddSongs';
import { WrappedBanner } from '../components/WrappedBanner';
import { WrappedHost } from '../components/Wrapped';
import { SyncedPlaylists } from '../components/SyncedPlaylists';
import { downloadLink } from '../lib/playlistSync';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  CheckCircle2,
  ChevronLeft,
  Download,
  Library as LibraryIcon,
  Link as LinkIcon,
  ListMusic,
  Loader2,
  MoreVertical,
  Music2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings as SettingsIcon,
  Shuffle,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { ContextMenu, Dialog, Toasts } from '../components/Overlays';
import { SettingsView, Switch } from '../components/SettingsView';
import { Mosaic } from '../components/Art';
import { Backdrop } from '../App';
import { player, useCurrentTrack } from '../lib/player';
import {
  clearFinishedDownloads,
  createPlaylist,
  deletePlaylist,
  dismissDownload,
  renamePlaylist,
  rescan,
  useData,
} from '../lib/store';
import { confirmDialog, openMenu, prompt, type MenuItem } from '../lib/ui';
import { formatTotal, plural } from '../lib/utils';
import type { Track } from '../types';
import { installBackButton, useBack } from './back';
import { MobileTrackList, sortTracks, type MobileSort } from './MobileTrackList';
import { MiniPlayer, NowPlaying } from './NowPlaying';

type Tab = 'library' | 'playlists' | 'downloads' | 'settings';
const anchor = { clientX: 0, clientY: 0 };

/* ---------------- shared bits ---------------- */

function PageTitle({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-1 pl-5 pr-2 pt-3 pb-2">
      <h1 className="font-display text-[28px] font-bold flex-1 truncate">{title}</h1>
      {right}
    </div>
  );
}

function IconBtn({ label, onClick, children, active }: { label: string; onClick: (e: React.MouseEvent) => void; children: React.ReactNode; active?: boolean }) {
  return (
    <button aria-label={label} onClick={onClick} className={`w-11 h-11 flex items-center justify-center rounded-full active:bg-bg-hover ${active ? 'text-accent' : 'text-ink'} [&>svg]:w-[22px] [&>svg]:h-[22px]`}>
      {children}
    </button>
  );
}

function SearchBar({ value, onChange, onClose }: { value: string; onChange: (v: string) => void; onClose: () => void }) {
  useBack(true, onClose);
  return (
    <div className="px-4 pb-2">
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint pointer-events-none" />
        <input autoFocus value={value} onChange={(e) => onChange(e.target.value)} placeholder="Search songs, artists, albums" className="field h-11 rounded-full pl-10 pr-10 text-[15px]" />
        <button className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-ink-soft" onClick={onClose} aria-label="Close search">
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

const SORTS: [MobileSort, string][] = [
  ['title', 'Title'],
  ['artist', 'Artist'],
  ['album', 'Album'],
  ['added', 'Recently added'],
];

function PlayButtons({ ids }: { ids: () => string[] }) {
  return (
    <div className="flex gap-3 px-4 pb-3">
      <button className="btn-accent flex-1 h-11 text-[15px]" onClick={() => player.playList(ids())}>
        <Play className="w-4 h-4 fill-current" /> Play
      </button>
      <button className="btn-ghost flex-1 h-11 text-[15px]" onClick={() => player.shufflePlay(ids())}>
        <Shuffle className="w-4 h-4" /> Shuffle
      </button>
    </div>
  );
}

/* ---------------- library ---------------- */

function LibraryTab() {
  const tracks = useData((d) => d.library.tracks);
  const loaded = useData((d) => d.loaded);
  const scanning = useData((d) => d.scanning);
  const scan = useData((d) => d.scan);
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [sort, setSort] = useState<MobileSort>(() => (localStorage.getItem('m-sort') as MobileSort) || 'title');
  const total = useMemo(() => tracks.reduce((s, t) => s + (t.duration || 0), 0), [tracks]);
  useEffect(() => localStorage.setItem('m-sort', sort), [sort]);

  const ordered = () => sortTracks(tracks, sort).map((t) => t.id);
  function sortMenu() {
    openMenu(anchor, [
      ...SORTS.map(([k, label]) => ({ label, checked: sort === k, icon: <span />, onClick: () => setSort(k) }) as MenuItem),
      { separator: true },
      { label: 'Look for new songs', icon: <RefreshCw />, onClick: () => void rescan() },
    ]);
  }

  return (
    <MobileTrackList
      tracks={tracks}
      query={query}
      sort={sort}
      header={
        <>
          <PageTitle
            title="Library"
            right={
              <>
                <IconBtn label="Search" onClick={() => setSearching(true)}>
                  <Search />
                </IconBtn>
                <IconBtn label="Sort" onClick={sortMenu}>
                  <ArrowDownUp />
                </IconBtn>
              </>
            }
          />
          {searching && (
            <SearchBar
              value={query}
              onChange={setQuery}
              onClose={() => {
                setSearching(false);
                setQuery('');
              }}
            />
          )}
          <div className="px-5 pb-3 text-ink-soft text-[13px] flex items-center gap-2">
            {scanning && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {scanning
              ? scan && scan.total
                ? `Reading songs... ${scan.done} / ${scan.total}`
                : 'Looking for songs...'
              : `${plural(tracks.length, 'song')}${tracks.length ? ` · ${formatTotal(total)}` : ''}`}
          </div>
          {!query && <WrappedBanner />}
          {tracks.length > 0 && !query && <PlayButtons ids={ordered} />}
        </>
      }
      empty={
        loaded && !scanning ? (
          <div className="text-center px-8 pt-16">
            <Music2 className="w-12 h-12 mx-auto text-ink-faint mb-4" />
            <div className="font-display text-xl font-semibold mb-1">No music yet</div>
            <div className="text-ink-soft mb-6">
              Songs on this phone show up here. Allow access to your music, or download songs from the Downloads tab.
            </div>
            <button className="btn-accent h-11 px-6" onClick={() => void rescan()}>
              <RefreshCw className="w-4 h-4" /> Find my music
            </button>
          </div>
        ) : (
          <div className="flex justify-center pt-20 text-ink-faint">
            <Loader2 className="w-8 h-8 animate-spin" />
          </div>
        )
      }
    />
  );
}

/* ---------------- playlists ---------------- */

function playlistMenu(id: string, name: string, onDeleted?: () => void): MenuItem[] {
  return [
    {
      label: 'Rename',
      icon: <Pencil />,
      onClick: async () => {
        const n = await prompt('Rename playlist', name);
        if (n) renamePlaylist(id, n);
      },
    },
    {
      label: 'Delete playlist',
      icon: <Trash2 />,
      danger: true,
      onClick: async () => {
        if (await confirmDialog('Delete playlist?', `"${name}" will be deleted. Your songs stay in the library.`, 'Delete', true)) {
          deletePlaylist(id);
          onDeleted?.();
        }
      },
    },
  ];
}

function PlaylistDetail({ id, onBack }: { id: string; onBack: () => void }) {
  const playlist = useData((d) => d.playlists.find((p) => p.id === id));
  const byId = useData((d) => d.byId);
  const tracks = useMemo(() => (playlist ? playlist.trackIds.map((t) => byId.get(t)).filter((t): t is Track => !!t) : []), [playlist, byId]);
  const total = useMemo(() => tracks.reduce((s, t) => s + (t.duration || 0), 0), [tracks]);
  useBack(true, onBack);
  if (!playlist) return null;
  return (
    <MobileTrackList
      tracks={tracks}
      query=""
      sort="order"
      playlistId={id}
      header={
        <>
          <div className="flex items-center px-1 pt-2">
            <IconBtn label="Back" onClick={onBack}>
              <ChevronLeft />
            </IconBtn>
            <div className="flex-1" />
            <IconBtn label="Playlist options" onClick={() => openMenu(anchor, playlistMenu(id, playlist.name, onBack))}>
              <MoreVertical />
            </IconBtn>
          </div>
          <div className="flex flex-col items-center px-6 pb-4">
            <Mosaic tracks={tracks} className="w-44 h-44 rounded-2xl shadow-pop" size={176} />
            <h1 className="font-display text-[24px] font-bold mt-4 text-center break-words">{playlist.name}</h1>
            <div className="text-ink-soft text-[13px] mt-1">
              {plural(tracks.length, 'song')}
              {tracks.length ? ` · ${formatTotal(total)}` : ''}
            </div>
          </div>
          {tracks.length > 0 && <PlayButtons ids={() => tracks.map((t) => t.id)} />}
          {tracks.length > 0 && (
            <div className="px-4 pb-3">
              <button className="btn-ghost w-full h-11" onClick={() => openAddSongs(id)}>
                <ListPlusIcon className="w-4 h-4" /> Add songs
              </button>
            </div>
          )}
        </>
      }
      empty={
        <div className="text-center text-ink-soft px-8 pt-6">
          <div className="font-display text-lg font-semibold text-ink mb-1">This playlist is empty</div>
          Pick songs from your library to fill it.
          <div className="mt-4">
            <button className="btn-accent h-11 px-6" onClick={() => openAddSongs(id)}>
              <ListPlusIcon className="w-4 h-4" /> Add songs
            </button>
          </div>
        </div>
      }
    />
  );
}

function PlaylistsTab({ open, setOpen }: { open: string | null; setOpen: (id: string | null) => void }) {
  const playlists = useData((d) => d.playlists);
  const byId = useData((d) => d.byId);
  if (open) return <PlaylistDetail key={open} id={open} onBack={() => setOpen(null)} />;

  async function create() {
    const name = await prompt('New playlist', '', 'Create');
    if (name) setOpen(createPlaylist(name));
  }

  return (
    <div className="pb-4">
      <PageTitle
        title="Playlists"
        right={
          <IconBtn label="New playlist" onClick={create}>
            <Plus />
          </IconBtn>
        }
      />
      {playlists.length === 0 ? (
        <div className="text-center px-8 pt-14">
          <ListMusic className="w-12 h-12 mx-auto text-ink-faint mb-4" />
          <div className="font-display text-xl font-semibold mb-1">No playlists yet</div>
          <div className="text-ink-soft mb-6">Make one, then add songs with ⋮ → Add to playlist.</div>
          <button className="btn-accent h-11 px-6" onClick={create}>
            <Plus className="w-4 h-4" /> New playlist
          </button>
        </div>
      ) : (
        playlists.map((p) => {
          const tracks = p.trackIds.map((id) => byId.get(id)).filter((t): t is Track => !!t);
          return (
            <div
              key={p.id}
              className="flex items-center gap-3 pl-4 pr-1 h-[72px] active:bg-bg-hover"
              onClick={() => setOpen(p.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                openMenu(anchor, playlistMenu(p.id, p.name));
              }}
            >
              <Mosaic tracks={tracks} className="w-14 h-14 rounded-xl shrink-0" size={56} />
              <div className="min-w-0 flex-1">
                <div className="truncate font-semibold text-[15px]">{p.name}</div>
                <div className="truncate text-[13px] text-ink-soft">{plural(tracks.length, 'song')}</div>
              </div>
              <button
                className="w-11 h-11 flex items-center justify-center text-ink-soft"
                aria-label="Play playlist"
                onClick={(e) => {
                  e.stopPropagation();
                  if (tracks.length) player.playList(tracks.map((t) => t.id));
                }}
              >
                <Play className="w-5 h-5 fill-current" />
              </button>
            </div>
          );
        })
      )}
    </div>
  );
}

/* ---------------- downloads ---------------- */

function DownloadsTab() {
  const downloads = useData((d) => d.downloads);
  const [url, setUrl] = useState('');
  const [embed, setEmbed] = useState(true);
  const [folder, setFolder] = useState('');
  useEffect(() => {
    void window.music.defaultMusicFolder().then(setFolder);
  }, []);
  const valid = /^https?:\/\/\S+$/i.test(url.trim());

  function submit() {
    if (!valid) return;
    void downloadLink(url.trim(), folder, embed);
    setUrl('');
    (document.activeElement as HTMLElement | null)?.blur();
  }

  return (
    <div className="pb-6">
      <PageTitle title="Download music" />
      <p className="px-5 text-ink-soft mb-4">
        Paste a YouTube, Spotify, SoundCloud or other link. The audio is saved as an MP3 and added to your library.
      </p>
      <div className="px-4 space-y-3">
        <div className="relative">
          <LinkIcon className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-faint" />
          <input
            className="field h-12 pl-10 rounded-xl text-[15px]"
            placeholder="https://..."
            value={url}
            inputMode="url"
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && submit()}
          />
          {url && (
            <button className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 flex items-center justify-center text-ink-soft" onClick={() => setUrl('')} aria-label="Clear">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <button className="btn-accent w-full h-12 text-[15px]" disabled={!valid} onClick={submit}>
          <Download className="w-4 h-4" /> Download
        </button>
        <div className="flex items-center gap-3 py-1">
          <div className="flex-1 min-w-0">
            <div className="font-medium">Add title, artist &amp; cover</div>
            <div className="text-ink-faint text-[12.5px] truncate">Saved to {folder ? folder.replace(/^.*?\/(Music\/)/, '$1') : 'Music/Music Player'}</div>
          </div>
          <Switch on={embed} onChange={setEmbed} label="Add title, artist and cover" />
        </div>
      </div>

      <div className="px-5 mt-6">
        <SyncedPlaylists compact />
      </div>

      <div className="flex items-center justify-between px-5 mt-6 mb-2">
        <h2 className="text-[12px] uppercase tracking-widest text-ink-faint font-semibold">Downloads</h2>
        {downloads.some((d) => d.stage === 'done' || d.stage === 'error') && (
          <button className="text-ink-soft text-[13px] h-9" onClick={clearFinishedDownloads}>
            Clear finished
          </button>
        )}
      </div>
      {downloads.length === 0 ? (
        <div className="text-ink-faint px-5">Nothing yet. The first download sets up the downloader, so it takes a little longer.</div>
      ) : (
        <div className="space-y-2 px-4">
          {downloads.map((d) => {
            const busy = d.stage !== 'done' && d.stage !== 'error';
            return (
              <div key={d.id} className="flex items-center gap-3 rounded-2xl bg-bg-panel border border-line p-3">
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
                  <button className="w-10 h-10 flex items-center justify-center text-ink-soft" onClick={() => dismissDownload(d.id)} aria-label="Dismiss">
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

/* ---------------- app shell ---------------- */

const TABS: [Tab, string, React.ReactNode][] = [
  ['library', 'Library', <LibraryIcon key="l" />],
  ['playlists', 'Playlists', <ListMusic key="p" />],
  ['downloads', 'Downloads', <Download key="d" />],
  ['settings', 'Settings', <SettingsIcon key="s" />],
];

export default function MobileApp() {
  const [tab, setTab] = useState<Tab>('library');
  const [openPlaylist, setOpenPlaylist] = useState<string | null>(null);
  const [nowPlaying, setNowPlaying] = useState(false);
  const [lyrics, setLyrics] = useState(false);
  const activeDownloads = useData((d) => d.downloads.filter((x) => x.stage !== 'done' && x.stage !== 'error').length);
  const track = useCurrentTrack();
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => installBackButton(), []);
  // Back from another tab goes to the library first.
  useBack(tab !== 'library', () => setTab('library'));
  useEffect(() => {
    document.title = track ? `${track.title} · ${track.artist}` : 'Music Player';
  }, [track]);
  useEffect(() => {
    if (!track) setNowPlaying(false);
  }, [track]);

  function pick(t: Tab) {
    if (t === tab) {
      // Tapping the current tab again: back to its top.
      if (t === 'playlists') setOpenPlaylist(null);
      scroller.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
    setTab(t);
  }

  return (
    <div className="h-full flex flex-col relative isolate safe-top" onContextMenu={(e) => e.preventDefault()}>
      <Backdrop />
      <main ref={scroller} className="flex-1 min-h-0 overflow-y-auto bg-bg">
        {tab === 'library' ? (
          <LibraryTab />
        ) : tab === 'playlists' ? (
          <PlaylistsTab open={openPlaylist} setOpen={setOpenPlaylist} />
        ) : tab === 'downloads' ? (
          <DownloadsTab />
        ) : (
          <SettingsView />
        )}
      </main>
      <div className="shrink-0 bg-bg-panel border-t border-line pt-2 safe-bottom">
        <MiniPlayer onOpen={() => setNowPlaying(true)} />
        <nav className="flex">
          {TABS.map(([t, label, icon]) => (
            <button
              key={t}
              onClick={() => pick(t)}
              className={`flex-1 flex flex-col items-center gap-0.5 pt-1.5 pb-2 [&>svg]:w-6 [&>svg]:h-6 relative ${tab === t ? 'text-accent' : 'text-ink-faint'}`}
            >
              {icon}
              <span className="text-[11px] font-medium">{label}</span>
              {t === 'downloads' && activeDownloads > 0 && (
                <span className="absolute top-0.5 left-1/2 ml-2 min-w-4 h-4 px-1 rounded-full bg-accent text-white text-[10px] flex items-center justify-center">{activeDownloads}</span>
              )}
            </button>
          ))}
        </nav>
      </div>
      {nowPlaying && track && <NowPlaying onClose={() => { setNowPlaying(false); setLyrics(false); }} lyrics={lyrics} setLyrics={setLyrics} />}
      <ContextMenu />
      <Dialog />
      <WrappedHost />
      <AddSongsHost />
      <Toasts />
    </div>
  );
}
