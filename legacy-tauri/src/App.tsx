import { useState } from 'react';
import { Sidebar } from './components/Sidebar';
import { Library } from './components/Library';
import { Downloads } from './components/Downloads';
import { NowPlaying } from './components/NowPlaying';
import { PlaybackControls } from './components/PlaybackControls';
import { usePlayback } from './hooks/usePlayback';
import { useLibrary } from './hooks/useLibrary';
import { usePlaylists } from './hooks/usePlaylists';
import { useDownloads } from './hooks/useDownloads';
import type { Track, Playlist } from './types';

function App() {
  const [activeView, setActiveView] = useState<'library' | string>('library');
  const [currentQueue, setCurrentQueue] = useState<Track[]>([]);
  const [queueIndex, setQueueIndex] = useState(0);

  const library = useLibrary();
  const playlists = usePlaylists();
  const downloads = useDownloads({
    onTrackDownloaded: (track) => {
      library.addTrack(track);
    },
  });
  const playback = usePlayback({
    onTrackEnded: handleNext,
    onTrackLoopOne: handleLoopOne,
  });

  function handleLoopOne(track: Track) {
    playback.play(track);
  }

  function handleNext() {
    if (playback.loopMode === 'all' && queueIndex >= currentQueue.length - 1) {
      // Loop back to start
      setQueueIndex(0);
      if (currentQueue[0]) {
        playback.play(currentQueue[0]);
      }
    } else if (queueIndex < currentQueue.length - 1) {
      const nextIndex = queueIndex + 1;
      setQueueIndex(nextIndex);
      playback.play(currentQueue[nextIndex]);
    } else {
      // End of queue, stop playback
      playback.stop();
    }
  }

  function handlePrevious() {
    if (playback.position > 3) {
      // If more than 3 seconds into track, restart it
      playback.setPosition(0);
    } else if (queueIndex > 0) {
      const prevIndex = queueIndex - 1;
      setQueueIndex(prevIndex);
      playback.play(currentQueue[prevIndex]);
    }
  }

  function handlePlayTrack(track: Track, queue?: Track[]) {
    const newQueue = queue || [track];
    setCurrentQueue(newQueue);
    setQueueIndex(newQueue.findIndex(t => t.id === track.id));
    playback.play(track);
  }

  function handlePlayPlaylist(playlist: Playlist) {
    if (playlist.tracks.length > 0) {
      const queue = playback.isShuffled 
        ? shuffleQueue(playlist.tracks)
        : playlist.tracks;
      setCurrentQueue(queue);
      setQueueIndex(0);
      playback.play(queue[0]);
      setActiveView(playlist.id);
    }
  }

  function shuffleQueue(tracks: Track[]): Track[] {
    const shuffled = [...tracks];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    return shuffled;
  }

  function handleToggleShuffle() {
    const newShuffled = !playback.isShuffled;
    playback.setShuffled(newShuffled);

    // Re-shuffle the current queue if enabling shuffle
    if (newShuffled && currentQueue.length > 0) {
      const currentTrack = currentQueue[queueIndex];
      const shuffled = shuffleQueue(currentQueue);
      setCurrentQueue(shuffled);
      setQueueIndex(shuffled.findIndex(t => t.id === currentTrack?.id) || 0);
    }
  }

  const currentPlaylist = playlists.playlists.find(p => p.id === activeView);
  const displayTracks = activeView === 'library' 
    ? library.tracks 
    : currentPlaylist?.tracks || [];

  return (
    <div className="h-screen flex flex-col bg-surface-base overflow-hidden">
      <div className="flex-1 flex overflow-hidden">
        <Sidebar
          playlists={playlists.playlists}
          activeView={activeView}
          onViewChange={setActiveView}
          onCreatePlaylist={playlists.create}
          onDeletePlaylist={playlists.remove}
          onRenamePlaylist={playlists.rename}
          onScanFolder={library.scanFolder}
          isScanning={library.isScanning}
        />
        
        <div className="flex-1 flex overflow-hidden">
          {activeView === 'downloads' ? (
            <Downloads
              folders={library.folders}
              downloads={downloads.downloads}
              onDownload={downloads.addDownload}
              onClearCompleted={downloads.clearCompleted}
              onDismiss={downloads.dismiss}
            />
          ) : (
            <>
              <Library
                tracks={displayTracks}
                onPlayTrack={handlePlayTrack}
                onAddToPlaylist={playlists.addTrack}
                playlists={playlists.playlists}
                currentTrack={playback.currentTrack}
                isPlaying={playback.isPlaying}
                onPlayPlaylist={currentPlaylist ? () => handlePlayPlaylist(currentPlaylist) : undefined}
                playlistName={currentPlaylist?.name}
              />

              <NowPlaying
                track={playback.currentTrack}
                queue={currentQueue}
                currentIndex={queueIndex}
                onPlayTrack={(track) => {
                  const index = currentQueue.findIndex(t => t.id === track.id);
                  setQueueIndex(index);
                  playback.play(track);
                }}
              />
            </>
          )}
        </div>
      </div>

      <PlaybackControls
        track={playback.currentTrack}
        isPlaying={playback.isPlaying}
        position={playback.position}
        volume={playback.volume}
        isShuffled={playback.isShuffled}
        loopMode={playback.loopMode}
        onPlayPause={playback.togglePlayPause}
        onNext={handleNext}
        onPrevious={handlePrevious}
        onSeek={playback.setPosition}
        onVolumeChange={playback.setVolume}
        onToggleShuffle={handleToggleShuffle}
        onToggleLoop={playback.cycleLoopMode}
      />
    </div>
  );
}

export default App;
