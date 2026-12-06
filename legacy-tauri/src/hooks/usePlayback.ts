import { useState, useEffect, useRef } from 'react';
import type { Track, LoopMode, PlaybackState } from '../types';
import * as tauriApi from '../lib/tauri';

interface UsePlaybackOptions {
  onTrackEnded?: () => void;
  onTrackLoopOne?: (track: Track) => void;
}

export function usePlayback(options: UsePlaybackOptions = {}) {
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [volume, setVolumeState] = useState(0.8);
  const [isShuffled, setIsShuffled] = useState(false);
  const [loopMode, setLoopMode] = useState<LoopMode>('off');
  
  const positionIntervalRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);

  // Listen to backend playback state changes
  useEffect(() => {
    const unsubscribe = tauriApi.onPlaybackStateChange((state: PlaybackState) => {
      setIsPlaying(state.is_playing);
      setCurrentTrack(state.current_track);
      setVolumeState(state.volume);
      setLoopMode(state.loop_mode);
    });

    return () => {
      unsubscribe.then(fn => fn());
    };
  }, []);

  // Listen to track ended event
  useEffect(() => {
    const unsubscribe = tauriApi.onTrackEnded(() => {
      setIsPlaying(false);
      options.onTrackEnded?.();
    });

    return () => {
      unsubscribe.then(fn => fn());
    };
  }, [options.onTrackEnded]);

  // Listen to track loop one event
  useEffect(() => {
    const unsubscribe = tauriApi.onTrackLoopOne((track: Track) => {
      options.onTrackLoopOne?.(track);
    });

    return () => {
      unsubscribe.then(fn => fn());
    };
  }, [options.onTrackLoopOne]);

  // Position tracking (since rodio doesn't provide this)
  useEffect(() => {
    if (isPlaying) {
      startTimeRef.current = Date.now() - position * 1000;
      
      positionIntervalRef.current = setInterval(() => {
        const elapsed = (Date.now() - startTimeRef.current) / 1000;
        if (currentTrack && elapsed >= currentTrack.duration) {
          setPosition(currentTrack.duration);
        } else {
          setPosition(elapsed);
        }
      }, 100);
    } else {
      if (positionIntervalRef.current) {
        clearInterval(positionIntervalRef.current);
        positionIntervalRef.current = null;
      }
    }

    return () => {
      if (positionIntervalRef.current) {
        clearInterval(positionIntervalRef.current);
      }
    };
  }, [isPlaying, currentTrack]);

  async function play(track: Track) {
    try {
      await tauriApi.playTrack(track);
      setCurrentTrack(track);
      setIsPlaying(true);
      setPosition(0);
      startTimeRef.current = Date.now();
    } catch (error) {
      console.error('Failed to play track:', error);
    }
  }

  async function togglePlayPause() {
    try {
      if (isPlaying) {
        await tauriApi.pausePlayback();
        setIsPlaying(false);
      } else if (currentTrack) {
        await tauriApi.resumePlayback();
        setIsPlaying(true);
      }
    } catch (error) {
      console.error('Failed to toggle play/pause:', error);
    }
  }

  async function stop() {
    try {
      await tauriApi.stopPlayback();
      setIsPlaying(false);
      setCurrentTrack(null);
      setPosition(0);
    } catch (error) {
      console.error('Failed to stop playback:', error);
    }
  }

  async function setVolume(vol: number) {
    try {
      await tauriApi.setVolume(vol);
      setVolumeState(vol);
    } catch (error) {
      console.error('Failed to set volume:', error);
    }
  }

  async function cycleLoopMode() {
    const modes: LoopMode[] = ['off', 'all', 'one'];
    const currentIndex = modes.indexOf(loopMode);
    const nextMode = modes[(currentIndex + 1) % modes.length];
    
    try {
      await tauriApi.setLoopMode(nextMode);
      setLoopMode(nextMode);
    } catch (error) {
      console.error('Failed to set loop mode:', error);
    }
  }

  function setPositionLocal(pos: number) {
    setPosition(pos);
    startTimeRef.current = Date.now() - pos * 1000;
    
    // Note: Seeking in the backend is not implemented for MVP
    // This only updates the UI position
  }

  return {
    currentTrack,
    isPlaying,
    position,
    volume,
    isShuffled,
    loopMode,
    play,
    togglePlayPause,
    stop,
    setVolume,
    setPosition: setPositionLocal,
    setShuffled: setIsShuffled,
    cycleLoopMode,
  };
}
