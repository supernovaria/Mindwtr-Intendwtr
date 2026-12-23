// A short line at the bottom of this window that goes away by itself (shown by UndoKeys).
const listeners = new Set<(text: string) => void>();

export function say(text: string): void {
  listeners.forEach((l) => l(text));
}

export function onNotice(listener: (text: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
