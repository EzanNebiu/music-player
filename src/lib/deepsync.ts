import { useSyncExternalStore } from 'react';
import type { DeepSyncResult } from '../types';
import { guessLanguage } from './deepAlign';
import { toast } from './toast';
import { getData } from './store';
import { MP } from './platform';

/* Runs Deep sync jobs (one at a time) and keeps their progress, even while the Lyrics view is closed. */

export interface DeepJob {
  stage: 'prepare' | 'download' | 'listen';
  percent: number;
}

let jobs = new Map<string, DeepJob>();
const results = new Map<string, DeepSyncResult | null>();
const listeners = new Set<() => void>();
let version = 0;
let listening = false;
let queue: Promise<unknown> = Promise.resolve();

function emit() {
  version++;
  for (const l of listeners) l();
}

function ensureListener() {
  if (listening) return;
  listening = true;
  window.music.onDeepSync((p) => {
    if (!jobs.has(p.id)) return;
    jobs = new Map(jobs).set(p.id, { stage: p.stage, percent: p.percent });
    emit();
  });
}

export function useDeepSync(id: string | undefined) {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => version,
  );
  return { job: id ? jobs.get(id) : undefined, result: id ? results.get(id) : undefined };
}

const OFF_KEY = 'deepSyncOff';
const off = new Set<string>(JSON.parse(localStorage.getItem(OFF_KEY) || '[]'));
function saveOff() {
  localStorage.setItem(OFF_KEY, JSON.stringify([...off]));
}
/** Songs you turned Deep sync off for (automatic Deep sync skips them). */
export function isDeepOff(id: string) {
  return off.has(id);
}

export function deepJobCount() {
  return jobs.size;
}

export function deepSyncResult(id: string) {
  return results.get(id);
}

export function onDeepSyncChange(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

/** Load a saved Deep sync result for a song (once). */
export async function loadDeepSync(id: string) {
  if (results.has(id)) return;
  const r = await window.music.deepSyncGet(id);
  results.set(id, r);
  emit();
}

/** 16 kHz mono, what Whisper listens to. Decoded here so no extra tools are needed. */
async function decode16k(id: string) {
  const buf = await (await fetch(`${MP}track/${id}`)).arrayBuffer();
  const ctx = new OfflineAudioContext(1, 16000, 16000);
  const audio = await ctx.decodeAudioData(buf);
  const out = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const ch = audio.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += ch[i] / audio.numberOfChannels;
  }
  return out;
}

export function startDeepSync(id: string, lyricsText: string, auto = false) {
  if (jobs.has(id)) return;
  if (!auto && off.delete(id)) saveOff();
  ensureListener();
  jobs = new Map(jobs).set(id, { stage: 'prepare', percent: 0 });
  emit();
  // One song at a time keeps CPU and memory use low.
  queue = queue.then(async () => {
    const title = getData().byId.get(id)?.title ?? 'this song';
    try {
      const pcm = await decode16k(id);
      const r = await window.music.deepSyncRun(id, pcm, guessLanguage(lyricsText));
      if (r.ok) {
        results.set(id, r.result);
        if (!auto) toast(`Deep sync finished for "${title}"`);
      } else if (r.error === 'cancelled') {
        // Stopped by you: automatic Deep sync leaves this song alone.
        off.add(id);
        saveOff();
      } else if (!auto) toast(`Deep sync failed: ${r.error}`, 'error', 6000);
    } catch (e) {
      if (!auto) toast(`Deep sync failed: ${String(e)}`, 'error', 6000);
    } finally {
      const next = new Map(jobs);
      next.delete(id);
      jobs = next;
      emit();
    }
  });
}

export function cancelDeepSync(id: string) {
  void window.music.deepSyncCancel(id);
}

export async function clearDeepSync(id: string) {
  off.add(id);
  saveOff();
  await window.music.deepSyncClear(id);
  results.set(id, null);
  emit();
}
