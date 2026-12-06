import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { IS_ANDROID } from '../lib/platform';
import { closeMenu, dialogStore, menuStore, type MenuItem } from '../lib/ui';
import { dismissToast, useToasts } from '../lib/toast';

/* ---------------- context menu ---------------- */

function MenuList({ items, x, y, onDone, level = 0 }: { items: MenuItem[]; x: number; y: number; onDone: () => void; level?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y, ready: false });
  const [sub, setSub] = useState<{ i: number; x: number; y: number; left: number } | null>(null);
  const [active, setActive] = useState(-1);

  // Keep the menu fully on screen (flip left/up near the edges).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let left = x;
    let top = y;
    if (left + r.width > window.innerWidth - 8) left = level ? x - r.width - (sub ? 0 : 0) : window.innerWidth - r.width - 8;
    if (top + r.height > window.innerHeight - 8) top = Math.max(8, window.innerHeight - r.height - 8);
    setPos({ left: Math.max(8, left), top, ready: true });
  }, [x, y, level]);

  function openSub(i: number, el: HTMLElement) {
    const r = el.getBoundingClientRect();
    setSub({ i, x: r.right + 2, y: r.top - 6, left: r.left });
  }

  useEffect(() => {
    if (level) return;
    function key(e: KeyboardEvent) {
      const usable = items.map((it, i) => (!it.separator && !it.disabled ? i : -1)).filter((i) => i >= 0);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const cur = usable.indexOf(active);
        const n = e.key === 'ArrowDown' ? usable[(cur + 1) % usable.length] : usable[(cur - 1 + usable.length) % usable.length];
        setActive(n);
      } else if (e.key === 'Enter' && active >= 0) {
        e.preventDefault();
        const it = items[active];
        if (it.submenu) {
          const el = ref.current?.querySelectorAll('[data-mi]')[active] as HTMLElement | undefined;
          if (el) openSub(active, el);
        } else {
          it.onClick?.();
          onDone();
        }
      }
    }
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [items, active, level, onDone]);

  return (
    <>
      <div
        ref={ref}
        role="menu"
        style={{ left: pos.left, top: pos.top, visibility: pos.ready ? 'visible' : 'hidden' }}
        className="fixed z-[60] min-w-[200px] max-w-[300px] max-h-[70vh] overflow-y-auto rounded-xl bg-bg-raised shadow-pop py-1.5 animate-in"
        onContextMenu={(e) => e.preventDefault()}
      >
        {items.map((it, i) =>
          it.separator ? (
            <div key={i} className="my-1.5 h-px bg-line mx-2" />
          ) : (
            <button
              key={i}
              data-mi
              role="menuitem"
              disabled={it.disabled}
              onMouseEnter={(e) => {
                setActive(i);
                if (it.submenu) openSub(i, e.currentTarget);
                else setSub(null);
              }}
              onClick={(e) => {
                if (it.submenu) return openSub(i, e.currentTarget);
                it.onClick?.();
                onDone();
              }}
              className={`w-full flex items-center gap-3 px-3 mx-0 h-9 text-left text-[13px] disabled:opacity-40 ${
                active === i ? 'bg-bg-hover' : ''
              } ${it.danger ? 'text-accent' : 'text-ink'}`}
            >
              <span className="w-4 h-4 flex items-center justify-center shrink-0 text-ink-soft [&>svg]:w-4 [&>svg]:h-4">
                {it.checked ? <Check className="text-accent" /> : it.icon}
              </span>
              <span className="flex-1 truncate">{it.label}</span>
              {it.hint && <span className="text-ink-faint text-xs">{it.hint}</span>}
              {it.submenu && <ChevronRight className="w-4 h-4 text-ink-faint" />}
            </button>
          ),
        )}
      </div>
      {sub && items[sub.i]?.submenu && (
        <MenuList
          key={sub.i}
          items={items[sub.i].submenu!}
          x={sub.x + 200 > window.innerWidth ? sub.left - 202 : sub.x}
          y={sub.y}
          onDone={onDone}
          level={level + 1}
        />
      )}
    </>
  );
}

