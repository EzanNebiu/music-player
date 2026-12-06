import { useState } from 'react';
import { Library as LibraryIcon, Plus, MoreVertical, FolderOpen, Loader2, Download } from 'lucide-react';
import type { Playlist } from '../types';

interface SidebarProps {
  playlists: Playlist[];
  activeView: string;
  onViewChange: (view: string) => void;
  onCreatePlaylist: (name: string) => void;
  onDeletePlaylist: (id: string) => void;
  onRenamePlaylist: (id: string, newName: string) => void;
  onScanFolder: () => void;
  isScanning: boolean;
}

export function Sidebar({
  playlists,
  activeView,
  onViewChange,
  onCreatePlaylist,
  onDeletePlaylist,
  onRenamePlaylist,
  onScanFolder,
  isScanning,
}: SidebarProps) {
  const [isCreating, setIsCreating] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [menuOpen, setMenuOpen] = useState<string | null>(null);

  function handleCreate() {
    if (newPlaylistName.trim()) {
      onCreatePlaylist(newPlaylistName.trim());
      setNewPlaylistName('');
      setIsCreating(false);
    }
  }

  function handleRename(id: string) {
    if (editName.trim()) {
      onRenamePlaylist(id, editName.trim());
      setEditingId(null);
      setEditName('');
    }
  }

  function startRename(playlist: Playlist) {
    setEditingId(playlist.id);
    setEditName(playlist.name);
    setMenuOpen(null);
  }

  return (
    <div className="w-64 bg-surface-elevated border-r border-text-tertiary/10 flex flex-col">
      {/* Header */}
      <div className="p-4 border-b border-text-tertiary/10">
        <h1 className="text-xl font-semibold tracking-tight">Music Player</h1>
      </div>

      {/* Scan Folder Button */}
      <div className="p-4">
        <button
          onClick={onScanFolder}
          disabled={isScanning}
          className="w-full btn-primary flex items-center justify-center gap-2"
        >
          {isScanning ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Scanning...
            </>
          ) : (
            <>
              <FolderOpen className="w-4 h-4" />
              Scan Folder
            </>
          )}
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto">
        <div className="p-4 space-y-1">
          <button
            onClick={() => onViewChange('library')}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-win text-sm font-medium transition-colors ${
              activeView === 'library'
                ? 'bg-surface-raised text-text-primary'
                : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised/50'
            }`}
          >
            <LibraryIcon className="w-5 h-5" />
            Library
          </button>
          <button
            onClick={() => onViewChange('downloads')}
            className={`w-full flex items-center gap-3 px-3 py-2 rounded-win text-sm font-medium transition-colors ${
              activeView === 'downloads'
                ? 'bg-surface-raised text-text-primary'
                : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised/50'
            }`}
          >
            <Download className="w-5 h-5" />
            Downloads
          </button>
        </div>

        {/* Playlists */}
        <div className="px-4 py-2">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-text-tertiary">
              Playlists
            </h2>
            <button
              onClick={() => setIsCreating(true)}
              className="btn-icon p-1"
              title="Create playlist"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1">
            {isCreating && (
              <div className="px-3 py-2">
                <input
                  type="text"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleCreate();
                    if (e.key === 'Escape') {
                      setIsCreating(false);
                      setNewPlaylistName('');
                    }
                  }}
                  onBlur={handleCreate}
                  placeholder="Playlist name"
                  className="w-full bg-surface-raised border border-accent rounded px-2 py-1 text-sm focus:outline-none"
                  autoFocus
                />
              </div>
            )}

            {playlists.map((playlist) => (
              <div
                key={playlist.id}
                className={`group flex items-center gap-2 px-3 py-2 rounded-win text-sm transition-colors ${
                  activeView === playlist.id
                    ? 'bg-surface-raised text-text-primary'
                    : 'text-text-secondary hover:text-text-primary hover:bg-surface-raised/50'
                }`}
              >
                {editingId === playlist.id ? (
                  <input
                    type="text"
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleRename(playlist.id);
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    onBlur={() => handleRename(playlist.id)}
                    className="flex-1 bg-surface-raised border border-accent rounded px-2 py-1 text-sm focus:outline-none"
                    autoFocus
                  />
                ) : (
                  <>
                    <button
                      onClick={() => onViewChange(playlist.id)}
                      className="flex-1 text-left truncate"
                    >
                      {playlist.name}
                    </button>
                    <div className="relative">
                      <button
                        onClick={() =>
                          setMenuOpen(menuOpen === playlist.id ? null : playlist.id)
                        }
                        className="opacity-0 group-hover:opacity-100 btn-icon p-1"
                      >
                        <MoreVertical className="w-4 h-4" />
                      </button>
                      {menuOpen === playlist.id && (
                        <>
                          <div
                            className="fixed inset-0 z-10"
                            onClick={() => setMenuOpen(null)}
                          />
                          <div className="absolute right-0 top-6 z-20 bg-surface-raised rounded-win shadow-lg border border-text-tertiary/10 py-1 min-w-[120px]">
                            <button
                              onClick={() => startRename(playlist)}
                              className="w-full px-3 py-2 text-left text-sm hover:bg-surface-base"
                            >
                              Rename
                            </button>
                            <button
                              onClick={() => {
                                onDeletePlaylist(playlist.id);
                                setMenuOpen(null);
                              }}
                              className="w-full px-3 py-2 text-left text-sm text-red-500 hover:bg-surface-base"
                            >
                              Delete
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </div>
      </nav>
    </div>
  );
}
