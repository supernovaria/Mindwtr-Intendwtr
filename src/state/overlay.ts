// The screens on top of triage: the review of the day, the ick view, and
// connecting a calendar. What is open is kept in localStorage, so the strip can open one in the
// triage window and it survives a restart halfway.
import { create } from 'zustand';
import { layoutNow, switchTo } from '../backend/windows';

export type Overlay = { kind: 'review'; date: string } | { kind: 'ick'; taskId: string; over?: Overlay } | { kind: 'calendar' };

const KEY = 'intendwtr.overlay';
function read(): Overlay | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Overlay | null;
  } catch {
    return null;
  }
}

interface OverlayStore {
  overlay: Overlay | null;
  open: (overlay: Overlay) => void;
  /** Closes the top screen; the ick view opened from a review goes back to it. */
  close: () => void;
  closeAll: () => void;
}

export const useOverlay = create<OverlayStore>((set, get) => {
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key === KEY) set({ overlay: read() });
    });
  }
  const write = (overlay: Overlay | null) => {
    if (overlay) localStorage.setItem(KEY, JSON.stringify(overlay));
    else localStorage.removeItem(KEY);
    set({ overlay });
  };
  return {
    overlay: read(),
    open(overlay) {
      write(overlay);
      if (layoutNow() === 'strip') void switchTo('triage');
    },
    close() {
      const now = get().overlay;
      write(now?.kind === 'ick' ? (now.over ?? null) : null);
    },
    closeAll: () => write(null),
  };
});
