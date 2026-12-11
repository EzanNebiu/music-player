import { FavButton } from '../components/FavButton';
import { useEffect, useState } from 'react';
import { setNowPlayingOpen } from '../platform/phoneExtras';
import {
  AudioWaveform,
  ChevronDown,
  ListMusic,
  Loader2,
  MicVocal,
  MoreVertical,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  X,
} from 'lucide-react';
import { artUrl, player, useCurrentTrack, usePlayer } from '../lib/player';
import { updateSettings, useSettings } from '../lib/settings';
import { useData } from '../lib/store';
import { trackMenu } from '../lib/trackMenu';
import { openMenu } from '../lib/ui';
import { formatTime } from '../lib/utils';
import { Art } from '../components/Art';
import { SeekWave } from '../components/Visualizer';
import { LyricsView } from '../components/LyricsView';
import { preBlur } from '../App';
import { useBack } from './back';

const anchor = { clientX: 0, clientY: 0 };

/** Small bar above the tabs: what's playing, play/pause and next. Tap to open Now Playing. */
export function MiniPlayer({ onOpen }: { onOpen: () => void }) {
  const track = useCurrentTrack();
  const isPlaying = usePlayer((s) => s.isPlaying);
  const isLoading = usePlayer((s) => s.isLoading);
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  if (!track) return null;
  const p = duration > 0 ? Math.min(1, position / duration) : 0;
  return (
    <div className="mx-2 mb-1 rounded-2xl bg-bg-raised shadow-pop overflow-hidden relative" onClick={onOpen}>
      <div className="flex items-center gap-3 pl-2 pr-1 h-[60px]">
        <Art track={track} className="w-11 h-11 rounded-lg shrink-0" size={44} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-[14.5px]">{track.title}</div>
          <div className="truncate text-[12.5px] text-ink-soft">{track.artist}</div>
        </div>
        <button
          className="w-11 h-11 flex items-center justify-center press"
          aria-label={isPlaying ? 'Pause' : 'Play'}
          onClick={(e) => {
            e.stopPropagation();
            player.toggle();
          }}
        >
          {isLoading && isPlaying ? <Loader2 className="w-6 h-6 animate-spin" /> : isPlaying ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 fill-current" />}
        </button>
        <button
          className="w-11 h-11 flex items-center justify-center press"
          aria-label="Next"
          onClick={(e) => {
            e.stopPropagation();
            player.next();
          }}
        >
          <SkipForward className="w-5 h-5 fill-current" />
        </button>
      </div>
      <div className="absolute left-3 right-3 bottom-0 h-[2px] bg-ink/10 rounded-full">
        <div className="h-full bg-accent rounded-full" style={{ width: `${p * 100}%` }} />
      </div>
    </div>
  );
}

/** The blurred cover behind Now Playing. */
function CoverGlow() {
  const track = useCurrentTrack();
  const src = artUrl(track, 64);
  const [img, setImg] = useState('');
  useEffect(() => {
    let alive = true;
    if (!src) setImg('');
    else preBlur(src, 40).then((u) => alive && setImg(u), () => alive && setImg(''));
    return () => {
      alive = false;
    };
  }, [src]);
  return (
    <div className="absolute inset-0 -z-10 bg-bg-solid overflow-hidden" aria-hidden>
      {img && <img src={img} alt="" className="absolute inset-0 w-full h-full object-cover" />}
      <div className="absolute inset-0 bg-gradient-to-b from-bg-solid/30 via-bg-solid/60 to-bg-solid/95" />
    </div>
  );
}

function QueueSheet({ onClose }: { onClose: () => void }) {
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const byId = useData((d) => d.byId);
  const upcoming = queue.slice(index + 1, index + 201);
  useBack(true, onClose);
  return (
    <div className="fixed inset-0 z-[45] flex flex-col justify-end bg-black/45" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="rounded-t-3xl bg-bg-raised max-h-[75vh] flex flex-col sheet-up safe-bottom">
        <div className="flex items-center justify-between pl-5 pr-2 h-14 shrink-0">
          <span className="font-display font-semibold text-[16px]">Next up</span>
          <div className="flex items-center">
            {upcoming.length > 0 && (
              <button className="text-[13px] text-ink-soft px-3 h-11" onClick={() => player.clearUpcoming()}>
                Clear
              </button>
            )}
            <button className="w-11 h-11 flex items-center justify-center" onClick={onClose} aria-label="Close">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="overflow-y-auto pb-3">
          {upcoming.length === 0 ? (
            <div className="px-5 pb-6 text-ink-faint">Nothing after this song.</div>
          ) : (
            upcoming.map((id, i) => {
              const t = byId.get(id);
              if (!t) return null;
              const pos = index + 1 + i;
              return (
                <div key={`${id}-${pos}`} className="flex items-center gap-3 pl-5 pr-1 h-[60px] active:bg-bg-hover" onClick={() => player.jumpTo(pos)}>
                  <Art track={t} className="w-11 h-11 rounded-lg shrink-0" icon="w-4 h-4" size={44} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{t.title}</div>
                    <div className="truncate text-[12.5px] text-ink-soft">
                      {t.artist} · {formatTime(t.duration)}
                    </div>
                  </div>
                  <button
                    className="w-11 h-11 flex items-center justify-center text-ink-soft"
                    aria-label="Remove from queue"
                    onClick={(e) => {
                      e.stopPropagation();
                      player.removeFromQueue(pos);
                    }}
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

/** Full-screen player: big cover, the visualizer seek line, controls, lyrics and queue. */
export function NowPlaying({ onClose, lyrics, setLyrics }: { onClose: () => void; lyrics: boolean; setLyrics: (v: boolean) => void }) {
  const track = useCurrentTrack();
  const isPlaying = usePlayer((s) => s.isPlaying);
  const isLoading = usePlayer((s) => s.isLoading);
  const shuffle = usePlayer((s) => s.shuffle);
  const loop = usePlayer((s) => s.loop);
  const hasQueue = usePlayer((s) => s.queue.length > 0);
  const viz = useSettings().visualizer;
  const [queue, setQueue] = useState(false);
  useBack(true, onClose);
  useBack(lyrics, () => setLyrics(false));
  // Allowed over the lock screen while open (when that's turned on in Settings).
  useEffect(() => {
    setNowPlayingOpen(true);
    return () => setNowPlayingOpen(false);
  }, []);

  // Swipe down on the cover area to close.
  const [drag, setDrag] = useState<{ y0: number; dy: number } | null>(null);

  if (!track) return null;
  return (
    <div className="fixed inset-0 z-40 sheet-up">
    <div
      className="h-full flex flex-col isolate safe-top safe-bottom"
      style={drag && drag.dy > 0 ? { transform: `translateY(${drag.dy}px)` } : undefined}
    >
      <CoverGlow />
      {lyrics ? (
        <div className="flex-1 min-h-0 flex flex-col">
          <LyricsView onClose={() => setLyrics(false)} />
          <div className="px-4 pb-3">
            <SeekWave />
            <Controls isPlaying={isPlaying} isLoading={isLoading} hasQueue={hasQueue} compact />
          </div>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between px-2 h-14 shrink-0">
            <button className="w-12 h-12 flex items-center justify-center" onClick={onClose} aria-label="Close">
              <ChevronDown className="w-7 h-7" />
            </button>
            <span className="text-[12px] uppercase tracking-widest text-ink-soft font-semibold">Now playing</span>
            <button className="w-12 h-12 flex items-center justify-center" onClick={() => openMenu(anchor, trackMenu([track.id], {}))} aria-label="More">
              <MoreVertical className="w-6 h-6" />
            </button>
          </div>
          <div
            className="flex-1 min-h-0 flex items-center justify-center px-7"
            onTouchStart={(e) => setDrag({ y0: e.touches[0].clientY, dy: 0 })}
            onTouchMove={(e) => drag && setDrag({ ...drag, dy: e.touches[0].clientY - drag.y0 })}
            onTouchEnd={() => {
              if (drag && drag.dy > 120) onClose();
              setDrag(null);
            }}
          >
            <Art track={track} className="w-full max-w-[min(420px,100%)] max-h-full aspect-square rounded-3xl shadow-pop" icon="w-20 h-20" size={420} />
          </div>
          <div className="px-6 pt-6 shrink-0">
            <div className="flex items-end gap-3">
              <div className="min-w-0 flex-1">
                <div className="font-display text-[24px] font-bold leading-tight truncate">{track.title}</div>
                <div className="text-ink-soft text-[16px] truncate mt-0.5">{track.artist}</div>
              </div>
              <FavButton id={track.id} className="w-12 h-12 -mr-2" size="w-7 h-7" />
            </div>
          </div>
          <div className="px-4 pt-4 shrink-0">
            <SeekWave />
          </div>
          <div className="px-6 shrink-0">
            <div className="flex items-center justify-between mt-1">
              <button className={`w-12 h-12 flex items-center justify-center ${shuffle ? 'text-accent' : 'text-ink-soft'}`} onClick={() => player.toggleShuffle()} aria-label={shuffle ? 'Shuffle on' : 'Shuffle off'}>
                <Shuffle className="w-6 h-6" />
              </button>
              <Controls isPlaying={isPlaying} isLoading={isLoading} hasQueue={hasQueue} />
              <button className={`w-12 h-12 flex items-center justify-center ${loop !== 'off' ? 'text-accent' : 'text-ink-soft'}`} onClick={() => player.cycleLoop()} aria-label={`Repeat ${loop}`}>
                {loop === 'one' ? <Repeat1 className="w-6 h-6" /> : <Repeat className="w-6 h-6" />}
              </button>
            </div>
            <div className="flex items-center justify-around mt-4 mb-4">
              <BottomBtn icon={<MicVocal />} label="Lyrics" onClick={() => setLyrics(true)} />
              <BottomBtn icon={<AudioWaveform />} label="Visualizer" active={viz} onClick={() => updateSettings({ visualizer: !viz })} />
              <BottomBtn icon={<ListMusic />} label="Queue" onClick={() => setQueue(true)} />
            </div>
          </div>
        </>
      )}
    </div>
      {queue && <QueueSheet onClose={() => setQueue(false)} />}
    </div>
  );
}

function BottomBtn({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active?: boolean; onClick: () => void }) {
  return (
    <button onClick={onClick} className={`flex flex-col items-center gap-1 min-w-[72px] py-1 press ${active ? 'text-accent' : 'text-ink-soft'} [&>svg]:w-6 [&>svg]:h-6`}>
      {icon}
      <span className="text-[11.5px] font-medium">{label}</span>
    </button>
  );
}

function Controls({ isPlaying, isLoading, hasQueue, compact }: { isPlaying: boolean; isLoading: boolean; hasQueue: boolean; compact?: boolean }) {
  const big = compact ? 'w-14 h-14' : 'w-[72px] h-[72px]';
  return (
    <div className={`flex items-center justify-center ${compact ? 'gap-8 mt-1' : 'gap-5'}`}>
      <button className="w-14 h-14 flex items-center justify-center press" onClick={() => player.previous()} disabled={!hasQueue} aria-label="Previous">
        <SkipBack className="w-8 h-8 fill-current" />
      </button>
      <button className={`${big} rounded-full bg-ink text-bg-solid flex items-center justify-center press`} onClick={() => player.toggle()} aria-label={isPlaying ? 'Pause' : 'Play'}>
        {isLoading && isPlaying ? (
          <Loader2 className="w-8 h-8 animate-spin" />
        ) : isPlaying ? (
          <Pause className="w-8 h-8 fill-current" />
        ) : (
          <Play className="w-8 h-8 fill-current ml-1" />
        )}
      </button>
      <button className="w-14 h-14 flex items-center justify-center press" onClick={() => player.next()} disabled={!hasQueue} aria-label="Next">
        <SkipForward className="w-8 h-8 fill-current" />
      </button>
    </div>
  );
}
