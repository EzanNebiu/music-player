import { FavButton } from './FavButton';
import {
  AudioWaveform,
  MicVocal,
  ListMusic,
  Loader2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Speaker,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { player, useCurrentTrack, usePlayer } from '../lib/player';
import { trackMenu } from '../lib/trackMenu';
import { openMenu, type MenuItem } from '../lib/ui';
import { Art } from './Art';
import { SeekWave } from './Visualizer';
import { updateSettings, useSettings } from '../lib/settings';

function OutputButton() {
  const devices = usePlayer((s) => s.devices);
  const sinkId = usePlayer((s) => s.sinkId);
  function open(e: React.MouseEvent) {
    const r = e.currentTarget.getBoundingClientRect();
    const items: MenuItem[] = [
      { label: 'Windows default', hint: 'follows Bluetooth', checked: sinkId === '', icon: <Speaker />, onClick: () => void player.setOutput('') },
      { separator: true },
      ...devices.map((d) => ({ label: d.label, checked: d.id === sinkId, icon: <span />, onClick: () => void player.setOutput(d.id) })),
    ];
    if (!devices.length) items.push({ label: 'No other devices found', disabled: true });
    openMenu(new DOMRect(r.right - 280, r.top - 8 - Math.min(400, items.length * 36 + 20), 0, 0), items);
  }
  const name = sinkId ? devices.find((d) => d.id === sinkId)?.label : '';
  return (
    <button className={`icon-btn ${sinkId ? 'text-accent' : ''}`} onClick={open} title={name ? `Playing on ${name}` : 'Choose output device'}>
      <Speaker className="w-[18px] h-[18px]" />
    </button>
  );
}

export function PlayerBar({
  queueOpen,
  toggleQueue,
  lyricsOpen,
  toggleLyrics,
}: {
  queueOpen: boolean;
  toggleQueue: () => void;
  lyricsOpen: boolean;
  toggleLyrics: () => void;
}) {
  const track = useCurrentTrack();
  const isPlaying = usePlayer((s) => s.isPlaying);
  const isLoading = usePlayer((s) => s.isLoading);
  const shuffle = usePlayer((s) => s.shuffle);
  const loop = usePlayer((s) => s.loop);
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const hasQueue = usePlayer((s) => s.queue.length > 0);
  const v = muted ? 0 : volume;
  const viz = useSettings().visualizer;
  const VolIcon = v === 0 ? VolumeX : v < 0.5 ? Volume1 : Volume2;

  return (
    <footer className="h-[100px] shrink-0 grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,1fr)] items-center gap-4 px-4 bg-bg-panel border-t border-line">
      <div className="flex items-center gap-3 min-w-0">
        {track ? (
          <>
            <Art track={track} className="w-14 h-14 rounded-lg shrink-0 shadow-pop" size={56} />
            <div
              className="min-w-0"
              onContextMenu={(e) => {
                e.preventDefault();
                openMenu(e, trackMenu([track.id], {}));
              }}
            >
              <div className="truncate font-semibold" title={track.title}>
                {track.title}
              </div>
              <div className="truncate text-[12.5px] text-ink-soft">{track.artist}</div>
            </div>
            <FavButton id={track.id} className="w-8 h-8 rounded-full hover:bg-bg-hover" size="w-[18px] h-[18px]" />
          </>
        ) : (
          <div className="text-ink-faint pl-2">Pick a song to start listening</div>
        )}
      </div>

      <div className="flex flex-col items-center gap-0.5 min-w-0">
        <div className="flex items-center gap-2">
          <button className={`icon-btn ${shuffle ? 'text-accent hover:text-accent' : ''}`} onClick={() => player.toggleShuffle()} title={shuffle ? 'Shuffle on' : 'Shuffle off'}>
            <Shuffle className="w-[18px] h-[18px]" />
          </button>
          <button className="icon-btn text-ink" onClick={() => player.previous()} disabled={!hasQueue} title="Previous">
            <SkipBack className="w-5 h-5 fill-current" />
          </button>
          <button
            className="w-10 h-10 rounded-full bg-ink text-bg-solid flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
            onClick={() => player.toggle()}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          >
            {isLoading && isPlaying ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : isPlaying ? (
              <Pause className="w-5 h-5 fill-current" />
            ) : (
              <Play className="w-5 h-5 fill-current ml-0.5" />
            )}
          </button>
          <button className="icon-btn text-ink" onClick={() => player.next()} disabled={!hasQueue} title="Next">
            <SkipForward className="w-5 h-5 fill-current" />
          </button>
          <button
            className={`icon-btn relative ${loop !== 'off' ? 'text-accent hover:text-accent' : ''}`}
            onClick={() => player.cycleLoop()}
            title={loop === 'off' ? 'Repeat off' : loop === 'all' ? 'Repeat all' : 'Repeat this song'}
          >
            {loop === 'one' ? <Repeat1 className="w-[18px] h-[18px]" /> : <Repeat className="w-[18px] h-[18px]" />}
          </button>
        </div>
        <SeekWave />
      </div>

      <div className="flex items-center justify-end gap-1">
        <button
          className={`icon-btn ${lyricsOpen ? 'text-accent hover:text-accent' : ''}`}
          onClick={toggleLyrics}
          disabled={!track}
          title="Lyrics (Ctrl+L)"
        >
          <MicVocal className="w-[18px] h-[18px]" />
        </button>
        <button className={`icon-btn ${queueOpen ? 'text-accent hover:text-accent' : ''}`} onClick={toggleQueue} title="Queue">
          <ListMusic className="w-[18px] h-[18px]" />
        </button>
        <button className={`icon-btn ${viz ? 'text-accent hover:text-accent' : ''}`} onClick={() => updateSettings({ visualizer: !viz })} title={viz ? 'Visualizer on' : 'Visualizer off'}>
          <AudioWaveform className="w-[18px] h-[18px]" />
        </button>
        <OutputButton />
        <button className="icon-btn" onClick={() => player.toggleMute()} title={v === 0 ? 'Unmute' : 'Mute'}>
          <VolIcon className="w-[18px] h-[18px]" />
        </button>
        <input
          type="range"
          className="range w-28"
          min={0}
          max={1}
          step={0.01}
          value={v}
          style={{ ['--p' as any]: `${v * 100}%` }}
          onChange={(e) => player.setVolume(Number(e.target.value))}
          onWheel={(e) => player.setVolume(v + (e.deltaY < 0 ? 0.05 : -0.05))}
          aria-label="Volume"
        />
        <span className="w-8 text-[11.5px] text-ink-faint tabular-nums text-right">{Math.round(v * 100)}</span>
      </div>
    </footer>
  );
}
