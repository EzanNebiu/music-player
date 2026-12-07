import { Check } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { ArrowDown, ArrowUp, CheckSquare, Clock, ListMinus, ListPlus, MoreHorizontal, Play, Trash2, X } from 'lucide-react';
import type { Track } from '../types';
import { player, usePlayer } from '../lib/player';
import { deleteSongs, moveInPlaylist, removeFromPlaylist } from '../lib/store';
import { playlistSubmenu, trackMenu } from '../lib/trackMenu';
import { openMenu } from '../lib/ui';
import { formatTime, trackMatches } from '../lib/utils';
import { Art } from './Art';

type SortKey = 'order' | 'title' | 'artist' | 'album' | 'added' | 'duration';

export const DRAG_TYPE = 'application/x-music-tracks';

const COLS = 'grid-cols-[44px_minmax(0,6fr)_minmax(0,3fr)_minmax(0,2fr)_64px_40px]';

export function Equalizer({ playing }: { playing: boolean }) {
  return (
    <span className="flex items-end gap-[2px] h-3.5" aria-label="Now playing">
      {[0, 0.25, 0.5].map((d) => (
        <span
          key={d}
          className={`w-[3px] h-full bg-accent rounded-sm origin-bottom ${playing ? 'animate-eq' : ''}`}
          style={{ animationDelay: `${-d}s`, transform: playing ? undefined : 'scaleY(0.35)' }}
        />
      ))}
    </span>
  );
}

interface RowProps {
  track: Track;
  n: number;
  selected: boolean;
  current: boolean;
  playing: boolean;
  showAdded: boolean;
  dropLine: boolean;
  onMouseDown: (e: React.MouseEvent, id: string) => void;
  onToggle: (id: string) => void;
  selecting: boolean;
  onPlay: (id: string) => void;
  onMenu: (e: React.MouseEvent | DOMRect, id: string) => void;
  onDragStart: (e: React.DragEvent, id: string) => void;
  onDragOver?: (e: React.DragEvent, id: string) => void;
}

const Row = memo(function Row({ track: t, n, selected, current, playing, showAdded, dropLine, selecting, ...h }: RowProps) {
  return (
    <div
      role="row"
      aria-selected={selected}
      draggable
      onDragStart={(e) => h.onDragStart(e, t.id)}
      onDragOver={h.onDragOver && ((e) => h.onDragOver!(e, t.id))}
      onMouseDown={(e) => h.onMouseDown(e, t.id)}
      onDoubleClick={() => h.onPlay(t.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        h.onMenu(e, t.id);
      }}
      className={`row-cv group relative grid ${COLS} items-center gap-3 pl-9 pr-3 h-[52px] rounded-lg ${
        selected ? 'bg-bg-active' : 'hover:bg-bg-hover'
      }`}
    >
      {dropLine && <div className="absolute -top-px left-2 right-2 h-0.5 bg-accent rounded-full pointer-events-none" />}
      {/* Tick box: select several songs without holding Ctrl (always shown once a selection has started). */}
      <button
        role="checkbox"
        aria-checked={selected}
        aria-label={`Select ${t.title}`}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={() => h.onToggle(t.id)}
        className={`absolute left-2.5 top-1/2 -translate-y-1/2 w-[18px] h-[18px] rounded-[5px] border-2 flex items-center justify-center ${
          selected ? 'bg-accent border-accent' : 'border-ink-faint bg-bg-solid'
        } ${selecting || selected ? 'flex' : 'hidden group-hover:flex'}`}
      >
        {selected && <Check className="w-3 h-3 text-white" strokeWidth={3} />}
      </button>
      <div className="flex items-center justify-center text-ink-faint tabular-nums text-[13px]">
        {current ? (
          <span className="group-hover:hidden">
            <Equalizer playing={playing} />
          </span>
        ) : (
          <span className="group-hover:hidden">{n}</span>
        )}
        <button
          className="hidden group-hover:flex text-ink"
          aria-label={`Play ${t.title}`}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={() => (current ? player.toggle() : h.onPlay(t.id))}
        >
          <Play className="w-4 h-4 fill-current" />
        </button>
      </div>
      <div className="flex items-center gap-3 min-w-0">
        <Art track={t} className="w-9 h-9 rounded-md shrink-0" icon="w-4 h-4" size={36} />
        <div className="min-w-0">
          <div className={`truncate font-medium ${current ? 'text-accent' : 'text-ink'}`}>{t.title}</div>
          <div className="truncate text-[12.5px] text-ink-soft">{t.artist}</div>
        </div>
      </div>
      <div className="truncate text-ink-soft">{t.album}</div>
      <div className="truncate text-ink-faint text-[12.5px]">
        {showAdded ? new Date(t.addedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''}
      </div>
      <div className="text-right text-ink-soft tabular-nums">{formatTime(t.duration)}</div>
      <button
        className="icon-btn opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        aria-label="More"
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => h.onMenu(e.currentTarget.getBoundingClientRect(), t.id)}
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>
    </div>
  );
});

