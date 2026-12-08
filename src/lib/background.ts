import { useEffect, useState } from 'react';
import { confirmDialog } from './ui';

/*
 * Phone: downloading in the background. Android asks separately for notifications (download progress,
 * "new songs" notes) and for running without its battery limits (so downloads and the playlist check
 * aren't cut off when you leave the app).
 */

export async function askForBackground() {
  await window.music.requestNotifications?.();
  await window.music.requestBackground?.();
}

/** Once: explain, then let Android ask. */
export async function offerBackgroundOnce() {
  if (!window.music.backgroundStatus || localStorage.getItem('bgAsked')) return;
  const st = await window.music.backgroundStatus().catch(() => null);
  if (!st || (st.notifications && st.background)) return;
  localStorage.setItem('bgAsked', '1');
  const ok = await confirmDialog(
    'Download in the background?',
    "Music Player can keep downloading songs when you leave the app, check your synced playlists every few hours, and tell you when new songs arrive. Android will ask you to allow notifications and to let the app run in the background.",
    'Allow',
  );
  if (ok) await askForBackground();
}

/** Current permissions, refreshed when you come back from Android's prompts. */
export function useBackgroundStatus() {
  const [st, setSt] = useState<{ notifications: boolean; background: boolean } | null>(null);
  useEffect(() => {
    if (!window.music.backgroundStatus) return;
    const load = () => void window.music.backgroundStatus!().then(setSt).catch(() => {});
    load();
    const onVis = () => document.visibilityState === 'visible' && setTimeout(load, 300);
    document.addEventListener('visibilitychange', onVis);
    const id = window.setInterval(load, 4000);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      clearInterval(id);
    };
  }, []);
  return st;
}
