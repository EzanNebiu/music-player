import { Music, Play } from 'lucide-react';
import type { Track } from '../types';

interface NowPlayingProps {
  track: Track | null;
  queue: Track[];
  currentIndex: number;
  onPlayTrack: (track: Track) => void;
}

export function NowPlaying({
  track,
  queue,
  currentIndex,
  onPlayTrack,
}: NowPlayingProps) {
  if (!track) {
    return (
      <div className="w-80 bg-surface-elevated border-l border-text-tertiary/10 flex flex-col items-center justify-center p-6 text-text-tertiary">
        <Music className="w-20 h-20 mb-4 opacity-30" />
        <p className="text-sm">Nothing playing</p>
      </div>
    );
  }

  return (
    <div className="w-80 bg-surface-elevated border-l border-text-tertiary/10 flex flex-col overflow-hidden">
      {/* Album Art */}
      <div className="p-6">
        {track.album_art ? (
          <img
            src={track.album_art}
            alt={track.album}
            className="w-full aspect-square rounded-win object-cover shadow-lg"
          />
        ) : (
          <div className="w-full aspect-square bg-surface-raised rounded-win flex items-center justify-center shadow-lg">
            <Music className="w-24 h-24 text-text-tertiary opacity-30" />
          </div>
        )}
      </div>

      {/* Track Info */}
      <div className="px-6 pb-4 border-b border-text-tertiary/10">
        <h3 className="font-semibold text-lg truncate mb-1">{track.title}</h3>
        <p className="text-text-secondary text-sm truncate">{track.artist}</p>
        <p className="text-text-tertiary text-xs truncate mt-1">{track.album}</p>
      </div>

      {/* Queue */}
      <div className="flex-1 overflow-hidden flex flex-col">
        <div className="px-6 py-3 border-b border-text-tertiary/10">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
            Up Next ({queue.length})
          </h4>
        </div>
        <div className="flex-1 overflow-y-auto">
          {queue.map((queueTrack, index) => {
            const isCurrent = index === currentIndex;
            return (
              <div
                key={`${queueTrack.id}-${index}`}
                onClick={() => !isCurrent && onPlayTrack(queueTrack)}
                className={`group px-6 py-3 cursor-pointer transition-colors ${
                  isCurrent
                    ? 'bg-accent/10 text-accent'
                    : 'hover:bg-surface-raised text-text-primary'
                }`}
              >
                <div className="flex items-center gap-3">
                  {queueTrack.album_art ? (
                    <img
                      src={queueTrack.album_art}
                      alt={queueTrack.album}
                      className="w-10 h-10 rounded object-cover flex-shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 bg-surface-base rounded flex items-center justify-center flex-shrink-0">
                      <Music className="w-5 h-5 text-text-tertiary" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="font-medium text-sm truncate">
                      {queueTrack.title}
                    </p>
                    <p className="text-text-secondary text-xs truncate">
                      {queueTrack.artist}
                    </p>
                  </div>
                  {isCurrent ? (
                    <div className="w-4 h-4 flex items-center justify-center">
                      <div className="w-1 h-1 bg-accent rounded-full animate-pulse" />
                    </div>
                  ) : (
                    <Play className="w-4 h-4 opacity-0 group-hover:opacity-100 transition-opacity" />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
