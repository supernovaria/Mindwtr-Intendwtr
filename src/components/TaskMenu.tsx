// Right-click menu for a task, anywhere it is listed: Show in Mindwtr, done,
// today's pick, rename, copy, someday. Native menu on the desktop (it isn't cut
// off by the small strip window); a plain HTML menu in the browser preview.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type React from 'react';
import type { MenuEntry as NativeEntry } from '../../electron/bridge';
import { bridge } from '../backend/transport';
import { activePick, isOpen } from '../state/logic';
import { useStore } from '../state/store';

interface Action {
  id: string;
  label: string;
  enabled?: boolean;
  run: () => void;
}
type Entry = Action | 'separator';

export interface TaskMenuOptions {
  /** Replaces the plain Mark done (the strip shows its Undo line). */
  onDone?: () => void;
}

// Which menu is open (shared, so the strip can stay open while it is).
let openMenu: { x: number; y: number; entries: Entry[] } | null = null;
let nativeOpen = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const setOpen = (menu: typeof openMenu) => {
  openMenu = menu;
  notify();
};

/** True while a task menu is showing. */
export function useTaskMenuOpen(): boolean {
  return useSyncExternalStore(subscribe, () => Boolean(openMenu) || nativeOpen);
}

const TITLE_SELECTOR = '.task-title, .bar-title, .now-title, .next-title';

function entriesFor(taskId: string, row: HTMLElement | null, options: TaskMenuOptions): Entry[] {
  const s = useStore.getState();
  const task = s.tasks.find((t) => t.id === taskId);
  const online = s.connection === 'online';
  const done = s.day.done.includes(taskId) || (task ? !isOpen(task) : false);
  const inPick = s.day.pick.includes(taskId);
  const active = activePick(s.day.pick, s.day.done);
  const title = task?.title ?? s.day.doneTitles?.[taskId] ?? '';
  const titleEl = row?.querySelector<HTMLElement>(TITLE_SELECTOR) ?? null;

  const entries: Entry[] = [
    {
      id: 'mindwtr',
      label: 'Show in Mindwtr',
      enabled: Boolean(bridge),
      run: () =>
        void bridge?.openInMindwtr(taskId).then((ok) => {
          if (!ok) s.reportError("Couldn't open Mindwtr. Is it installed?");
        }),
    },
    'separator',
  ];
  if (done) {
    entries.push({ id: 'reopen', label: 'Not done (uncheck)', enabled: online, run: () => void s.reopen(taskId) });
  } else {
    entries.push({ id: 'done', label: 'Mark done', enabled: online && Boolean(task), run: options.onDone ?? (() => void s.complete(taskId)) });
    if (inPick && active[0] !== taskId) {
      entries.push({ id: 'now', label: 'Do now', run: () => void s.reorder([taskId, ...s.day.pick.filter((x) => x !== taskId)]) });
    }
    entries.push(
      inPick
        ? { id: 'unpick', label: 'Remove from today', run: () => void s.removeFromPick(taskId) }
        : { id: 'pick', label: 'Add to today', enabled: Boolean(task), run: () => s.togglePick(taskId) },
    );
  }
  entries.push('separator');
  entries.push({
    id: 'rename',
    label: 'Rename',
    enabled: online && Boolean(task) && Boolean(titleEl),
    // The title renames itself on double-click.
    run: () => titleEl?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true })),
  });
  entries.push({ id: 'copy', label: 'Copy title', enabled: Boolean(title), run: () => void navigator.clipboard?.writeText(title) });
  if (task && !done && task.status !== 'someday') {
    entries.push({ id: 'someday', label: 'Move to someday', enabled: online, run: () => void s.moveToSomeday(taskId) });
  }
  return entries;
}

/** `onContextMenu` for a row showing this task. */
export function taskMenuHandler(taskId: string, options: TaskMenuOptions = {}) {
  return (e: React.MouseEvent<HTMLElement>) => {
    // Typing in a title field: keep the normal text menu.
    if ((e.target as HTMLElement).closest('input, textarea')) return;
    e.preventDefault();
    e.stopPropagation();
    const entries = entriesFor(taskId, e.currentTarget, options);
    if (!bridge) {
      setOpen({ x: e.clientX, y: e.clientY, entries });
      return;
    }
    const native: NativeEntry[] = entries.map((x) => (x === 'separator' ? { type: 'separator' } : { id: x.id, label: x.label, enabled: x.enabled !== false }));
    nativeOpen = true;
    notify();
    void bridge.showMenu(native).then((id) => {
      nativeOpen = false;
      notify();
      const action = entries.find((x): x is Action => x !== 'separator' && x.id === id);
      if (action && action.enabled !== false) action.run();
    });
  };
}

/** Browser preview only: draws the open menu. Render once per window. */
export function TaskMenuHost() {
  const menu = useSyncExternalStore(subscribe, () => openMenu);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== 'Escape') return;
      if (e.type === 'pointerdown' && ref.current?.contains(e.target as Node)) return;
      setOpen(null);
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', close, true);
    window.addEventListener('blur', close);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', close, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('scroll', close, true);
    };
  }, [menu]);
  if (!menu) return null;
  const x = Math.min(menu.x, window.innerWidth - 200);
  const y = Math.min(menu.y, window.innerHeight - 30 * menu.entries.length);
  return (
    <div className="context-menu" role="menu" ref={ref} style={{ left: Math.max(4, x), top: Math.max(4, y) }}>
      {menu.entries.map((entry, i) =>
        entry === 'separator' ? (
          <div key={`sep${i}`} className="context-sep" role="separator" />
        ) : (
          <button
            key={entry.id}
            role="menuitem"
            className="context-item"
            disabled={entry.enabled === false}
            onClick={() => {
              setOpen(null);
              entry.run();
            }}
          >
            {entry.label}
          </button>
        ),
      )}
    </div>
  );
}
