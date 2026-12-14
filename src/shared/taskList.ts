// Intendwtr's task list inside a calendar event's description. No imports:
// the Electron main process uses it too.

const TASKS_START = '— Intendwtr tasks —';
const TASKS_END = '— end —';

/** Replaces (or adds, or with no lines removes) Intendwtr's task list in an event description, leaving the rest alone. */
export function withTaskList(description: string | undefined, lines: string[]): string {
  const text = description ?? '';
  const start = text.indexOf(TASKS_START);
  const end = start >= 0 ? text.indexOf(TASKS_END, start) : -1;
  const before = start >= 0 ? text.slice(0, start) : text;
  const after = start >= 0 && end >= 0 ? text.slice(end + TASKS_END.length) : '';
  const rest = [before.trim(), after.trim()].filter(Boolean).join('\n\n');
  if (!lines.length) return rest;
  const section = [TASKS_START, ...lines, TASKS_END].join('\n');
  return rest ? `${section}\n\n${rest}` : section;
}
