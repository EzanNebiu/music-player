import { memo, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Circle, ListMinus, ListPlus, MoreVertical, Play, Trash2, X } from 'lucide-react';
import type { Track } from '../types';
import { player, usePlayer } from '../lib/player';
import { deleteSongs, removeFromPlaylist } from '../lib/store';
import { playlistSubmenu, trackMenu } from '../lib/trackMenu';
import { openMenu } from '../lib/ui';
import { formatTime, trackMatches } from '../lib/utils';
import { Art } from '../components/Art';
import { Equalizer } from '../components/TrackList';
import { useBack } from './back';

export type MobileSort = 'title' | 'artist' | 'album' | 'added' | 'order';

const anchor = { clientX: 0, clientY: 0 };

const Row = memo(function Row({
  track: t,
  current,
  playing,
  selecting,
  selected,
  onTap,
  onHold,
  onMore,
}: {
  track: Track;
  current: boolean;
  playing: boolean;
  selecting: boolean;
  selected: boolean;
  onTap: (id: string) => void;
  onHold: (id: string) => void;
  onMore: (id: string) => void;
}) {
  return (
    <div
      role="row"
      aria-selected={selected}
      onClick={() => onTap(t.id)}
      onContextMenu={(e) => {
        // Long-press on Android.
        e.preventDefault();
        onHold(t.id);
      }}
      className={`row-cv flex items-center gap-3 pl-4 pr-1 h-[64px] active:bg-bg-hover ${selected ? 'bg-accent/15' : ''}`}
    >
      {selecting && (selected ? <CheckCircle2 className="w-5 h-5 text-accent shrink-0" /> : <Circle className="w-5 h-5 text-ink-faint shrink-0" />)}
      <Art track={t} className="w-12 h-12 rounded-lg shrink-0" icon="w-5 h-5" size={48} />
      <div className="min-w-0 flex-1">
        <div className={`truncate font-medium text-[15px] ${current ? 'text-accent' : 'text-ink'}`}>{t.title}</div>
        <div className="truncate text-[13px] text-ink-soft flex items-center gap-1.5">
          {current && <Equalizer playing={playing} />}
          <span className="truncate">
            {t.artist}
            {t.duration ? ` · ${formatTime(t.duration)}` : ''}
          </span>
        </div>
      </div>
      {!selecting && (
        <button
          className="w-11 h-11 flex items-center justify-center text-ink-soft shrink-0"
          aria-label="More"
          onClick={(e) => {
            e.stopPropagation();
            onMore(t.id);
          }}
        >
          <MoreVertical className="w-5 h-5" />
        </button>
      )}
    </div>
  );
});

export function sortTracks(list: Track[], sort: MobileSort) {
  if (sort === 'order') return list;
  const out = list.slice();
  out.sort((a, b) => {
    if (sort === 'added') return b.addedAt - a.addedAt;
    const r = a[sort].localeCompare(b[sort], undefined, { sensitivity: 'base', numeric: true });
    return r || a.title.localeCompare(b.title);
  });
  return out;
}

/** The song list on the phone: tap to play, ⋮ for options, long-press to select several. */
export function MobileTrackList({
  tracks,
  query,
  sort,
  playlistId,
  empty,
  header,
}: {
  tracks: Track[];
  query: string;
  sort: MobileSort;
  playlistId?: string;
  empty: React.ReactNode;
  header?: React.ReactNode;
}) {
  const currentId = usePlayer((s) => s.queue[s.index]);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const [selected, setSelected] = useState<Set<string> | null>(null);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sortTracks(q ? tracks.filter((t) => trackMatches(t, q)) : tracks, sort);
  }, [tracks, query, sort]);
  const ids = useMemo(() => rows.map((t) => t.id), [rows]);

  useEffect(() => setSelected(null), [playlistId]);
  useBack(!!selected, () => setSelected(null));

  const selecting = !!selected;
  const sel = () => ids.filter((id) => selected?.has(id));

  function toggle(id: string) {
    const next = new Set(selected ?? []);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next.size ? next : null);
  }

  const onTap = (id: string) => {
    if (selected) toggle(id);
    else player.playList(ids, id);
  };
  const onHold = (id: string) => {
    if (navigator.vibrate) navigator.vibrate(15);
    toggle(id);
  };
  const onMore = (id: string) => openMenu(anchor, trackMenu([id], { playAll: () => player.playList(ids, id), playlistId }));

  return (
    <div className="pb-4">
      {selecting && (
        // Sits over the page header so the list doesn't jump when a selection starts.
        <div className="fixed left-0 right-0 top-0 z-30 safe-top bg-bg-solid border-b border-line shadow-pop">
        <div className="flex items-center gap-1 px-2 h-14">
          <button className="w-11 h-11 flex items-center justify-center" onClick={() => setSelected(null)} aria-label="Clear selection">
            <X className="w-5 h-5" />
          </button>
          <span className="font-semibold flex-1">{selected!.size} selected</span>
          <button className="text-[13px] font-medium text-accent px-2 h-11" onClick={() => setSelected(new Set(ids))}>
            All
          </button>
          <button className="w-11 h-11 flex items-center justify-center" aria-label="Play selected" onClick={() => player.playList(sel())}>
            <Play className="w-5 h-5" />
          </button>
          <button
            className="h-9 px-3 mx-1 rounded-full bg-accent text-white text-[13px] font-semibold flex items-center gap-1.5"
            aria-label="Add to playlist"
            onClick={() => openMenu(anchor, playlistSubmenu(sel(), playlistId))}
          >
            <ListPlus className="w-4 h-4" /> Playlist
          </button>
          {playlistId && (
            <button
              className="w-11 h-11 flex items-center justify-center"
              aria-label="Remove from playlist"
              onClick={() => {
                removeFromPlaylist(playlistId, sel());
                setSelected(null);
              }}
            >
              <ListMinus className="w-5 h-5" />
            </button>
          )}
          <button
            className="w-11 h-11 flex items-center justify-center text-accent"
            aria-label="Delete selected"
            onClick={() => void deleteSongs(sel()).then((ok) => ok && setSelected(null))}
          >
            <Trash2 className="w-5 h-5" />
          </button>
        </div>
        </div>
      )}
      {header}
      {!tracks.length ? (
        empty
      ) : rows.length === 0 ? (
        <div className="py-16 text-center text-ink-faint px-6">No songs match “{query}”</div>
      ) : (
        rows.map((t) => (
          <Row
            key={t.id}
            track={t}
            current={t.id === currentId}
            playing={isPlaying}
            selecting={selecting}
            selected={!!selected?.has(t.id)}
            onTap={onTap}
            onHold={onHold}
            onMore={onMore}
          />
        ))
      )}
    </div>
  );
}
