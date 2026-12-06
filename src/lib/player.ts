import { useSyncExternalStore } from 'react';
import type { LoopMode, SavedPlayerState, Track } from '../types';
import { toast } from './toast';
import { shuffleArray } from './utils';
import { IS_ANDROID, MP } from './platform';

/**
 * Playback runs on an <audio> element in the page. Chromium plays to the Windows default output and
 * follows it when it changes (Bluetooth headphones connecting / disconnecting), which the old Rust
 * engine never did: it locked onto whatever device was default when the app started.
 */

export interface OutputDevice {
  id: string;
  label: string;
}

export interface PlayerState {
  /** Play order (shuffled when shuffle is on). */
  queue: string[];
  /** The list playback started from, in its original order. */
  source: string[];
  index: number;
  isPlaying: boolean;
  isLoading: boolean;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  loop: LoopMode;
  /** '' = follow the Windows default output. */
  sinkId: string;
  devices: OutputDevice[];
}

type Listener = () => void;

/** Cover URL at the size it's displayed (CSS px; doubled for sharp high-DPI screens). */
export const artUrl = (t: Pick<Track, 'id' | 'hasArt' | 'artV'> | null | undefined, px = 48) =>
  t && t.hasArt ? `${MP}art/${t.id}?s=${Math.round(px * Math.min(2, window.devicePixelRatio || 1))}${t.artV ? `&v=${t.artV}` : ''}` : null;

class Player {
  readonly audio = new Audio();
  private tracks = new Map<string, Track>();

  /** Whether a song is (still) in the library. */
  has(id: string) {
    return this.tracks.has(id);
  }
  private listeners = new Set<Listener>();
  private pendingSeek = 0;
  private errorStreak = 0;
  private retried = false;
  private knownOutputs: Set<string> | null = null;
  private defaultGroup = '';
  private saveTimer = 0;
  private lastSavedPos = 0;
  state: PlayerState = {
    queue: [],
    source: [],
    index: -1,
    isPlaying: false,
    isLoading: false,
    position: 0,
    duration: 0,
    volume: 0.8,
    muted: false,
    shuffle: false,
    loop: 'off',
    sinkId: '',
    devices: [],
  };
  /** Device the user picked; we switch back to it automatically when it reconnects. */
  private preferredSink = '';

  constructor() {
    const a = this.audio;
    a.preload = 'auto';
    // Lets the visualizer read the audio (the mp:// protocol sends CORS headers).
    a.crossOrigin = 'anonymous';
    a.addEventListener('play', () => this.set({ isPlaying: true }));
    a.addEventListener('playing', () => {
      this.errorStreak = 0;
      this.retried = false;
      this.set({ isPlaying: true, isLoading: false });
    });
    a.addEventListener('pause', () => {
      this.set({ isPlaying: false });
      this.saveSoon(0);
    });
    a.addEventListener('waiting', () => this.set({ isLoading: true }));
    a.addEventListener('loadedmetadata', () => {
      if (this.pendingSeek > 0 && this.pendingSeek < a.duration - 1) a.currentTime = this.pendingSeek;
      this.pendingSeek = 0;
      const t = this.current;
      if (t && Number.isFinite(a.duration) && a.duration > 0) {
        // Tag-based durations of some MP3s are estimates; the decoder's value is exact.
        if (Math.abs(t.duration - a.duration) > 1) {
          t.duration = a.duration;
          void window.music.setDuration(t.id, a.duration);
        }
        this.set({ duration: a.duration });
      }
      this.updatePositionState();
    });
    a.addEventListener('timeupdate', () => {
      this.set({ position: a.currentTime });
      if (Math.abs(a.currentTime - this.lastSavedPos) > 5) this.saveSoon();
    });
    a.addEventListener('ended', () => this.onEnded());
    a.addEventListener('error', () => this.onError());

    this.setupMediaSession();
    // Android routes sound to Bluetooth itself; disconnects are handled by the playback service.
    if (navigator.mediaDevices && !IS_ANDROID) {
      navigator.mediaDevices.addEventListener('devicechange', () => void this.refreshDevices(true));
      void this.refreshDevices(false);
    }
    window.addEventListener('beforeunload', () => this.saveNow());
  }

