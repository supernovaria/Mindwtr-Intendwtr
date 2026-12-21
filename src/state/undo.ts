// Ctrl+Z: each change made in this window records how to take it back. Undo
// runs the newest one. Changes made while undoing aren't recorded, so undo
// never undoes itself. One list per window, kept in memory only.

export interface UndoEntry {
  /** What the change was, for the "Undone: …" notice. */
  label: string;
  run: () => unknown;
}

const LIMIT = 50;
let stack: UndoEntry[] = [];
let replaying = 0;
const listeners = new Set<(label: string) => void>();

export function recordUndo(label: string, run: () => unknown): void {
  if (replaying) return;
  stack.push({ label, run });
  if (stack.length > LIMIT) stack = stack.slice(-LIMIT);
}

/** Runs `fn` without recording what it changes (for one action built from others). */
export async function withoutRecording<T>(fn: () => T | Promise<T>): Promise<T> {
  replaying += 1;
  try {
    return await fn();
  } finally {
    replaying -= 1;
  }
}

/** Takes back the newest change. Returns its label, or null when there's nothing to undo. */
export async function undoLast(): Promise<string | null> {
  const entry = stack.pop();
  if (!entry) return null;
  await withoutRecording(entry.run);
  listeners.forEach((l) => l(entry.label));
  return entry.label;
}

export function canUndo(): boolean {
  return stack.length > 0;
}

export function onUndo(listener: (label: string) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** For tests. */
export function clearUndo(): void {
  stack = [];
}
