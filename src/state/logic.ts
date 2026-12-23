// Pure rules: date buckets, the `today` tag, and what to write to Mindwtr so
// it matches today's pick. No I/O here, so it is all unit-tested.
import type { Task } from '../types';

/** Mindwtr stores tags with their `#`. */
export const TODAY_TAG = '#today';

export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function addDaysIso(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + n);
  return isoDate(d);
}

/** The local calendar day of an ISO date or date-time string. */
export function localDay(value: string | undefined | null): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value.slice(0, 10) : isoDate(d);
}

export function isOpen(task: Task): boolean {
  return !task.deletedAt && task.status !== 'done' && task.status !== 'archived';
}

export type DueBucket = 'overdue' | 'today' | 'week';

/** "Due this week" means the next six days after today. */
export function dueBucket(task: Task, today: string): DueBucket | null {
  const due = localDay(task.dueDate);
  if (!due) return null;
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  if (due <= addDaysIso(today, 6)) return 'week';
  return null;
}

/** Start date in the future = not available yet. */
export function isAvailable(task: Task, today: string): boolean {
  const start = localDay(task.startTime);
  return !start || start <= today;
}

export function hasTodayTag(task: Task): boolean {
  return (task.tags ?? []).some((t) => t.toLowerCase() === TODAY_TAG);
}

export function withTodayTag(tags: string[] | undefined, on: boolean): string[] {
  const rest = (tags ?? []).filter((t) => t.toLowerCase() !== TODAY_TAG);
  return on ? [...rest, TODAY_TAG] : rest;
}

/** The pick without finished tasks, in order. The first one is "now". */
export function activePick(pick: string[], done: string[]): string[] {
  const doneSet = new Set(done);
  return pick.filter((id) => !doneSet.has(id));
}

/** Put `id` into the pick at 1-based `position` among the tasks not done yet,
 *  shifting the rest down. Past the end (or no position) it goes last. */
export function insertIntoPick(pick: string[], done: string[], id: string, position?: number): string[] {
  const rest = pick.filter((x) => x !== id);
  const active = activePick(rest, done);
  if (!position || position > active.length) return [...rest, id];
  const before = rest.indexOf(active[Math.max(position, 1) - 1]);
  return [...rest.slice(0, before), id, ...rest.slice(before)];
}

export interface SyncTarget {
  /** Tasks that should carry the `today` tag. */
  tagged: Set<string>;
  /** Tasks that should carry Mindwtr's focus flag, with their focusOrder. */
  focused: Map<string, number>;
  /**
   * Morning reset: the `today` tag is taken off every task outside the pick.
   * Mid-day only tasks just removed from the pick lose it. Focus stars on tasks
   * outside the pick are never touched (Emily, 2026-12-11): triage lists them first instead.
   */
  resetOthers: boolean;
  /** Tasks just taken out of the pick: lose the tag and the focus flag even mid-day. */
  removed: Set<string>;
}

export function syncTarget(
  pick: string[],
  done: string[],
  focusLimit: number,
  resetOthers: boolean,
  removed: Iterable<string> = [],
): SyncTarget {
  const active = activePick(pick, done);
  return {
    tagged: new Set(pick),
    focused: new Map(active.slice(0, Math.max(1, focusLimit)).map((id, i) => [id, i])),
    resetOthers,
    removed: new Set(removed),
  };
}

/**
 * The patch that brings one task in line with the target, or null if it already
 * matches. Called with the freshest copy of the task, so it is safe to retry.
 */
export function patchFor(task: Task, target: SyncTarget, pickIds: Set<string>): Record<string, unknown> | null {
  if (!isOpen(task)) return null;
  const patch: Record<string, unknown> = {};
  const owned = target.resetOthers || target.removed.has(task.id);
  const wantTag = target.tagged.has(task.id);
  if (wantTag && !hasTodayTag(task)) patch.tags = withTodayTag(task.tags, true);
  else if (!wantTag && hasTodayTag(task) && owned) patch.tags = withTodayTag(task.tags, false);

  const order = target.focused.get(task.id);
  const isFocused = Boolean(task.isFocusedToday);
  // No focusOrder: Mindwtr drops it for tasks starred for today (it keeps it
  // only for ones queued for a later day), so writing it would just bump rev.
  if (order !== undefined) {
    if (!isFocused) patch.isFocusedToday = true;
  } else if (isFocused && (pickIds.has(task.id) || target.removed.has(task.id))) {
    patch.isFocusedToday = false;
  }
  return Object.keys(patch).length ? patch : null;
}

