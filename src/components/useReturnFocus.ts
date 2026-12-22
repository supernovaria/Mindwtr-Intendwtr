import { useEffect, useState } from 'react';

/** The last place outside a dialog or screen: one dialog can open the next (prompt, then ick view). */
let origin: HTMLElement | null = null;

/** After a screen or dialog closes, focus goes back to what had it before. */
export function useReturnFocus() {
  // While rendering, so before the new screen's own field takes the focus.
  useState(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active.closest('.under')) origin = active;
  });
  useEffect(
    () => () => {
      // After the page behind is usable again.
      setTimeout(() => {
        if (origin?.isConnected && document.activeElement === document.body && !document.querySelector('.screen, .dialog')) origin.focus({ preventScroll: true });
      });
    },
    [],
  );
}
