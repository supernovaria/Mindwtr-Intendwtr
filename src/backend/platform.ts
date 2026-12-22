// What differs between Windows, macOS and Linux in the page.
import { bridge } from './transport';

export const isMac = bridge ? bridge.platform === 'darwin' : /^Mac/.test(globalThis.navigator?.platform ?? '');

/** The taskbar bar is made for the Windows taskbar. The browser preview shows it too. */
export const hasTaskbarView = !bridge || bridge.platform === 'win32';

/** A shortcut as this system writes it: "Ctrl+Enter", or "⌘Enter" on a Mac. */
export const shortcut = (key: string) => (isMac ? `⌘${key}` : `Ctrl+${key}`);
