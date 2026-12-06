import { useState, useMemo } from 'react';
import { Search, Play, Plus, Music, MoreVertical } from 'lucide-react';
import type { Track, Playlist } from '../types';
import { formatTime } from '../lib/utils';

interface LibraryProps {
  tracks: Track[];
  onPlayTrack: (track: Track, queue: Track[]) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  playlists: Playlist[];
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayPlaylist?: () => void;
  playlistName?: string;
}

type SortField = 'title' | 'artist' | 'album' | 'duration';

export function Library({
  tracks,
  onPlayTrack,
  onAddToPlaylist,
  playlists,
  currentTrack,
  isPlaying,
  onPlayPlaylist,
  playlistName,
}: LibraryProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [sortField, setSortField] = useState<SortField>('title');
  const [sortAsc, setSortAsc] = useState(true);
  const [menuTrackId, setMenuTrackId] = useState<string | null>(null);

  const filteredAndSorted = useMemo(() => {
    let filtered = tracks;

    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = tracks.filter(
        (track) =>
          track.title.toLowerCase().includes(query) ||
          track.artist.toLowerCase().includes(query) ||
          track.album.toLowerCase().includes(query)
      );
    }

    const sorted = [...filtered].sort((a, b) => {
      let aVal: string | number = a[sortField];
      let bVal: string | number = b[sortField];

      if (typeof aVal === 'string' && typeof bVal === 'string') {
        return sortAsc
          ? aVal.localeCompare(bVal)
          : bVal.localeCompare(aVal);
      }

      return sortAsc
        ? (aVal as number) - (bVal as number)
        : (bVal as number) - (aVal as number);
    });

    return sorted;
  }, [tracks, searchQuery, sortField, sortAsc]);

  function handleSort(field: SortField) {
    if (sortField === field) {
      setSortAsc(!sortAsc);
    } else {
      setSortField(field);
      setSortAsc(true);
    }
  }

  function handlePlayAll() {
    if (filteredAndSorted.length > 0) {
      onPlayTrack(filteredAndSorted[0], filteredAndSorted);
    }
  }

  return (
    <div className="flex-1 flex flex-col bg-surface-base">
      {/* Header */}
      <div className="p-6 border-b border-text-tertiary/10">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-2xl font-semibold">
            {playlistName || 'Library'}
          </h2>
          {(onPlayPlaylist || tracks.length > 0) && (
            <button
              onClick={onPlayPlaylist || handlePlayAll}
              className="btn-primary flex items-center gap-2"
            >
              <Play className="w-4 h-4" />
              Play All
            </button>
          )}
        </div>

        {/* Search */}
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-text-tertiary" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tracks, artists, albums..."
            className="w-full bg-surface-elevated border border-text-tertiary/10 rounded-win pl-10 pr-4 py-2 focus:outline-none focus:border-accent transition-colors"
          />
        </div>
      </div>

      {/* Track List */}
      <div className="flex-1 overflow-y-auto">
        {tracks.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-text-tertiary">
            <Music className="w-16 h-16 mb-4 opacity-50" />
            <p className="text-lg">No tracks yet</p>
            <p className="text-sm">Scan a folder to add music</p>
          </div>
        ) : filteredAndSorted.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-text-tertiary">
            <Search className="w-16 h-16 mb-4 opacity-50" />
            <p className="text-lg">No results found</p>
          </div>
        ) : (
          <div className="px-6 py-4">
            {/* Table Header */}
            <div className="grid grid-cols-12 gap-4 px-4 py-2 text-xs font-medium text-text-tertiary uppercase tracking-wider border-b border-text-tertiary/10">
              <div className="col-span-1">#</div>
              <button
                onClick={() => handleSort('title')}
                className="col-span-5 text-left hover:text-text-primary"
              >
                Title {sortField === 'title' && (sortAsc ? '↑' : '↓')}
              </button>
              <button
                onClick={() => handleSort('artist')}
                className="col-span-3 text-left hover:text-text-primary"
              >
                Artist {sortField === 'artist' && (sortAsc ? '↑' : '↓')}
              </button>
              <button
                onClick={() => handleSort('album')}
                className="col-span-2 text-left hover:text-text-primary"
              >
                Album {sortField === 'album' && (sortAsc ? '↑' : '↓')}
              </button>
              <button
                onClick={() => handleSort('duration')}
                className="col-span-1 text-right hover:text-text-primary"
              >
                Duration {sortField === 'duration' && (sortAsc ? '↑' : '↓')}
              </button>
            </div>

            {/* Tracks */}
            <div className="space-y-1 mt-2">
              {filteredAndSorted.map((track, index) => {
                const isCurrentTrack = currentTrack?.id === track.id;
                return (
                  <div
                    key={track.id}
                    onDoubleClick={() => onPlayTrack(track, filteredAndSorted)}
                    className={`group grid grid-cols-12 gap-4 px-4 py-3 rounded-win cursor-pointer transition-colors ${
                      isCurrentTrack && isPlaying
                        ? 'bg-accent/10 text-accent'
                        : 'hover:bg-surface-elevated text-text-primary'
                    }`}
                  >
                    <div className="col-span-1 flex items-center text-text-tertiary text-sm">
                      <span className="group-hover:hidden">{index + 1}</span>
                      <Play
                        className="hidden group-hover:block w-4 h-4"
                        onClick={() => onPlayTrack(track, filteredAndSorted)}
                      />
                    </div>
                    <div className="col-span-5 flex items-center gap-3 min-w-0">
                      {track.album_art ? (
                        <img
                          src={track.album_art}
                          alt={track.album}
                          className="w-10 h-10 rounded object-cover flex-shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 bg-surface-raised rounded flex items-center justify-center flex-shrink-0">
                          <Music className="w-5 h-5 text-text-tertiary" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <p className="font-medium truncate">{track.title}</p>
                      </div>
                    </div>
                    <div className="col-span-3 flex items-center text-text-secondary text-sm truncate">
                      {track.artist}
                    </div>
                    <div className="col-span-2 flex items-center text-text-secondary text-sm truncate">
                      {track.album}
                    </div>
                    <div className="col-span-1 flex items-center justify-end text-text-secondary text-sm relative">
                      <span className="group-hover:hidden">
                        {formatTime(track.duration)}
                      </span>
                      <div className="hidden group-hover:flex items-center gap-2">
                        <span>{formatTime(track.duration)}</span>
                        <div className="relative">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuTrackId(
                                menuTrackId === track.id ? null : track.id
                              );
                            }}
                            className="btn-icon p-1"
                          >
                            <MoreVertical className="w-4 h-4" />
                          </button>
                          {menuTrackId === track.id && (
                            <>
                              <div
                                className="fixed inset-0 z-10"
                                onClick={() => setMenuTrackId(null)}
                              />
                              <div className="absolute right-0 top-6 z-20 bg-surface-raised rounded-win shadow-lg border border-text-tertiary/10 py-1 min-w-[160px]">
                                <div className="px-3 py-2 text-xs text-text-tertiary">
                                  Add to playlist
                                </div>
                                {playlists.map((playlist) => (
                                  <button
                                    key={playlist.id}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onAddToPlaylist(playlist.id, track);
                                      setMenuTrackId(null);
                                    }}
                                    className="w-full px-3 py-2 text-left text-sm hover:bg-surface-base flex items-center gap-2"
                                  >
                                    <Plus className="w-4 h-4" />
                                    {playlist.name}
                                  </button>
                                ))}
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