  /* ---------- store plumbing ---------- */

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private set(patch: Partial<PlayerState>, persist = false) {
    let changed = false;
    for (const k in patch) {
      if ((patch as any)[k] !== (this.state as any)[k]) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
    if (persist) this.saveSoon();
  }

  get current(): Track | null {
    const id = this.state.queue[this.state.index];
    return (id && this.tracks.get(id)) || null;
  }

  /* ---------- library ---------- */

  setTracks(list: Track[]) {
    this.tracks = new Map(list.map((t) => [t.id, t]));
    const { queue, source, index } = this.state;
    const curId = queue[index];
    const q = queue.filter((id) => this.tracks.has(id));
    const s = source.filter((id) => this.tracks.has(id));
    if (q.length === queue.length && s.length === source.length) {
      this.set({}); // track objects may have changed (durations, titles)
      for (const l of this.listeners) l();
      return;
    }
    if (curId && this.tracks.has(curId)) {
      this.set({ queue: q, source: s, index: q.indexOf(curId) }, true);
    } else {
      // The playing file was deleted or its folder removed.
      if (curId) this.unload();
      this.set({ queue: q, source: s, index: q.length ? Math.min(index, q.length - 1) : -1, position: 0 }, true);
    }
  }

  getTrack(id: string) {
    return this.tracks.get(id);
  }

  restore(saved: SavedPlayerState | null) {
    if (!saved) return;
    const queue = (saved.queue || []).filter((id) => this.tracks.has(id));
    const source = (saved.source || []).filter((id) => this.tracks.has(id));
    const curId = saved.queue?.[saved.index];
    const index = curId ? queue.indexOf(curId) : -1;
    this.preferredSink = saved.sinkId || '';
    this.set({
      queue,
      source: source.length ? source : queue,
      index,
      volume: typeof saved.volume === 'number' ? saved.volume : 0.8,
      muted: !!saved.muted,
      shuffle: !!saved.shuffle,
      loop: saved.loop || 'off',
    });
    this.applyVolume();
    if (index >= 0) {
      // Load the last song paused where you left off, so Play (or a headset button) resumes it.
      this.load(queue[index], false, saved.position || 0);
      this.set({ position: saved.position || 0 });
    }
    if (!IS_ANDROID) void this.refreshDevices(false);
  }

  /* ---------- playback ---------- */

  private load(id: string, autoplay: boolean, at = 0) {
    const t = this.tracks.get(id);
    if (!t) return;
    this.pendingSeek = at;
    this.retried = false;
    this.audio.src = `${MP}track/${id}`;
    this.set({ position: at, duration: t.duration || 0, isLoading: autoplay });
    this.updateMetadata();
    if (autoplay) this.audio.play().catch((e) => this.onPlayRejected(e));
  }

  private unload() {
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
    this.set({ isPlaying: false, isLoading: false, position: 0, duration: 0 });
    this.updateMetadata();
  }

  private onPlayRejected(e: unknown) {
    // AbortError just means another track was loaded before this one started.
    if (e instanceof DOMException && e.name === 'AbortError') return;
    console.warn('play() rejected', e);
    this.set({ isLoading: false });
  }

  /** Start playing `ids` (a library view or playlist), beginning at `startId`. */
  playList(ids: string[], startId?: string) {
    const list = ids.filter((id) => this.tracks.has(id));
    if (!list.length) return;
    const shuffle = this.state.shuffle;
    const first = startId && list.includes(startId) ? startId : shuffle ? list[Math.floor(Math.random() * list.length)] : list[0];
    const queue = shuffle ? [first, ...shuffleArray(list.filter((id) => id !== first))] : list;
    this.set({ source: list, queue, index: queue.indexOf(first) }, true);
    this.load(first, true);
  }

  /** Play a list with shuffle switched on. */
  shufflePlay(ids: string[]) {
    this.set({ shuffle: true });
    this.playList(ids);
  }

  jumpTo(index: number) {
    const id = this.state.queue[index];
    if (!id) return;
    this.set({ index }, true);
    this.load(id, true);
  }

  play() {
    if (this.state.index < 0 || !this.audio.src) {
      // Nothing loaded (e.g. a headset Play press right after connecting): start the library.
      const all = [...this.tracks.values()].sort((a, b) => a.title.localeCompare(b.title)).map((t) => t.id);
      if (this.state.index >= 0 && this.state.queue[this.state.index]) this.load(this.state.queue[this.state.index], true, this.state.position);
      else this.playList(all);
      return;
    }
    if (this.audio.ended) this.audio.currentTime = 0;
    this.audio.play().catch((e) => this.onPlayRejected(e));
  }

  pause() {
    this.audio.pause();
  }

  toggle() {
    if (this.state.isPlaying) this.pause();
    else this.play();
  }

  next() {
    const { queue, index, loop, shuffle } = this.state;
    if (!queue.length) return;
    if (index < queue.length - 1) return this.jumpTo(index + 1);
    if (loop === 'all') {
      // Wrap around. With shuffle on, every round gets a fresh order (and doesn't repeat the last song first).
      if (shuffle && queue.length > 2) {
        const last = queue[index];
        this.set({ queue: [...shuffleArray(queue.filter((id) => id !== last)), last] }, true);
      }
      return this.jumpTo(0);
    }
    // End of the queue: stop, keeping the last song loaded at its start.
    this.audio.pause();
    this.audio.currentTime = 0;
    this.set({ position: 0 });
  }

  previous() {
    const { index, queue, loop } = this.state;
    if (this.audio.currentTime > 3 || index <= 0) {
      if (index <= 0 && loop === 'all' && queue.length > 1 && this.audio.currentTime <= 3) return this.jumpTo(queue.length - 1);
      this.seek(0);
      if (!this.state.isPlaying) this.play();
      return;
    }
    this.jumpTo(index - 1);
  }

  private onEnded() {
    if (this.state.loop === 'one') {
      this.audio.currentTime = 0;
      this.audio.play().catch((e) => this.onPlayRejected(e));
      return;
    }
    this.next();
  }

  private onError() {
    if (!this.audio.getAttribute('src')) return;
    const t = this.current;
    const at = this.audio.currentTime || this.state.position;
    const wasPlaying = this.state.isPlaying || this.state.isLoading;
    // Output device hiccups (e.g. Bluetooth switching) can kill the stream: reload once in place.
    if (!this.retried && t) {
      this.retried = true;
      this.pendingSeek = at;
      this.audio.src = `${MP}track/${t.id}`;
      if (wasPlaying) this.audio.play().catch((e) => this.onPlayRejected(e));
      return;
    }
    this.set({ isLoading: false, isPlaying: false });
    toast(`Can't play "${t?.title ?? 'this file'}" — skipping`, 'error');
    this.errorStreak++;
    if (this.errorStreak < Math.min(5, this.state.queue.length) && this.state.index < this.state.queue.length - 1) {
      this.jumpTo(this.state.index + 1);
    }
  }

  seek(seconds: number) {
    if (!this.audio.getAttribute('src')) return;
    const d = this.audio.duration || this.state.duration;
    const s = Math.max(0, Math.min(seconds, d ? d - 0.25 : seconds));
    this.audio.currentTime = s;
    this.set({ position: s });
    this.updatePositionState();
    this.saveSoon();
  }

  setVolume(v: number) {
    this.set({ volume: Math.max(0, Math.min(1, v)), muted: false }, true);
    this.applyVolume();
  }

  toggleMute() {
    if (this.state.muted || this.state.volume === 0) this.set({ muted: false, volume: this.state.volume || 0.5 }, true);
    else this.set({ muted: true }, true);
    this.applyVolume();
  }

  private applyVolume() {
    // Perceptual curve: the slider feels even instead of all the change happening at the bottom.
    const v = this.state.muted ? 0 : this.state.volume;
    // On phones the volume buttons set the loudness; the app always plays at full level.
    this.audio.volume = IS_ANDROID ? (this.state.muted ? 0 : 1) : v * v;
  }

  toggleShuffle() {
    const { shuffle, queue, source, index } = this.state;
    const cur = queue[index];
    if (!shuffle) {
      const rest = shuffleArray(source.filter((id) => id !== cur));
      const q = cur ? [cur, ...rest] : rest;
      this.set({ shuffle: true, queue: q, index: cur ? 0 : -1 }, true);
    } else {
      // Back to the original order, continuing from the current song.
      this.set({ shuffle: false, queue: source, index: cur ? source.indexOf(cur) : -1 }, true);
    }
  }

  cycleLoop() {
    const order: LoopMode[] = ['off', 'all', 'one'];
    this.set({ loop: order[(order.indexOf(this.state.loop) + 1) % 3] }, true);
  }

  /** Let go of songs that are about to be deleted (skips ahead if one is playing). */
  releaseTracks(ids: string[]) {
    const drop = new Set(ids);
    const { queue, index, isPlaying } = this.state;
    const cur = queue[index];
    if (!cur || !drop.has(cur)) return;
    const next = queue.findIndex((id, i) => i > index && !drop.has(id));
    if (isPlaying && next >= 0) this.jumpTo(next);
    else this.unload();
  }

  playNext(ids: string[]) {
    this.insert(ids, true);
  }

  addToQueue(ids: string[]) {
    this.insert(ids, false);
  }

  private insert(ids: string[], next: boolean) {
    const add = ids.filter((id) => this.tracks.has(id));
    if (!add.length) return;
    const { queue, source, index } = this.state;
    if (index < 0) {
      this.set({ queue: add, source: add, index: 0 }, true);
      this.load(add[0], true);
      return;
    }
    const at = next ? index + 1 : queue.length;
    const q = [...queue.slice(0, at), ...add, ...queue.slice(at)];
    const curInSource = source.indexOf(queue[index]);
    const sAt = next && curInSource >= 0 ? curInSource + 1 : source.length;
    const s = [...source.slice(0, sAt), ...add, ...source.slice(sAt)];
    this.set({ queue: q, source: s }, true);
    toast(next ? `Playing next` : `Added to queue`);
  }

  removeFromQueue(pos: number) {
    const { queue, source, index } = this.state;
    if (pos === index || pos < 0 || pos >= queue.length) return;
    const id = queue[pos];
    const q = queue.filter((_, i) => i !== pos);
    const si = source.indexOf(id);
    const s = si >= 0 ? source.filter((_, i) => i !== si) : source;
    this.set({ queue: q, source: s, index: pos < index ? index - 1 : index }, true);
  }

  clearUpcoming() {
    const { queue, index } = this.state;
    const q = queue.slice(0, index + 1);
    this.set({ queue: q, source: q }, true);
  }

  /* ---------- output devices / Bluetooth ---------- */

  async setOutput(id: string) {
    this.preferredSink = id;
    await this.applySink(id);
    this.saveSoon();
  }

  private async applySink(id: string) {
    try {
      await (this.audio as any).setSinkId(id);
      this.set({ sinkId: id });
    } catch (e) {
      console.warn('setSinkId failed', e);
      if (id) {
        await (this.audio as any).setSinkId('').catch(() => {});
        this.set({ sinkId: '' });
      }
    }
  }

  async refreshDevices(fromChange: boolean) {
    let all: MediaDeviceInfo[];
    try {
      all = await navigator.mediaDevices.enumerateDevices();
    } catch {
      return;
    }
    const outs = all.filter((d) => d.kind === 'audiooutput');
    const real = outs.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications');
    const ids = new Set(real.map((d) => d.deviceId));
    const def = outs.find((d) => d.deviceId === 'default');
    const devices = real.map((d, i) => ({ id: d.deviceId, label: d.label || `Speaker ${i + 1}` }));
    this.set({ devices });

    const prevKnown = this.knownOutputs;
    const prevDefault = this.defaultGroup;
    this.knownOutputs = ids;
    this.defaultGroup = def?.groupId || '';

    if (!fromChange) {
      if (this.preferredSink && ids.has(this.preferredSink) && this.state.sinkId !== this.preferredSink) {
        await this.applySink(this.preferredSink);
      }
      return;
    }

    const removed = prevKnown ? [...prevKnown].filter((id) => !ids.has(id)) : [];
    const sink = this.state.sinkId;

    if (sink && !ids.has(sink)) {
      // The device you picked (e.g. Bluetooth headphones) went away: pause instead of blasting the speakers.
      const name = this.labelFor(sink);
      if (this.state.isPlaying) this.pause();
      await this.applySink('');
      toast(`${name || 'Audio device'} disconnected — paused`);
      return;
    }
    if (!sink && removed.length && prevDefault && this.defaultGroup !== prevDefault) {
      // The default output changed because a device was removed: same rule.
      if (this.state.isPlaying) {
        this.pause();
        toast('Headphones disconnected — paused');
      }
    }
    if (this.preferredSink && sink !== this.preferredSink && ids.has(this.preferredSink)) {
      await this.applySink(this.preferredSink);
      toast(`Playing on ${this.labelFor(this.preferredSink) || 'your device'}`);
    } else if (!sink && this.defaultGroup !== prevDefault) {
      // Re-attach the stream to the new default device (Bluetooth just connected / switched).
      await this.reattachDefault();
    }
  }

  private async reattachDefault() {
    const a = this.audio as any;
    try {
      await a.setSinkId('default');
      await a.setSinkId('');
    } catch {}
  }

  private labelFor(id: string) {
    return this.state.devices.find((d) => d.id === id)?.label;
  }

  /* ---------- Windows media controls / headset buttons ---------- */

  private setupMediaSession() {
    const ms = navigator.mediaSession;
    if (!ms) return;
    const h = (action: MediaSessionAction, fn: MediaSessionActionHandler) => {
      try {
        ms.setActionHandler(action, fn);
      } catch {}
    };
    h('play', () => this.play());
    h('pause', () => this.pause());
    h('stop', () => this.pause());
    h('nexttrack', () => this.next());
    h('previoustrack', () => this.previous());
    h('seekto', (d) => d.seekTime != null && this.seek(d.seekTime));
    h('seekbackward', (d) => this.seek(this.audio.currentTime - (d.seekOffset || 10)));
    h('seekforward', (d) => this.seek(this.audio.currentTime + (d.seekOffset || 10)));
    this.audio.addEventListener('play', () => (ms.playbackState = 'playing'));
    this.audio.addEventListener('pause', () => (ms.playbackState = 'paused'));
  }

  private updateMetadata() {
    const ms = navigator.mediaSession;
    if (!ms) return;
    const t = this.current;
    if (!t) {
      ms.metadata = null;
      return;
    }
    const art = artUrl(t, 256);
    ms.metadata = new MediaMetadata({
      title: t.title,
      artist: t.artist === 'Unknown Artist' ? '' : t.artist,
      album: t.album === 'Unknown Album' ? '' : t.album,
      artwork: art ? [{ src: art, sizes: '512x512' }] : [],
    });
  }

  private updatePositionState() {
    const ms = navigator.mediaSession;
    const d = this.audio.duration;
    if (!ms || !ms.setPositionState || !Number.isFinite(d) || d <= 0) return;
    try {
      ms.setPositionState({ duration: d, position: Math.min(this.audio.currentTime, d), playbackRate: 1 });
    } catch {}
  }

  /* ---------- persistence ---------- */

  private saveSoon(ms = 800) {
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.saveNow(), ms);
  }

  private saveNow() {
    clearTimeout(this.saveTimer);
    const s = this.state;
    this.lastSavedPos = this.audio.currentTime;
    const saved: SavedPlayerState = {
      queue: s.queue,
      source: s.source,
      index: s.index,
      position: this.audio.getAttribute('src') ? this.audio.currentTime : 0,
      volume: s.volume,
      muted: s.muted,
      shuffle: s.shuffle,
      loop: s.loop,
      sinkId: this.preferredSink,
    };
    void window.music.saveState(saved);
  }
}

export const player = new Player();

export function usePlayer<T>(select: (s: PlayerState) => T): T {
  return useSyncExternalStore(player.subscribe, () => select(player.state));
}

/** Re-renders whenever the player changes (including track objects being updated). */
export function useCurrentTrack(): Track | null {
  usePlayer((s) => s.queue[s.index]);
  return player.current;
}
