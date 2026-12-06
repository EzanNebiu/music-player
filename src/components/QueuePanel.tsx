import { X } from 'lucide-react';
import { player, useCurrentTrack, usePlayer } from '../lib/player';
import { useData } from '../lib/store';
import { trackMenu } from '../lib/trackMenu';
import { openMenu } from '../lib/ui';
import { formatTime } from '../lib/utils';
import { Art } from './Art';
import { Equalizer } from './TrackList';

export function QueuePanel({ onClose }: { onClose: () => void }) {
  const track = useCurrentTrack();
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const byId = useData((d) => d.byId);
  const upcoming = queue.slice(index + 1, index + 201);

  return (
    <aside className="w-[320px] shrink-0 flex flex-col bg-bg-panel border-l border-line min-h-0">
      <div className="flex items-center justify-between px-5 h-12 shrink-0">
        <span className="font-display font-semibold text-[15px]">Now playing</span>
        <button className="icon-btn" onClick={onClose} aria-label="Close queue">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-4">
        {track ? (
          <>
            <div className="px-2">
              <Art track={track} className="w-full aspect-square rounded-xl shadow-pop" icon="w-16 h-16" size={300} />
              <div className="mt-4 mb-1 flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-display text-lg font-semibold leading-snug break-words">{track.title}</div>
                  <div className="text-ink-soft truncate">{track.artist}</div>
                  <div className="text-ink-faint text-[12.5px] truncate">{track.album}</div>
                </div>
                <div className="pt-2">
                  <Equalizer playing={isPlaying} />
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between px-2 mt-6 mb-2">
              <span className="text-[12px] uppercase tracking-widest text-ink-faint font-semibold">Next up</span>
              {upcoming.length > 0 && (
                <button className="text-[12px] text-ink-faint hover:text-ink" onClick={() => player.clearUpcoming()}>
                  Clear
                </button>
              )}
            </div>
            {upcoming.length === 0 ? (
              <div className="px-2 text-ink-faint text-[13px]">Nothing after this song.</div>
            ) : (
              upcoming.map((id, i) => {
                const t = byId.get(id);
                if (!t) return null;
                const pos = index + 1 + i;
                return (
                  <div
                    key={`${id}-${pos}`}
                    onDoubleClick={() => player.jumpTo(pos)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      openMenu(e, [
                        { label: 'Play now', onClick: () => player.jumpTo(pos) },
                        { label: 'Remove from queue', danger: true, onClick: () => player.removeFromQueue(pos) },
                        { separator: true },
                        ...trackMenu([id], {}).slice(3),
                      ]);
                    }}
                    className="group flex items-center gap-3 p-2 rounded-lg hover:bg-bg-hover cursor-default"
                    title="Double-click to play"
                  >
                    <Art track={t} className="w-10 h-10 rounded-md shrink-0" icon="w-4 h-4" size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">{t.title}</div>
                      <div className="truncate text-[12px] text-ink-soft">{t.artist}</div>
                    </div>
                    <span className="text-[12px] text-ink-faint tabular-nums group-hover:hidden">{formatTime(t.duration)}</span>
                    <button
                      className="icon-btn w-7 h-7 hidden group-hover:flex"
                      onClick={() => player.removeFromQueue(pos)}
                      aria-label="Remove from queue"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })
            )}
            {queue.length - index - 1 > upcoming.length && (
              <div className="px-2 pt-2 text-ink-faint text-[12px]">+ {queue.length - index - 1 - upcoming.length} more</div>
            )}
          </>
        ) : (
          <div className="h-full flex items-center justify-center text-ink-faint text-center px-6">Nothing playing yet. Double-click a song to start.</div>
        )}
      </div>
    </aside>
  );
}
