// Switching between the two layouts. In the desktop app they are two windows
// (triage, and the always-on-top focus strip); in a browser tab the hash picks one.
import { bridge } from './transport';

export type Layout = 'triage' | 'strip';

export function layoutNow(): Layout {
  if (bridge) return bridge.window;
  return location.hash === '#strip' ? 'strip' : 'triage';
}

export async function currentLayout(): Promise<Layout> {
  return layoutNow();
}

export async function switchTo(layout: Layout): Promise<void> {
  if (bridge) return bridge.switchTo(layout);
  location.hash = layout === 'strip' ? '#strip' : '';
  location.reload();
}

/**
 * Pointer-down handler that moves the strip window with the mouse (desktop only).
 * Replaces a CSS drag region, which lets Windows snap or tile the window at
 * screen edges. Clicks on buttons, fields and editable titles still work.
 */
export function startWindowDrag(event: React.PointerEvent<HTMLElement>) {
  if (!bridge || event.button !== 0) return;
  const target = event.target as HTMLElement;
  if (target.closest('button, input, textarea, select, a, [contenteditable="true"], .bar-title, .no-window-drag')) return;
  event.preventDefault();
  const el = event.currentTarget;
  const pointerId = event.pointerId;
  el.setPointerCapture(pointerId);
  bridge.dragWindow('start');
  const move = () => bridge?.dragWindow('move');
  const end = () => {
    bridge?.dragWindow('end');
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', end);
    el.removeEventListener('pointercancel', end);
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}