/**
 * Order of writes: unfocus first so Mindwtr's focus limit has room, then the
 * rest; focus in pick order so the top tasks win if the limit is hit anyway.
 */
export function plannedWrites(tasks: Task[], target: SyncTarget, pick: string[]): string[] {
  const pickIds = new Set(pick);
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const unfocus: string[] = [];
  const other: string[] = [];
  for (const task of tasks) {
    const patch = patchFor(task, target, pickIds);
    if (!patch) continue;
    if (patch.isFocusedToday === false) unfocus.push(task.id);
    else if (!target.focused.has(task.id)) other.push(task.id);
  }
  const focus = [...target.focused.keys()].filter((id) => {
    const t = byId.get(id);
    return t && patchFor(t, target, pickIds);
  });
  return [...unfocus, ...focus, ...other];
}

export function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, item);
  return next;
}

/**
 * Misses after a day ends: +1 for every task on today's list that wasn't done
 * and is still open. Days when nothing was picked don't count. `eased`: tasks
 * whose first step was taken that day; that's a win, so they start over at 0.
 */
export function rollSkips(
  skips: Record<string, number>,
  pick: string[],
  done: string[],
  openIds: Set<string>,
  eased: string[] = [],
): Record<string, number> {
  const next = { ...skips };
  const doneSet = new Set(done);
  for (const id of pick) {
    if (doneSet.has(id) || eased.includes(id)) delete next[id];
    else if (openIds.has(id)) next[id] = (next[id] ?? 0) + 1;
  }
  for (const id of Object.keys(next)) if (!openIds.has(id)) delete next[id];
  return next;
}

/** After this many misses, adding the task to today asks what's in the way. */
export const SKIP_PROMPT_THRESHOLD = 3;

/**
 * Skip the current task: it moves down one, behind the next task. Tasks
 * already skipped this round are passed over, so two skipped tasks never
 * just swap back and forth; once everything has been skipped the round starts
 * over. Returns the new active order and the skipped set.
 */
export function skipCurrent(active: string[], skipped: string[]): { active: string[]; skipped: string[] } {
  const [current] = active;
  if (!current || active.length < 2) return { active, skipped };
  let round = new Set([...skipped, current]);
  let candidates = active.filter((id) => id !== current && !round.has(id));
  if (!candidates.length) {
    round = new Set([current]);
    candidates = active.filter((id) => id !== current);
  }
  const next = candidates[0];
  return {
    active: [next, current, ...active.filter((id) => id !== next && id !== current)],
    skipped: [...round].filter((id) => active.includes(id)),
  };
}

/**
 * Today's list follows the `#today` tag in Mindwtr: tasks tagged elsewhere
 * (e.g. Mindwtr mobile) join at the end, tasks whose tag was removed leave.
 * Done tasks stay. Local order is kept.
 */
export function reconcilePick(pick: string[], done: string[], taggedOpen: string[]): string[] {
  const tagged = new Set(taggedOpen);
  const doneSet = new Set(done);
  const kept = pick.filter((id) => tagged.has(id) || doneSet.has(id));
  const added = taggedOpen.filter((id) => !kept.includes(id));
  return [...kept, ...added];
}

// ---- Time blocks (V2) ----

export interface WorkBlock {
  id: string;
  start: Date;
  end: Date;
}

export interface BlockQueue {
  /** What the strip works through right now, in pick order. */
  ids: string[];
  /** 'block': the running block's tasks; 'free': tasks not in a block now; 'next': the next block's; 'all': no blocks in play. */
  mode: 'block' | 'free' | 'next' | 'all';
  block?: WorkBlock;
}

