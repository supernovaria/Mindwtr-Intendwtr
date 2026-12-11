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