export function TrackList({
  tracks,
  query,
  playlistId,
  defaultSort,
  emptyText,
}: {
  tracks: Track[];
  query: string;
  playlistId?: string;
  defaultSort: SortKey;
  emptyText: React.ReactNode;
}) {
  const [sort, setSort] = useState<{ key: SortKey; asc: boolean }>({ key: defaultSort, asc: true });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const anchor = useRef<string | null>(null);
  const [dropBefore, setDropBefore] = useState<string | null | undefined>(undefined);
  const boxRef = useRef<HTMLDivElement>(null);
  const currentId = usePlayer((s) => s.queue[s.index]);
  const isPlaying = usePlayer((s) => s.isPlaying);

  // Reset when switching between library / playlists.
  useEffect(() => {
    setSort({ key: defaultSort, asc: true });
    setSelected(new Set());
  }, [playlistId, defaultSort]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? tracks.filter((t) => trackMatches(t, q)) : tracks.slice();
    const k = sort.key;
    if (k !== 'order') {
      const dir = sort.asc ? 1 : -1;
      list.sort((a, b) => {
        let r: number;
        if (k === 'duration') r = a.duration - b.duration;
        else if (k === 'added') r = a.addedAt - b.addedAt;
        else r = a[k].localeCompare(b[k], undefined, { sensitivity: 'base', numeric: true });
        return r * dir || a.title.localeCompare(b.title);
      });
    } else if (!sort.asc) list.reverse();
    return list;
  }, [tracks, query, sort]);

  const ids = useMemo(() => rows.map((t) => t.id), [rows]);
  const canReorder = !!playlistId && sort.key === 'order' && sort.asc && !query.trim();

  function toggleSort(key: SortKey) {
    setSort((s) => (s.key === key ? { key, asc: !s.asc } : { key, asc: key !== 'added' }));
  }

  const toggleOne = useCallback((id: string) => {
    anchor.current = id;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  function selectedIds(id?: string): string[] {
    if (id && !selected.has(id)) return [id];
    return ids.filter((x) => selected.has(x));
  }

  function onMouseDown(e: React.MouseEvent, id: string) {
    if (e.button === 2 && selected.has(id)) return; // right-click keeps a multi-selection
    if (e.shiftKey && anchor.current) {
      const a = ids.indexOf(anchor.current);
      const b = ids.indexOf(id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      setSelected(new Set(ids.slice(lo, hi + 1)));
      return;
    }
    if (e.ctrlKey) {
      const next = new Set(selected);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setSelected(next);
    } else if (!selected.has(id) || selected.size > 1 || e.button === 2) setSelected(new Set([id]));
    anchor.current = id;
  }

  function play(id: string) {
    player.playList(ids, id);
  }

  function onMenu(e: React.MouseEvent | DOMRect, id: string) {
    const sel = selectedIds(id);
    if (!selected.has(id)) {
      setSelected(new Set([id]));
      anchor.current = id;
    }
    openMenu(e as any, trackMenu(sel, { playAll: sel.length === 1 ? () => play(id) : undefined, playlistId }));
  }

  function onDragStart(e: React.DragEvent, id: string) {
    const sel = selectedIds(id);
    if (!selected.has(id)) setSelected(new Set([id]));
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify({ ids: sel, from: playlistId ?? null }));
    e.dataTransfer.effectAllowed = 'copyMove';
    const ghost = document.createElement('div');
    ghost.textContent = sel.length === 1 ? rows.find((t) => t.id === id)?.title || '1 song' : `${sel.length} songs`;
    ghost.style.cssText =
      'position:fixed;top:-100px;padding:6px 12px;border-radius:999px;background:rgb(' + getComputedStyle(document.documentElement).getPropertyValue("--c-accent") + ');color:#fff;font:600 13px Segoe UI;white-space:nowrap';
    document.body.appendChild(ghost);
    e.dataTransfer.setDragImage(ghost, -8, -8);
    setTimeout(() => ghost.remove());
  }

  function onRowDragOver(e: React.DragEvent, id: string) {
    if (!canReorder || !e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const after = e.clientY > r.top + r.height / 2;
    const i = ids.indexOf(id);
    setDropBefore(after ? (ids[i + 1] ?? null) : id);
  }

  function onDrop(e: React.DragEvent) {
    const raw = e.dataTransfer.getData(DRAG_TYPE);
    const target = dropBefore;
    setDropBefore(undefined);
    if (!raw || !playlistId || target === undefined) return;
    e.preventDefault();
    const { ids: moving, from } = JSON.parse(raw) as { ids: string[]; from: string | null };
    if (from === playlistId) moveInPlaylist(playlistId, moving, target);
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'a' && e.ctrlKey) {
      e.preventDefault();
      setSelected(new Set(ids));
    } else if (e.key === 'Enter' && selected.size) {
      const first = ids.find((x) => selected.has(x));
      if (first) play(first);
    } else if (e.key === 'Delete' && selected.size) {
      // In a playlist, Delete removes from the playlist; Shift+Delete (or Delete in the library) deletes the files.
      const sel = ids.filter((x) => selected.has(x));
      if (playlistId && !e.shiftKey) {
        removeFromPlaylist(playlistId, sel);
        setSelected(new Set());
      } else void deleteSongs(sel).then((ok) => ok && setSelected(new Set()));
    } else if (e.key === 'Escape') setSelected(new Set());
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && ids.length) {
      e.preventDefault();
      const cur = anchor.current ? ids.indexOf(anchor.current) : -1;
      const n = Math.max(0, Math.min(ids.length - 1, cur + (e.key === 'ArrowDown' ? 1 : -1)));
      anchor.current = ids[n];
      setSelected(new Set([ids[n]]));
      boxRef.current?.querySelectorAll('[role=row]')[n]?.scrollIntoView({ block: 'nearest' });
    }
  }

  const Head = ({ k, label, right }: { k: SortKey; label: React.ReactNode; right?: boolean }) => (
    <button
      onClick={() => toggleSort(k)}
      className={`flex items-center gap-1 min-w-0 hover:text-ink ${right ? 'justify-end' : ''} ${sort.key === k ? 'text-ink' : ''}`}
    >
      <span className="truncate">{label}</span>
      {sort.key === k && (sort.asc ? <ArrowUp className="w-3 h-3 shrink-0" /> : <ArrowDown className="w-3 h-3 shrink-0" />)}
    </button>
  );

  if (!tracks.length) return <div className="flex-1 flex items-center justify-center p-10">{emptyText}</div>;

  return (
    <div
      ref={boxRef}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDropBefore(undefined)}
      onDragOver={(e) => canReorder && e.dataTransfer.types.includes(DRAG_TYPE) && e.preventDefault()}
      onDrop={onDrop}
      onMouseDown={(e) => e.target === e.currentTarget && setSelected(new Set())}
      className="outline-none px-5 pb-6"
    >
      {selected.size > 1 ? (
        <div className="sticky top-0 z-10 flex items-center gap-1 px-3 h-9 mb-1 rounded-lg bg-bg-solid border border-accent/40 animate-in">
          <CheckSquare className="w-4 h-4 text-accent mr-1" />
          <span className="font-semibold mr-3">{selected.size} selected</span>
          <SelBtn icon={<Play className="w-3.5 h-3.5" />} label="Play" onClick={() => player.playList(selectedIds())} />
          <SelBtn
            icon={<ListPlus className="w-3.5 h-3.5" />}
            label="Add to playlist"
            onClick={(e) => openMenu(e.currentTarget.getBoundingClientRect(), playlistSubmenu(selectedIds(), playlistId))}
          />
          {playlistId && (
            <SelBtn
              icon={<ListMinus className="w-3.5 h-3.5" />}
              label="Remove from playlist"
              onClick={() => {
                removeFromPlaylist(playlistId, selectedIds());
                setSelected(new Set());
              }}
            />
          )}
          <SelBtn
            icon={<Trash2 className="w-3.5 h-3.5" />}
            label="Delete"
            danger
            onClick={() => void deleteSongs(selectedIds()).then((ok) => ok && setSelected(new Set()))}
          />
          <div className="flex-1" />
          <SelBtn label="Select all" onClick={() => setSelected(new Set(ids))} />
          <button className="icon-btn w-7 h-7" onClick={() => setSelected(new Set())} aria-label="Clear selection" title="Clear selection (Esc)">
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
      <div
        className={`sticky top-0 z-10 grid ${COLS} gap-3 pl-9 pr-3 h-9 items-center text-[12px] uppercase tracking-wider text-ink-faint bg-bg-solid/95 border-b border-line mb-1`}
      >
        <button onClick={() => toggleSort('order')} className="text-center hover:text-ink">
          #
        </button>
        <Head k="title" label="Title" />
        <Head k="album" label="Album" />
        {playlistId ? <span /> : <Head k="added" label="Date added" />}
        <Head k="duration" label={<Clock className="w-3.5 h-3.5" />} right />
        <span />
      </div>
      )}
      {rows.length === 0 ? (
        <div className="py-16 text-center text-ink-faint">No songs match “{query}”</div>
      ) : (
        rows.map((t, i) => (
          <Row
            key={t.id}
            track={t}
            n={i + 1}
            selected={selected.has(t.id)}
            current={t.id === currentId}
            playing={isPlaying}
            showAdded={!playlistId}
            dropLine={dropBefore === t.id}
            onMouseDown={onMouseDown}
            onToggle={toggleOne}
            selecting={selected.size > 0}
            onPlay={play}
            onMenu={onMenu}
            onDragStart={onDragStart}
            onDragOver={canReorder ? onRowDragOver : undefined}
          />
        ))
      )}
      {dropBefore === null && <div className="h-0.5 mx-2 bg-accent rounded-full" />}
    </div>
  );
}

function SelBtn({
  icon,
  label,
  onClick,
  danger,
}: {
  icon?: React.ReactNode;
  label: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[12.5px] font-medium hover:bg-bg-hover ${danger ? 'text-accent' : 'text-ink'}`}
    >
      {icon}
      {label}
    </button>
  );
}
