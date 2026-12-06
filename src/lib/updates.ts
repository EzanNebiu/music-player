import { useSyncExternalStore } from 'react';
import { IS_ANDROID } from './platform';
import { confirmDialog } from './ui';
import { toast } from './toast';

/*
 * Updates: new versions are published as GitHub releases (the Windows installer and the Android APK are
 * attached to each release). The app compares its own version with the newest release, then downloads and
 * installs the right file for this device.
 */

export const RELEASES_REPO = 'EzanNebiu/music-player-releases';
const API = `https://api.github.com/repos/${RELEASES_REPO}/releases/latest`;
const AUTO_EVERY = 12 * 60 * 60 * 1000;

export interface UpdateState {
  status: 'idle' | 'checking' | 'none' | 'available' | 'downloading' | 'installing' | 'error';
  current: string;
  version?: string;
  notes?: string;
  percent?: number;
  error?: string;
  checkedAt?: number;
}

let state: UpdateState = { status: 'idle', current: '' };
let asset: { url: string; size: number; name: string } | null = null;
const listeners = new Set<() => void>();

function set(patch: Partial<UpdateState>) {
  state = { ...state, ...patch };
  for (const l of listeners) l();
}

export function useUpdates() {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** 1.10.0 > 1.9.2 */
export function newer(a: string, b: string) {
  const pa = a.replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/i, '').split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

async function currentVersion() {
  if (!state.current) set({ current: await window.music.appVersion() });
  return state.current;
}

export async function checkForUpdates(quiet = false) {
  if (state.status === 'checking' || state.status === 'downloading' || state.status === 'installing') return state;
  const current = await currentVersion();
  set({ status: 'checking', error: undefined });
  try {
    const r = await fetch(API, { headers: { Accept: 'application/vnd.github+json' }, cache: 'no-store' });
    if (r.status === 404) throw new Error('No releases published yet');
    if (!r.ok) throw new Error(`The update server answered ${r.status}`);
    const rel = (await r.json()) as { tag_name: string; body?: string; assets: { name: string; size: number; browser_download_url: string }[] };
    const version = rel.tag_name.replace(/^v/i, '');
    localStorage.setItem('updateCheckedAt', String(Date.now()));
    const file = rel.assets.find((a) => (IS_ANDROID ? /\.apk$/i.test(a.name) : /setup.*\.exe$/i.test(a.name)));
    if (!newer(version, current) || !file) {
      asset = null;
      set({ status: 'none', version, checkedAt: Date.now() });
      return state;
    }
    asset = { url: file.browser_download_url, size: file.size, name: file.name };
    set({ status: 'available', version, notes: (rel.body || '').trim(), checkedAt: Date.now() });
  } catch (e) {
    set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    if (!quiet) toast(`Couldn't check for updates: ${state.error}`, 'error', 5000);
  }
  return state;
}

export async function installUpdate() {
  if (!asset || !state.version) return;
  set({ status: 'downloading', percent: 0, error: undefined });
  const off = window.music.onUpdateProgress((p) => set({ percent: p.percent }));
  try {
    const r = await window.music.installUpdate({ url: asset.url, size: asset.size, version: state.version });
    if (!r.ok) throw new Error(r.error || 'Update failed');
    // Windows: the app closes and the installer reopens it. Android: the system install screen is showing.
    set({ status: IS_ANDROID ? 'available' : 'installing' });
  } catch (e) {
    set({ status: 'error', error: e instanceof Error ? e.message : String(e) });
    toast(`Update failed: ${state.error}`, 'error', 6000);
  } finally {
    off();
  }
}

/** Quietly look for a new version on start (at most twice a day) and offer it once. */
export async function autoCheckForUpdates() {
  if (localStorage.getItem('autoUpdates') === 'off') return;
  const last = Number(localStorage.getItem('updateCheckedAt') || 0);
  if (Date.now() - last < AUTO_EVERY) return;
  const s = await checkForUpdates(true);
  if (s.status !== 'available' || !s.version) return;
  if (localStorage.getItem('updateOffered') === s.version) return;
  localStorage.setItem('updateOffered', s.version);
  const ok = await confirmDialog(
    `Version ${s.version} is available`,
    `You have ${s.current}. ${IS_ANDROID ? 'The new version downloads now and Android asks you to confirm the install.' : 'It downloads now, then the app restarts on the new version.'} Your songs, playlists and settings stay.`,
    'Update now',
  );
  if (ok) void installUpdate();
}
