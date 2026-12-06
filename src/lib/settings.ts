import { useSyncExternalStore } from 'react';

/* Appearance + visualizer preferences. Stored in localStorage (inside the app's data folder). */

export interface Theme {
  id: string;
  name: string;
  light?: boolean;
  bg: string;
  panel: string;
  raised: string;
  hover: string;
  active: string;
  ink: string;
  soft: string;
  faint: string;
  accent: string;
}

export const THEMES: Theme[] = [
  { id: 'midnight', name: 'Midnight', bg: '#0e0f13', panel: '#14161b', raised: '#1b1e25', hover: '#23272f', active: '#2b3039', ink: '#eef0f4', soft: '#a4a9b6', faint: '#6b7180', accent: '#ff5d7a' },
  { id: 'ocean', name: 'Ocean', bg: '#0a1118', panel: '#0f1821', raised: '#15212c', hover: '#1c2b38', active: '#243545', ink: '#e8f1f8', soft: '#9bb0c2', faint: '#62788b', accent: '#38bdf8' },
  { id: 'forest', name: 'Forest', bg: '#0b120f', panel: '#101915', raised: '#16221c', hover: '#1d2b24', active: '#25362d', ink: '#e9f3ed', soft: '#9fb6a8', faint: '#64796d', accent: '#4ade80' },
  { id: 'violet', name: 'Violet', bg: '#110e18', panel: '#171320', raised: '#1f1a2b', hover: '#282236', active: '#312a42', ink: '#f0ecf8', soft: '#ada4c2', faint: '#736a88', accent: '#a78bfa' },
  { id: 'ember', name: 'Ember', bg: '#130e0b', panel: '#1a1410', raised: '#231b15', hover: '#2d231c', active: '#382b22', ink: '#f7efe9', soft: '#bfab9c', faint: '#857263', accent: '#fb923c' },
  { id: 'light', name: 'Light', light: true, bg: '#f6f6f8', panel: '#ffffff', raised: '#eceef2', hover: '#e3e6eb', active: '#d8dce3', ink: '#15171c', soft: '#4f5563', faint: '#8a909c', accent: '#e8355a' },
];

export const ACCENTS = ['#ff5d7a', '#fb923c', '#facc15', '#4ade80', '#2dd4bf', '#38bdf8', '#818cf8', '#a78bfa', '#f472b6'];

export type LyricAnim = 'sweep' | 'words' | 'glow' | 'bounce' | 'focus';
export const LYRIC_ANIMS: { id: LyricAnim; name: string; desc: string }[] = [
  { id: 'sweep', name: 'Karaoke', desc: 'Color fills the line as it is sung' },
  { id: 'words', name: 'Word by word', desc: 'Each word pops up when it is sung' },
  { id: 'glow', name: 'Glow', desc: 'The whole line lights up in your accent color' },
  { id: 'bounce', name: 'Bounce', desc: 'Each new line springs in' },
  { id: 'focus', name: 'Focus', desc: 'Everything but the current line is blurred' },
];

export interface Settings {
  theme: string;
  /** '' = the theme's own accent. */
  accent: string;
  /** 'image' = your own picture, 'cover' = the playing song's album art. */
  bgMode: 'off' | 'image' | 'cover';
  /** File name inside the app's backgrounds folder, '' = none. */
  background: string;
  bgBlur: number; // px
  bgDim: number; // 0..1
  visualizer: boolean;
  vizStyle: 'bars' | 'mirror';
  lyricAnim: LyricAnim;
  /** Time the words of every song you play with the on-device AI. */
  autoDeepSync: boolean;
  /** Phone: the line being sung shows in the lock-screen player, the notification and the widgets. */
  liveLyrics: boolean;
  /** Phone: the Now Playing / lyrics screen can show over the lock screen. */
  lockScreen: boolean;
}

const DEFAULTS: Settings = {
  theme: 'midnight',
  accent: '',
  bgMode: 'off',
  background: '',
  bgBlur: 12,
  bgDim: 0.55,
  visualizer: true,
  vizStyle: 'bars',
  lyricAnim: 'sweep',
  autoDeepSync: true,
  liveLyrics: false,
  lockScreen: false,
};

let settings: Settings = migrate({ ...DEFAULTS, ...safeParse(localStorage.getItem('settings')) });

function migrate(s: Settings & { bgMode?: Settings['bgMode'] }): Settings {
  if (!['bars', 'mirror'].includes(s.vizStyle)) s.vizStyle = 'bars';
  if (!LYRIC_ANIMS.some((a) => a.id === s.lyricAnim)) s.lyricAnim = 'sweep';
  if (!['off', 'image', 'cover'].includes(s.bgMode)) s.bgMode = s.background ? 'image' : 'off';
  return s;
}

/** Whether a picture sits behind the app right now (custom image, or cover mode). */
export function hasBackdrop(s: Settings = settings) {
  return s.bgMode === 'cover' || (s.bgMode === 'image' && !!s.background);
}
const listeners = new Set<() => void>();

function safeParse(s: string | null) {
  try {
    return s ? JSON.parse(s) : {};
  } catch {
    return {};
  }
}

export function subscribeSettings(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function getSettings() {
  return settings;
}

export function updateSettings(patch: Partial<Settings>) {
  settings = { ...settings, ...patch };
  localStorage.setItem('settings', JSON.stringify(settings));
  applyTheme();
  for (const l of listeners) l();
}

export function useSettings(): Settings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => settings,
  );
}

export function currentTheme(): Theme {
  return THEMES.find((t) => t.id === settings.theme) || THEMES[0];
}

export function accentColor(): string {
  return settings.accent || currentTheme().accent;
}

function rgb(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}

function mix(hex: string, toward: string, amount: number) {
  const a = parseInt(hex.slice(1), 16);
  const b = parseInt(toward.slice(1), 16);
  const c = (s: number) => Math.round(((a >> s) & 255) * (1 - amount) + ((b >> s) & 255) * amount);
  return `#${((c(16) << 16) | (c(8) << 8) | c(0)).toString(16).padStart(6, '0')}`;
}

export function applyTheme() {
  const t = currentTheme();
  const accent = accentColor();
  const r = document.documentElement.style;
  r.setProperty('--c-bg', rgb(t.bg));
  r.setProperty('--c-panel', rgb(t.panel));
  r.setProperty('--c-raised', rgb(t.raised));
  r.setProperty('--c-hover', rgb(t.hover));
  r.setProperty('--c-active', rgb(t.active));
  r.setProperty('--c-ink', rgb(t.ink));
  r.setProperty('--c-soft', rgb(t.soft));
  r.setProperty('--c-faint', rgb(t.faint));
  r.setProperty('--c-accent', rgb(accent));
  r.setProperty('--c-accent-hover', rgb(mix(accent, t.light ? '#000000' : '#ffffff', 0.15)));
  r.setProperty('--c-line', t.light ? '0 0 0' : '255 255 255');
  // With a background image the main surfaces turn see-through so the picture shows.
  r.setProperty('--glass', hasBackdrop() ? (t.light ? '0.72' : '0.62') : '1');
  r.colorScheme = t.light ? 'light' : 'dark';
  document.documentElement.classList.toggle('light', !!t.light);
  void window.music?.setTitleBar?.(t.bg, t.soft);
}