/** Phone: menus slide up from the bottom with big rows; a submenu replaces the list (with a back row). */
function SheetMenu({ items }: { items: MenuItem[] }) {
  const [stack, setStack] = useState<{ title: string; items: MenuItem[] }[]>([]);
  const cur = stack.length ? stack[stack.length - 1] : null;
  const list = cur ? cur.items : items;
  return (
    <div className="fixed inset-0 z-[59] flex flex-col justify-end bg-black/45 animate-in" onClick={(e) => e.target === e.currentTarget && closeMenu()}>
      <div role="menu" className="rounded-t-3xl bg-bg-raised shadow-pop pt-2 pb-[calc(12px+var(--safe-area-inset-bottom,0px))] max-h-[80vh] overflow-y-auto sheet-up">
        <div className="w-10 h-1 rounded-full bg-ink-faint/40 mx-auto mb-2" />
        {cur && (
          <button className="w-full flex items-center gap-3 px-5 h-12 text-left text-ink-soft" onClick={() => setStack(stack.slice(0, -1))}>
            <ChevronLeft className="w-5 h-5" />
            <span className="font-semibold text-ink">{cur.title}</span>
          </button>
        )}
        {list.map((it, i) =>
          it.separator ? (
            <div key={i} className="my-1 h-px bg-line mx-5" />
          ) : (
            <button
              key={i}
              role="menuitem"
              disabled={it.disabled}
              onClick={() => {
                if (it.submenu) return setStack([...stack, { title: it.label || '', items: it.submenu }]);
                it.onClick?.();
                closeMenu();
              }}
              className={`w-full flex items-center gap-4 px-5 h-[52px] text-left text-[15px] active:bg-bg-hover disabled:opacity-40 ${it.danger ? 'text-accent' : 'text-ink'}`}
            >
              <span className="w-5 h-5 flex items-center justify-center shrink-0 text-ink-soft [&>svg]:w-5 [&>svg]:h-5">
                {it.checked ? <Check className="text-accent" /> : it.icon}
              </span>
              <span className="flex-1 truncate">{it.label}</span>
              {it.hint && <span className="text-ink-faint text-xs">{it.hint}</span>}
              {it.submenu && <ChevronRight className="w-5 h-5 text-ink-faint" />}
            </button>
          ),
        )}
      </div>
    </div>
  );
}

export function ContextMenu() {
  const menu = menuStore.use();
  useEffect(() => {
    if (!menu) return;
    const close = () => closeMenu();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', key);
    };
  }, [menu]);
  if (!menu) return null;
  if (IS_ANDROID) return createPortal(<SheetMenu key={menu.x + ',' + menu.y + menu.items.length} items={menu.items} />, document.body);
  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[59]"
        onMouseDown={closeMenu}
        onContextMenu={(e) => {
          e.preventDefault();
          closeMenu();
        }}
        onWheel={closeMenu}
      />
      <MenuList items={menu.items} x={menu.x} y={menu.y} onDone={closeMenu} />
    </>,
    document.body,
  );
}

/* ---------------- dialogs ---------------- */

export function Dialog() {
  const d = dialogStore.use();
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!d) return;
    if (d.kind === 'prompt') {
      setValue(d.value);
      requestAnimationFrame(() => inputRef.current?.select());
    } else requestAnimationFrame(() => btnRef.current?.focus());
  }, [d]);

  if (!d) return null;

  // Resolve exactly once, then close (this is what stops the old "Enter + blur" double-create bug).
  function finish(ok: boolean) {
    if (!d) return;
    dialogStore.set(null);
    if (d.kind === 'prompt') d.resolve(ok && value.trim() ? value.trim() : null);
    else d.resolve(ok);
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[70] bg-black/50 flex items-center justify-center"
      onMouseDown={(e) => e.target === e.currentTarget && finish(false)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') finish(false);
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(true);
        }
      }}
    >
      <div className="w-[min(380px,calc(100vw-32px))] rounded-2xl bg-bg-raised shadow-pop p-5 animate-in">
        <h2 className="font-display text-lg font-semibold mb-3">{d.title}</h2>
        {d.kind === 'prompt' ? (
          <input ref={inputRef} className="field" value={value} onChange={(e) => setValue(e.target.value)} maxLength={80} />
        ) : (
          <p className="text-ink-soft leading-relaxed">{d.body}</p>
        )}
        <div className="flex justify-end gap-2 mt-5">
          <button className="btn-ghost" onClick={() => finish(false)}>
            Cancel
          </button>
          <button
            ref={btnRef}
            className={d.kind === 'confirm' && d.danger ? 'btn bg-accent text-white hover:bg-accent-hover' : 'btn-accent'}
            disabled={d.kind === 'prompt' && !value.trim()}
            onClick={() => finish(true)}
          >
            {d.confirm}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ---------------- toasts ---------------- */

export function Toasts() {
  const toasts = useToasts();
  return (
    <div className="toasts fixed bottom-32 left-1/2 -translate-x-1/2 z-[80] flex flex-col items-center gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto flex items-center gap-3 pl-4 pr-2 h-10 rounded-full shadow-pop animate-in text-[13px] ${
            t.kind === 'error' ? 'bg-accent text-white' : 'bg-bg-active text-ink'
          }`}
        >
          <span className="max-w-[min(460px,calc(100vw-80px))] truncate">{t.text}</span>
          <button className="icon-btn w-6 h-6" onClick={() => dismissToast(t.id)} aria-label="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
