// Ctrl+Z: each change made in this window records how to take it back. Undo
// runs the newest one. One list per window, kept in memory only.
//
// What an undo itself changes must not be recorded, or undo would undo itself.
// Actions decide that when they start (`undoRecorder()`, called synchronously
// at the top), and undo suppresses recording only while it *starts* the
// inverse action, so the user's own clicks during a slow undo still count.

export interface UndoEntry {
  /** What the change was, for the "Undone: …" notice. */
  label: string;
  run: () => unknown;
}

export type Recorder = (label: string, run: () => unknown) => void;

const LIMIT = 50;
let stack: UndoEntry[] = [];
let suppressed = 0;
let running = false;
const listeners = new Set<(label: string) => void>();

/** Call at the very start of an action (before any await): returns how that action records its undo. */
export function undoRecorder(): Recorder {
  const allowed = suppressed === 0;
  return (label, run) => {
    if (!allowed) return;
    stack.push({ label, run });
    if (stack.length > LIMIT) stack = stack.slice(-LIMIT);
  };
}

/** For a synchronous action: records now, unless an undo (or a combined action) is starting it. */
export function recordUndo(label: string, run: () => unknown): void {
  undoRecorder()(label, run);
}

/** Starts `fn` without letting the actions it starts record undo entries. Only the synchronous start is covered. */
export function withoutRecording<T>(fn: () => T): T {
  suppressed += 1;
  try {
    return fn();
  } finally {
    suppressed -= 1;
  }
}

/**
 * Takes back the newest change. Returns its label; null when there is nothing
 * to undo; 'busy' while the previous undo is still going.
 */
export async function undoLast(): Promise<string | null | 'busy'> {
  if (running) return 'busy';
  const entry = stack.pop();
  if (!entry) return null;
  running = true;
  try {
    await withoutRecording(entry.run);
  } finally {
    running = false;
  }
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