/**
 * Which of today's open tasks the strip shows. During a work block: that
 * block's tasks. Otherwise: tasks in no block (or in a block that is over);
 * if there are none, the next block's tasks.
 */
export function blockQueue(active: string[], assigned: Record<string, string>, blocks: WorkBlock[], now: Date): BlockQueue {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const blockOf = (id: string) => {
    const b = assigned[id] ? byId.get(assigned[id]) : undefined;
    return b && b.end > now ? b : undefined; // a block that is over frees its tasks
  };
  if (!active.some((id) => blockOf(id))) return { ids: active, mode: 'all' };
  const running = blocks.find((b) => b.start <= now && now < b.end && active.some((id) => blockOf(id)?.id === b.id));
  if (running) return { ids: active.filter((id) => blockOf(id)?.id === running.id), mode: 'block', block: running };
  const free = active.filter((id) => !blockOf(id));
  if (free.length) return { ids: free, mode: 'free' };
  const upcoming = [...blocks].filter((b) => b.start > now && active.some((id) => blockOf(id)?.id === b.id)).sort((a, b) => a.start.getTime() - b.start.getTime())[0];
  if (upcoming) return { ids: active.filter((id) => blockOf(id)?.id === upcoming.id), mode: 'next', block: upcoming };
  return { ids: active, mode: 'all' };
}

/** Puts `subset` (a reordering of some of `list`'s items) back into the slots those items held. */
export function mergeSubset(list: string[], subset: string[]): string[] {
  const members = new Set(subset);
  let i = 0;
  return list.map((id) => (members.has(id) ? subset[i++] : id));
}

/**
 * Today's list in an order the calendar allows: tasks in work blocks go in the
 * order of their blocks, among themselves. The rest stay where they are, and so
 * do tasks in the same block, finished ones and ones whose block is over.
 */
export function calendarOrder(pick: string[], done: string[], assigned: Record<string, string>, blocks: WorkBlock[], now: Date): string[] {
  const byId = new Map(blocks.map((b) => [b.id, b]));
  const startOf = (id: string) => {
    const b = done.includes(id) ? undefined : byId.get(assigned[id]);
    return b && b.end > now ? b.start.getTime() : null;
  };
  const planned = pick.filter((id) => startOf(id) !== null);
  return mergeSubset(pick, planned.sort((a, b) => startOf(a)! - startOf(b)!));
}

/** Undo helper: `list` with the ids it shares with `before` back in `before`'s order; other ids stay where they are. */
export function restoreOrder(list: string[], before: string[]): string[] {
  const present = new Set(list);
  return mergeSubset(list, before.filter((id) => present.has(id)));
}

/** Undo helper: puts `id` back where it was in `before`, just ahead of the next item from then that is still here. */
export function reinsert(list: string[], id: string, before: string[]): string[] {
  if (list.includes(id)) return list;
  const after = before.slice(before.indexOf(id) + 1).find((x) => list.includes(x));
  const at = after === undefined ? list.length : list.indexOf(after);
  return [...list.slice(0, at), id, ...list.slice(at)];
}

export { withTaskList } from '../shared/taskList';

// ---- Day and sync rules ----

/** The planning day starts at this hour, so working past midnight keeps today's pick. */
export const DAY_STARTS_AT_HOUR = 4;

/** Today's planning day: before 04:00 it is still yesterday. */
export function planningDay(now: Date = new Date()): string {
  return isoDate(new Date(now.getTime() - DAY_STARTS_AT_HOUR * 60 * 60 * 1000));
}

/** Whole days from one YYYY-MM-DD to a later one. */
export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

/**
 * May the poll rebuild the pick from Mindwtr's `today` tags? Only in the one
 * window that owns it, once the day has started, and never while this app's
 * own pick changes haven't reached Mindwtr yet (a write running in either
 * window, or changes made while Mindwtr was unreachable).
 */
export function mayReconcile(state: { owner: boolean; started: boolean; sameDay: boolean; unsynced: boolean; writing: boolean }): boolean {
  return state.owner && state.started && state.sameDay && !state.unsynced && !state.writing;
}
