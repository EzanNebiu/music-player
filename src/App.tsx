import { AddSongsHost } from './components/AddSongs';
import { WrappedHost } from './components/Wrapped';
import { useEffect, useRef, useState } from 'react';
import { Music2 } from 'lucide-react';
import { ContextMenu, Dialog, Toasts } from './components/Overlays';
import { PlayerBar } from './components/PlayerBar';
import { QueuePanel } from './components/QueuePanel';
import { Sidebar, type View } from './components/Sidebar';
import { SettingsView } from './components/SettingsView';
import { LyricsView } from './components/LyricsView';
import { DownloadsView, LibraryView, PlaylistView, SearchBox } from './components/Views';
import { player, useCurrentTrack } from './lib/player';
import { useData } from './lib/store';
import { useSettings } from './lib/settings';
import { MP } from './lib/platform';

/**
 * Blur a picture once into a small image. Showing that is free; a live CSS blur over the whole window
 * gets redrawn every time anything on screen animates (the visualizer), which costs real CPU/GPU.
 */
const blurCache = new Map<string, string>();
export async function preBlur(src: string, blurPx: number): Promise<string> {
  const key = `${src}|${blurPx}`;
  const hit = blurCache.get(key);
  if (hit) return hit;
  const img = new Image();
  img.src = src;
  await img.decode();
  // Work at ~1/4 of the window width; blur scales with it. Upscaling a blurred image looks identical.
  const W = Math.max(160, Math.round(window.innerWidth / 4));
  const H = Math.max(90, Math.round(window.innerHeight / 4));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight) * 1.12; // cover + hide blurred edges
  const dw = img.naturalWidth * scale;
  const dh = img.naturalHeight * scale;
  g.filter = `blur(${Math.max(1, blurPx / 2)}px) saturate(1.3)`;
  g.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  const url = await new Promise<string>((res) => c.toBlob((b) => res(b ? URL.createObjectURL(b) : src), 'image/jpeg', 0.85));
  blurCache.set(key, url);
  if (blurCache.size > 12) {
    const [oldKey, oldUrl] = blurCache.entries().next().value as [string, string];
    blurCache.delete(oldKey);
    if (oldUrl.startsWith('blob:')) URL.revokeObjectURL(oldUrl);
  }
  return url;
}

/**
 * The picture behind the app (part of the theme): your own image, or the playing song's cover,
 * cross-fading when the song changes. Blurred and darkened so text stays readable.
 */
export function Backdrop() {
  const s = useSettings();
  const track = useCurrentTrack();
  const blur = s.bgMode === 'cover' ? Math.max(s.bgBlur, 24) : s.bgBlur;
  const src =
    s.bgMode === 'image' && s.background
      ? `${MP}bg/${s.background}?s=${blur >= 10 ? 640 : 1280}`
      : s.bgMode === 'cover'
        ? track?.hasArt
          ? `${MP}art/${track.id}?s=128${track.artV ? `&v=${track.artV}` : ''}`
          : s.background
            ? `${MP}bg/${s.background}?s=640`
            : ''
        : '';
  // Keep the previous picture underneath while the new one fades in.
  const [layers, setLayers] = useState<{ src: string; key: number }[]>([]);
  useEffect(() => {
    let alive = true;
    const show = (url: string) =>
      alive &&
      setLayers((prev) => {
        if (prev[prev.length - 1]?.src === url) return prev;
        return [...prev.slice(-1), { src: url, key: Date.now() }];
      });
    if (!src || !blur) show(src);
    else preBlur(src, blur).then(show, () => show(src));
    return () => {
      alive = false;
    };
  }, [src, blur]);
  if (s.bgMode === 'off' || !layers.length) return null;
  return (
    <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none bg-bg-solid" aria-hidden>
      {layers.map((l, i) =>
        l.src ? (
          <img
            key={l.key}
            src={l.src}
            alt=""
            className="absolute inset-0 w-full h-full object-cover"
            style={{ animation: i === layers.length - 1 && layers.length > 1 ? 'bgfade 900ms ease both' : undefined }}
          />
        ) : null,
      )}
      <div className="absolute inset-0 bg-bg-solid" style={{ opacity: s.bgDim }} />
    </div>
  );
}

