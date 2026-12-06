import { useEffect, useRef } from 'react';
import { App as CapApp } from '@capacitor/app';
import { closeMenu, dialogStore, menuStore } from '../lib/ui';

/*
 * Android's back button / gesture: closes whatever is on top (menu, dialog, Now Playing, lyrics, an open
 * playlist...). With nothing left to close the app goes to the background and the music keeps playing.
 */
const stack: { id: number; fn: () => void }[] = [];
let next = 1;

/** While `active`, pressing back calls `onBack` (the most recently opened screen wins). */
export function useBack(active: boolean, onBack: () => void) {
  const fn = useRef(onBack);
  fn.current = onBack;
  useEffect(() => {
    if (!active) return;
    const id = next++;
    stack.push({ id, fn: () => fn.current() });
    return () => {
      const i = stack.findIndex((x) => x.id === id);
      if (i >= 0) stack.splice(i, 1);
    };
  }, [active]);
}

let installed = false;
export function installBackButton() {
  if (installed) return;
  installed = true;
  void CapApp.addListener('backButton', () => {
    if (menuStore.get()) return closeMenu();
    const d = dialogStore.get();
    if (d) {
      dialogStore.set(null);
      if (d.kind === 'prompt') d.resolve(null);
      else d.resolve(false);
      return;
    }
    const top = stack[stack.length - 1];
    if (top) return top.fn();
    void CapApp.minimizeApp();
  });
}
