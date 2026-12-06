import { useSyncExternalStore, type ReactNode } from 'react';

/* Small stores for the app-wide context menu and dialogs (all custom-styled, no native menus). */

export interface MenuItem {
  label?: string;
  icon?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
  checked?: boolean;
  submenu?: MenuItem[];
  separator?: boolean;
  hint?: string;
}

export interface MenuState {
  x: number;
  y: number;
  items: MenuItem[];
  /** Optional element the menu belongs to (for alignment under a button). */
  anchor?: DOMRect;
}

export type DialogState =
  | { kind: 'prompt'; title: string; value: string; confirm: string; resolve: (v: string | null) => void }
  | { kind: 'confirm'; title: string; body: string; confirm: string; danger?: boolean; resolve: (v: boolean) => void };

function makeStore<T>(initial: T) {
  let value = initial;
  const ls = new Set<() => void>();
  return {
    get: () => value,
    set(v: T) {
      value = v;
      for (const l of ls) l();
    },
    use(): T {
      return useSyncExternalStore(
        (l) => {
          ls.add(l);
          return () => ls.delete(l);
        },
        () => value,
      );
    },
  };
}

export const menuStore = makeStore<MenuState | null>(null);
export const dialogStore = makeStore<DialogState | null>(null);

export function openMenu(e: { clientX: number; clientY: number } | DOMRect, items: MenuItem[]) {
  if ('clientX' in e) menuStore.set({ x: e.clientX, y: e.clientY, items });
  else menuStore.set({ x: e.left, y: e.bottom + 4, items, anchor: e });
}

export function closeMenu() {
  menuStore.set(null);
}

export function prompt(title: string, value = '', confirm = 'Save'): Promise<string | null> {
  return new Promise((resolve) => dialogStore.set({ kind: 'prompt', title, value, confirm, resolve }));
}

export function confirmDialog(title: string, body: string, confirm = 'OK', danger = false): Promise<boolean> {
  return new Promise((resolve) => dialogStore.set({ kind: 'confirm', title, body, confirm, danger, resolve }));
}