function TitleBar() {
  const track = useCurrentTrack();
  useEffect(() => {
    document.title = track ? `${track.title} · ${track.artist}` : 'Music Player';
  }, [track]);
  return (
    <header className="drag h-10 shrink-0 flex items-center gap-2 px-4 bg-bg-solid border-b border-line">
      <Music2 className="w-4 h-4 text-accent" />
      <span className="text-[12.5px] font-semibold text-ink-soft">Music Player</span>
    </header>
  );
}

export default function App() {
  const loaded = useData((d) => d.loaded);
  const [view, setView] = useState<View>({ kind: 'library' });
  const [query, setQuery] = useState('');
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(() => localStorage.getItem('queue-open') !== '0');
  const searchRef = useRef<HTMLInputElement>(null);

  const viewKey = view.kind === 'playlist' ? view.id : view.kind;
  useEffect(() => {
    setQuery('');
    setLyricsOpen(false);
  }, [viewKey]);
  useEffect(() => localStorage.setItem('queue-open', queueOpen ? '1' : '0'), [queueOpen]);

  // Keyboard shortcuts (ignored while typing in a text field).
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const el = e.target as HTMLElement;
      const typing = el.tagName === 'INPUT' && (el as HTMLInputElement).type !== 'range' || el.tagName === 'TEXTAREA';
      if (e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setLyricsOpen((o) => !o);
        return;
      }
      if (typing || document.querySelector('[role=menu]')) return;
      if (e.code === 'Space') {
        e.preventDefault();
        player.toggle();
      } else if (e.ctrlKey && e.key === 'ArrowRight') player.next();
      else if (e.ctrlKey && e.key === 'ArrowLeft') player.previous();
      else if (e.ctrlKey && e.key === 'ArrowUp') {
        e.preventDefault();
        player.setVolume(player.state.volume + 0.05);
      } else if (e.ctrlKey && e.key === 'ArrowDown') {
        e.preventDefault();
        player.setVolume(player.state.volume - 0.05);
      } else if (e.altKey && e.key === 'ArrowRight') player.seek(player.audio.currentTime + 10);
      else if (e.altKey && e.key === 'ArrowLeft') player.seek(player.audio.currentTime - 10);
      else if (e.ctrlKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        player.toggleShuffle();
      } else if (e.ctrlKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        player.cycleLoop();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Stop the browser from opening dropped files.
  useEffect(() => {
    const stop = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    window.addEventListener('dragover', stop);
    window.addEventListener('drop', stop);
    return () => {
      window.removeEventListener('dragover', stop);
      window.removeEventListener('drop', stop);
    };
  }, []);

  const search = <SearchBox ref={searchRef} value={query} onChange={setQuery} />;

  return (
    <div className="h-full flex flex-col relative isolate" onContextMenu={(e) => e.preventDefault()}>
      <Backdrop />
      <TitleBar />
      <div className="flex-1 min-h-0 flex">
        <Sidebar
          view={view}
          setView={(v) => {
            setLyricsOpen(false);
            setView(v);
          }}
        />
        <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-bg">
          {!loaded ? null : lyricsOpen ? (
            <LyricsView onClose={() => setLyricsOpen(false)} />
          ) : view.kind === 'library' ? (
            <LibraryView query={query} search={search} />
          ) : view.kind === 'downloads' ? (
            <DownloadsView />
          ) : view.kind === 'settings' ? (
            <SettingsView />
          ) : (
            <PlaylistView key={view.id} id={view.id} query={query} search={search} onDeleted={() => setView({ kind: 'library' })} />
          )}
        </main>
        {queueOpen && <QueuePanel onClose={() => setQueueOpen(false)} />}
      </div>
      <PlayerBar
        queueOpen={queueOpen}
        toggleQueue={() => setQueueOpen(!queueOpen)}
        lyricsOpen={lyricsOpen}
        toggleLyrics={() => setLyricsOpen(!lyricsOpen)}
      />
      <ContextMenu />
      <Dialog />
      <WrappedHost />
      <AddSongsHost />
      <Toasts />
    </div>
  );
}
