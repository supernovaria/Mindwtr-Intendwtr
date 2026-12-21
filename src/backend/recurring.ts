// Completing a repeating task that Mindwtr's Local API won't complete itself.
//
// The Local API computes the next occurrence in Rust and refuses rules it
// can't handle (e.g. weekly on chosen days) with 409 `recurrence_requires_app`.
// Mindwtr's own TypeScript engine (vendor/mindwtr-core, the same code the
// desktop app runs) handles them, so we do what the desktop app does, in steps
// the API allows:
//   1. build the next occurrence with Mindwtr's engine and create it;
//   2. take the repeat off the finished copy (PATCH recurrence: null);
//   3. complete it (now a plain task, so nothing else is spawned).
// If 2 or 3 fails, the new occurrence is deleted again and the repeat put back.
// Undo reverses it: reopen, put the repeat back, delete the new occurrence.
import { createNextRecurringTask } from '../../vendor/mindwtr-core/src/recurrence';
import type { Task } from '../types';
import { ApiError, type MindwtrClient, type VersionedTask } from './mindwtr';

export const RECURRENCE_REQUIRES_APP = 'recurrence_requires_app';

export function needsHandCompletion(error: unknown): boolean {
  return error instanceof ApiError && error.code === RECURRENCE_REQUIRES_APP;
}

/** What Undo needs to reverse a hand completion. */
export interface HandCompletion {
  nextId: string | null;
  recurrence: unknown;
}

// Fields of a task that make sense to carry to the next occurrence.
const CARRIED = [
  'status', 'priority', 'energyLevel', 'assignedTo', 'taskMode', 'startTime', 'relativeStartOffset', 'dueDate',
  'recurrence', 'showFutureRecurrence', 'suppressMindwtrReminders', 'repeatReminderMinutes', 'tags', 'contexts',
  'checklist', 'description', 'textDirection', 'attachments', 'location', 'projectId', 'sectionId', 'areaId',
  'timeEstimate', 'reviewAt',
] as const;

export function nextOccurrenceProps(next: Task): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  for (const key of CARRIED) {
    const value = (next as unknown as Record<string, unknown>)[key];
    if (value !== undefined && value !== null) props[key] = value;
  }
  // Today's pick isn't carried to tomorrow's copy.
  if (Array.isArray(props.tags)) props.tags = (props.tags as string[]).filter((t) => t.replace(/^#/, '').toLowerCase() !== 'today');
  return props;
}

/** The field the API names in a "field not allowed" error, if any. */
export function rejectedField(error: unknown): string | null {
  if (!(error instanceof ApiError) || error.status !== 400) return null;
  const m = /(?:field|fields)[^:]*:\s*([A-Za-z]+)/i.exec(error.message);
  return m ? m[1] : null;
}

type Client = Pick<MindwtrClient, 'createTask' | 'patchTask' | 'completeTask' | 'deleteTask' | 'reopenTask' | 'getTask'>;

/**
 * Creates the task, dropping fields the API refuses (it names them), one at a time.
 * The idempotency key comes from the task and its version, so a retry after a lost
 * reply (same task, same version) gets the copy made the first time, not a second
 * one; each body variant has its own key.
 */
async function createLenient(client: Client, title: string, props: Record<string, unknown>, keyBase: string): Promise<VersionedTask> {
  let rest = { ...props };
  for (let i = 0; ; i += 1) {
    try {
      return await client.createTask(title, rest, `${keyBase}-${i}`);
    } catch (error) {
      const field = rejectedField(error);
      if (!field || !(field in rest) || field === 'recurrence' || i > 8) throw error;
      const { [field]: _dropped, ...others } = rest;
      rest = others;
    }
  }
}

export async function completeByHand(client: Client, current: VersionedTask, now = new Date()): Promise<{ done: VersionedTask; undo: HandCompletion }> {
  const task = current.task;
  const next = createNextRecurringTask(task, now.toISOString(), task.status);
  const keyBase = `intendwtr-next-${task.id}-${current.version.replace(/[^A-Za-z0-9]/g, '').slice(-24)}`;
  const created = next ? await createLenient(client, next.title, nextOccurrenceProps(next), keyBase) : null;
  const undo: HandCompletion = { nextId: created?.task.id ?? null, recurrence: task.recurrence };
  let stripped = false;
  try {
    const plain = await client.patchTask(task.id, { recurrence: null }, current.version);
    stripped = true;
    const done = await client.completeTask(task.id, plain.version);
    return { done, undo };
  } catch (error) {
    // Look before cleaning up: the step may have gone through with only the reply lost.
    const fresh = await client.getTask(task.id).catch(() => null);
    if (fresh?.task.status === 'done') return { done: fresh, undo };
    const problems: string[] = [];
    if (stripped && fresh && !fresh.task.recurrence) {
      await client.patchTask(task.id, { recurrence: task.recurrence }, fresh.version).catch(() => problems.push('its repeat may be off'));
    } else if (stripped && !fresh) {
      problems.push('its repeat may be off');
    }
    if (created) await client.deleteTask(created.task.id).catch(() => problems.push('there may be an extra copy of the next one'));
    if (problems.length && error instanceof Error) {
      error.message += ` Check “${task.title}” in Mindwtr: ${problems.join(', and ')}.`;
    }
    throw error;
  }
}

/** Undo of completeByHand: the task is open and repeating again, the extra occurrence gone. */
export async function reopenByHand(client: Client, id: string, undo: HandCompletion): Promise<VersionedTask> {
  let current = await client.getTask(id);
  if (current.task.status === 'done') current = await client.reopenTask(id, current.version);
  if (undo.recurrence) current = await client.patchTask(id, { recurrence: undo.recurrence }, current.version);
  if (undo.nextId) {
    const next = await client.getTask(undo.nextId).catch(() => null);
    if (next && next.task.status !== 'done') await client.deleteTask(undo.nextId).catch(() => undefined);
  }
  return current;
}
