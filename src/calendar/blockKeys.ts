// Time blocks by keyboard: work blocks still to come today are numbered 1, 2, 3…
// in time order. The number is what the Today list's number keys and the
// quick-add `>2` token refer to.
import type { CalEvent } from './events';

/** Work blocks that can still take tasks, in time order. Block n is index n-1. */
export function numberedBlocks(events: CalEvent[], now = new Date()): CalEvent[] {
  return events
    .filter((e) => e.takesTasks && !e.allDay && e.end > now)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
}

export interface BlockToken {
  /** The input with the token blanked out (same length, so highlight offsets stay right). */
  text: string;
  num: number;
  start: number;
  end: number;
}

/** Finds a `>2` token (a block number) in quick-add text. The last one wins. */
export function findBlockToken(input: string): BlockToken | null {
  let found: RegExpExecArray | null = null;
  const re = /(^|\s)>(\d{1,2})(?=\s|$)/g;
  for (let m = re.exec(input); m; m = re.exec(input)) found = m;
  if (!found) return null;
  const start = found.index + found[1].length;
  const end = start + 1 + found[2].length;
  return { text: input.slice(0, start) + ' '.repeat(end - start) + input.slice(end), num: Number(found[2]), start, end };
}

/** A plain number key (0–9, top row or keypad, no Ctrl/Alt/Win), or null. */
export function numberKey(event: { key: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): number | null {
  if (event.ctrlKey || event.altKey || event.metaKey || !/^[0-9]$/.test(event.key)) return null;
  return Number(event.key);
}

/** Moves keyboard focus to the previous/next element matching `selector`, from `from`. */
export function moveFocus(from: Element, selector: string, step: 1 | -1): boolean {
  const all = [...document.querySelectorAll<HTMLElement>(selector)];
  const i = all.indexOf(from as HTMLElement);
  const next = all[i + step];
  if (i < 0 || !next) return false;
  next.focus();
  next.scrollIntoView({ block: 'nearest' });
  return true;
}
