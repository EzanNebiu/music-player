import {
  Play,
  Pause,
  SkipForward,
  SkipBack,
  Shuffle,
  Repeat,
  Repeat1,
  Volume2,
  VolumeX,
  Music,
} from 'lucide-react';
import type { Track, LoopMode } from '../types';
import { formatTime } from '../lib/utils';

interface PlaybackControlsProps {
  track: Track | null;
  isPlaying: boolean;
  position: number;
  volume: number;
  isShuffled: boolean;
  loopMode: LoopMode;
  onPlayPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeek: (position: number) => void;
  onVolumeChange: (volume: number) => void;
  onToggleShuffle: () => void;
  onToggleLoop: () => void;
}

export function PlaybackControls({
  track,
  isPlaying,
  position,
  volume,
  isShuffled,
  loopMode,
  onPlayPause,
  onNext,
  onPrevious,
  onSeek,
  onVolumeChange,
  onToggleShuffle,
  onToggleLoop,
}: PlaybackControlsProps) {
  const duration = track?.duration || 0;
  const progress = duration > 0 ? (position / duration) * 100 : 0;
  const isMuted = volume === 0;

  function handleSeek(e: React.ChangeEvent<HTMLInputElement>) {
    const newPosition = (parseFloat(e.target.value) / 100) * duration;
    onSeek(newPosition);
  }

  function handleVolumeChange(e: React.ChangeEvent<HTMLInputElement>) {
    onVolumeChange(parseFloat(e.target.value));
  }

  function toggleMute() {
    onVolumeChange(isMuted ? 0.8 : 0);
  }

  return (
    <div className="h-24 bg-surface-elevated border-t border-text-tertiary/10 flex items-center px-6 gap-6">
      {/* Track Info */}
      <div className="w-64 flex items-center gap-3">
        {track ? (
          <>
            {track.album_art ? (
              <img
                src={track.album_art}
                alt={track.album}
                className="w-14 h-14 rounded object-cover"
              />
            ) : (
              <div className="w-14 h-14 bg-surface-raised rounded flex items-center justify-center">
                <Music className="w-6 h-6 text-text-tertiary" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="font-medium text-sm truncate">{track.title}</p>
              <p className="text-text-secondary text-xs truncate">
                {track.artist}
              </p>
            </div>
          </>
        ) : (
          <div className="text-text-tertiary text-sm">No track playing</div>
        )}
      </div>

      {/* Controls */}
      <div className="flex-1 flex flex-col items-center gap-2">
        {/* Buttons */}
        <div className="flex items-center gap-2">
          <button
            onClick={onToggleShuffle}
            className={`btn-icon ${isShuffled ? 'text-accent' : 'text-text-secondary'}`}
            title="Shuffle"
          >
            <Shuffle className="w-5 h-5" />
          </button>

          <button
            onClick={onPrevious}
            className="btn-icon text-text-primary"
            disabled={!track}
            title="Previous"
          >
            <SkipBack className="w-5 h-5" />
          </button>

          <button
            onClick={onPlayPause}
            disabled={!track}
            className="w-10 h-10 bg-accent hover:bg-accent-hover active:bg-accent-active text-white rounded-full flex items-center justify-center transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            title={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? (
              <Pause className="w-5 h-5" />
            ) : (
              <Play className="w-5 h-5 ml-0.5" />
            )}
          </button>

          <button
            onClick={onNext}
            className="btn-icon text-text-primary"
            disabled={!track}
            title="Next"
          >
            <SkipForward className="w-5 h-5" />
          </button>

          <button
            onClick={onToggleLoop}
            className={`btn-icon ${
              loopMode !== 'off' ? 'text-accent' : 'text-text-secondary'
            }`}
            title={
              loopMode === 'off'
                ? 'Loop off'
                : loopMode === 'all'
                ? 'Loop all'
                : 'Loop one'
            }
          >
            {loopMode === 'one' ? (
              <Repeat1 className="w-5 h-5" />
            ) : (
              <Repeat className="w-5 h-5" />
            )}
          </button>
        </div>

        {/* Progress Bar */}
        <div className="w-full max-w-2xl flex items-center gap-2">
          <span className="text-xs text-text-secondary w-10 text-right">
            {formatTime(position)}
          </span>
          <div className="flex-1 relative group">
            <input
              type="range"
              min="0"
              max="100"
              value={progress}
              onChange={handleSeek}
              disabled={!track}
              className="w-full h-1 bg-surface-raised rounded-full appearance-none cursor-pointer disabled:cursor-not-allowed [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-accent [&::-webkit-slider-thumb]:opacity-0 [&::-webkit-slider-thumb]:group-hover:opacity-100 [&::-webkit-slider-thumb]:transition-opacity"
              style={{
                background: `linear-gradient(to right, rgb(0, 120, 212) 0%, rgb(0, 120, 212) ${progress}%, rgb(37, 37, 37) ${progress}%, rgb(37, 37, 37) 100%)`,
              }}
            />
          </div>
          <span className="text-xs text-text-secondary w-10">
            {formatTime(duration)}
          </span>
        </div>
      </div>

      {/* Volume */}
      <div className="w-32 flex items-center gap-2">
        <button
          onClick={toggleMute}
          className="btn-icon text-text-secondary"
          title={isMuted ? 'Unmute' : 'Mute'}
        >
          {isMuted ? (
            <VolumeX className="w-5 h-5" />
          ) : (
            <Volume2 className="w-5 h-5" />
          )}
        </button>
        <div className="flex-1 relative group">
          <input
            type="range"
            min="0"
            max="1"
            step="0.01"
            value={volume}
            onChange={handleVolumeChange}
            className="w-full h-1 bg-surface-raised rounded-full appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:h-3 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-accent [&::-webkit-slider-thumb]:opacity-0 [&::-webkit-slider-thumb]:group-hover:opacity-100 [&::-webkit-slider-thumb]:transition-opacity"
            style={{
              background: `linear-gradient(to right, rgb(0, 120, 212) 0%, rgb(0, 120, 212) ${
                volume * 100
              }%, rgb(37, 37, 37) ${
                volume * 100
              }%, rgb(37, 37, 37) 100%)`,
            }}
          />
        </div>
      </div>
    </div>
  );
}
