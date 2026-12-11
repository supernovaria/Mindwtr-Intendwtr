// Switching between the two layouts. In Tauri they are two windows ("main" =
// triage, "strip" = always-on-top focus strip); in a browser tab the hash picks one.
import { isTauri } from './transport';

export type Layout = 'triage' | 'strip';

export async function currentLayout(): Promise<Layout> {
  if (isTauri) {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    return getCurrentWindow().label === 'strip' ? 'strip' : 'triage';
  }
  return location.hash === '#strip' ? 'strip' : 'triage';
}

async function show(target: 'main' | 'strip', hide: 'main' | 'strip') {
  const { Window } = await import('@tauri-apps/api/window');
  const to = await Window.getByLabel(target);
  const from = await Window.getByLabel(hide);
  if (to) {
    await to.show();
    await to.unminimize();
    await to.setFocus();
  }
  if (from) await from.hide();
}

export async function switchTo(layout: Layout): Promise<void> {
  if (!isTauri) {
    location.hash = layout === 'strip' ? '#strip' : '';
    location.reload();
    return;
  }
  if (layout === 'strip') await show('strip', 'main');
  else await show('main', 'strip');
}

export async function setAlwaysOnTop(on: boolean): Promise<void> {
  if (!isTauri) return;
  const { getCurrentWindow } = await import('@tauri-apps/api/window');
  await getCurrentWindow().setAlwaysOnTop(on);
}
