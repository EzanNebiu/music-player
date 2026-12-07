import { useMemo, useState, useSyncExternalStore } from 'react';
import { Check, ListPlus, Search, X } from 'lucide-react';
import { addToPlaylist, useData } from '../lib/store';
import { trackMatches } from '../lib/utils';
import { IS_ANDROID } from '../lib/platform';
import { useBack } from '../mobile/back';
import { Art } from './Art';

/* "Add songs" on a playlist: pick any number of songs from your library (search + tick), add them at once. */

let openFor: string | null = null;
const listeners = new Set<() => void>();
export function openAddSongs(playlistId: string) {
  openFor = playlistId;
  for (const l of listeners) l();
}
function close() {
  openFor = null;
  for (const l of listeners) l();
}

/** Mounted once in the app. */
export function AddSongsHost() {
  const id = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => openFor,
  );
  return id ? <AddSongs key={id} playlistId={id} /> : null;
}

function AddSongs({ playlistId }: { playlistId: string }) {
  const tracks = useData((d) => d.library.tracks);
  const playlist = useData((d) => d.playlists.find((p) => p.id === playlistId));
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  useBack(true, close);

  const inList = useMemo(() => new Set(playlist?.trackIds ?? []), [playlist]);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? tracks.filter((t) => trackMatches(t, q)) : tracks;
    return [...list].sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true }));
  }, [tracks, query]);
  const pickable = rows.filter((t) => !inList.has(t.id));
  const allPicked = pickable.length > 0 && pickable.every((t) => picked.has(t.id));

  if (!playlist) return null;

  function toggle(id: string) {
    if (inList.has(id)) return;
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    const next = new Set(picked);
    if (allPicked) for (const t of pickable) next.delete(t.id);
    else for (const t of pickable) next.add(t.id);
    setPicked(next);
  }

  function add() {
    // In the library's order, as shown.
    const ids = rows.filter((t) => picked.has(t.id)).map((t) => t.id);
    const rest = [...picked].filter((id) => !ids.includes(id));
    addToPlaylist(playlistId, [...ids, ...rest]);
    close();
  }

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div
        className={`bg-bg-solid flex flex-col overflow-hidden ${
          IS_ANDROID ? 'w-full h-full sheet-up safe-top safe-bottom' : 'w-[600px] max-w-[calc(100vw-32px)] h-[min(720px,88vh)] rounded-2xl border border-line shadow-pop'
        }`}
      >
        <div className="flex items-center gap-2 px-4 pt-4 pb-2">
          <div className="min-w-0 flex-1">
            <div className="font-display text-xl font-bold">Add songs</div>
            <div className="text-ink-soft text-[13px] truncate">to {playlist.name}</div>
          </div>
          <button className="icon-btn w-10 h-10" onClick={close} aria-label="Close">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="px-4 pb-2">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
            <input className="field h-11 pl-9 rounded-xl" placeholder="Search your library" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus={!IS_ANDROID} />
          </div>
        </div>
        <div className="flex items-center justify-between px-4 h-10 text-[13px]">
          <span className="text-ink-faint">{query ? `${rows.length} found` : `${tracks.length} songs`}</span>
          <button className="text-accent font-medium disabled:opacity-40" disabled={!pickable.length} onClick={toggleAll}>
            {allPicked ? 'Deselect all' : query ? 'Select all found' : 'Select all'}
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-2">
          {rows.length === 0 ? (
            <div className="py-16 text-center text-ink-faint">No songs match “{query}”</div>
          ) : (
            rows.map((t) => {
              const already = inList.has(t.id);
              const on = already || picked.has(t.id);
              return (
                <button
                  key={t.id}
                  role="checkbox"
                  aria-checked={on}
                  disabled={already}
                  onClick={() => toggle(t.id)}
                  className={`row-cv w-full flex items-center gap-3 px-2 h-[58px] rounded-lg text-left ${already ? 'opacity-50' : 'hover:bg-bg-hover active:bg-bg-hover'} ${
                    picked.has(t.id) ? 'bg-accent/10' : ''
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 ${on ? 'bg-accent border-accent' : 'border-ink-faint'}`}
                  >
                    {on && <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />}
                  </span>
                  <Art track={t} className="w-10 h-10 rounded-md shrink-0" icon="w-4 h-4" size={40} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{t.title}</span>
                    <span className="block truncate text-[12.5px] text-ink-soft">{already ? 'Already in this playlist' : t.artist}</span>
                  </span>
                </button>
              );
            })
          )}
        </div>
        <div className="p-3 border-t border-line">
          <button className="btn-accent w-full h-11" disabled={!picked.size} onClick={add}>
            <ListPlus className="w-4 h-4" /> {picked.size ? `Add ${picked.size} song${picked.size === 1 ? '' : 's'}` : 'Pick songs to add'}
          </button>
        </div>
      </div>
    </div>
  );
}
