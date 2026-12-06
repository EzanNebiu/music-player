import { deepSyncResult, deepJobCount, isDeepOff, loadDeepSync, startDeepSync } from './deepsync';
import { parseLrc } from './lyricLines';
import { player } from './player';
import { getSettings, subscribeSettings } from './settings';

/*
 * Deep sync on its own: the song that's playing (then the next one in the queue) gets timed by the
 * on-device AI, so every song you listen to ends up word-synced without pressing anything.
 * Songs you turned Deep sync off for are left alone.
 */

let lastKey = '';
let timer = 0;

async function consider(id: string) {
  if (!getSettings().autoDeepSync || isDeepOff(id)) return;
  await loadDeepSync(id);
  if (deepSyncResult(id)) return;
  // Don't pile up work when songs are skipped quickly.
  if (deepJobCount() >= 2) return;
  const r = await window.music.lyrics(id).catch(() => null);
  if (!r?.found) return;
  if (!r.synced) {
    // Plain lyrics: Deep sync times them from scratch.
    if (r.plain && !r.instrumental) startDeepSync(id, r.plain, true);
    return;
  }
  const lines = parseLrc(r.synced);
  // Lyrics that already have word timing don't need the AI.
  if (!lines.length || lines.some((l) => l.words?.length)) return;
  startDeepSync(
    id,
    lines.map((l) => l.text).join('\n'),
    true,
  );
}

function check() {
  const s = player.state;
  const ids = [s.queue[s.index], s.queue[s.index + 1]].filter(Boolean) as string[];
  const key = ids.join('|');
  if (key === lastKey) return;
  lastKey = key;
  clearTimeout(timer);
  // Wait a moment so skipping through songs doesn't start work for each one.
  timer = window.setTimeout(async () => {
    for (const id of ids) await consider(id);
  }, 4000);
}

export function installAutoDeepSync() {
  player.subscribe(check);
  subscribeSettings(() => {
    if (getSettings().autoDeepSync) {
      lastKey = '';
      check();
    }
  });
  check();
}
