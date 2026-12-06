// Phone-only extras: live lyrics for the lock screen / notification / widgets, showing Now Playing over the
// lock screen, and widget buttons pressed while the app was closed.
import { getNudge } from '../lib/align';
import { deepSyncResult, loadDeepSync, onDeepSyncChange } from '../lib/deepsync';
import { activeIndex, buildLines, type Line } from '../lib/lyricLines';
import { player } from '../lib/player';
import { getSettings, subscribeSettings } from '../lib/settings';
import type { LyricsResult } from '../types';
import { Native } from './android';

/* ---------------- live lyrics ---------------- */

let trackId = '';
let result: LyricsResult | null = null;
let lines: Line[] = [];
let sent: string | null = null;
let seq = 0;

function send(text: string) {
  const live = getSettings().liveLyrics;
  const key = `${live}|${text}`;
  if (key === sent) return;
  sent = key;
  void Native.lyricLine({ text, live });
}

function rebuild() {
  const t = player.current;
  lines = t && result ? buildLines(result, t.duration, deepSyncResult(t.id)).lines : [];
  tick();
}

function tick() {
  if (!getSettings().liveLyrics || !lines.length) return send('');
  const now = player.audio.currentTime - getNudge(trackId) + 0.05;
  const i = activeIndex(lines, now);
  if (i < 0) return send('');
  const line = lines[i];
  const end = line.end ?? lines[i + 1]?.t ?? line.t + 5;
  // In a long instrumental break after a line, show a note instead of the old words.
  send(now > end + 4 || !line.text ? '♪' : line.text);
}

async function load() {
  const t = player.current;
  const id = t?.id ?? '';
  if (id === trackId) return;
  trackId = id;
  result = null;
  lines = [];
  send('');
  if (!t || !getSettings().liveLyrics) return;
  const mine = ++seq;
  try {
    const r = await window.music.lyrics(id);
    await loadDeepSync(id);
    if (mine !== seq) return;
    result = r;
    rebuild();
  } catch {
    /* no lyrics: nothing to show */
  }
}

/* ---------------- over the lock screen ---------------- */

let nowPlayingOpen = false;
let lockSent: boolean | null = null;

function updateLock() {
  const on = getSettings().lockScreen && nowPlayingOpen;
  if (on === lockSent) return;
  lockSent = on;
  void Native.showOnLock({ on });
}

/** Now Playing (and its lyrics) is on screen: the only screens allowed over the lock screen. */
export function setNowPlayingOpen(open: boolean) {
  nowPlayingOpen = open;
  updateLock();
}

export async function installPhoneExtras() {
  player.subscribe(() => void load());
  player.audio.addEventListener('timeupdate', tick);
  player.audio.addEventListener('seeked', tick);
  onDeepSyncChange(() => {
    if (result) rebuild();
  });
  let live = getSettings().liveLyrics;
  subscribeSettings(() => {
    updateLock();
    if (getSettings().liveLyrics !== live) {
      live = getSettings().liveLyrics;
      trackId = '';
      void load();
    }
  });
  updateLock();
  void load();

  // A widget button pressed while the app was closed.
  const { action } = await Native.takeAction().catch(() => ({ action: null }));
  if (!action) return;
  if (action === 'next') player.next();
  else if (action === 'previous') player.previous();
  // The app is still settling in (the library check can reload the song), so make sure it really starts.
  for (let i = 0; i < 4; i++) {
    if (i || action === 'play') player.play();
    await new Promise((r) => setTimeout(r, 1200));
    if (!player.audio.paused) return;
  }
}
