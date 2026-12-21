import { describe, expect, it } from 'vitest';
import { ApiError, type VersionedTask } from './mindwtr';
import { completeByHand, needsHandCompletion, rejectedField, reopenByHand } from './recurring';
import type { Task } from '../types';

function fakeClient(initial: Task, opts: { refuseFields?: string[]; failComplete?: boolean; loseCompleteReply?: boolean; failDelete?: boolean } = {}) {
  const store = new Map<string, Task>([[initial.id, initial]]);
  const log: string[] = [];
  let n = 0;
  const v = (t: Task): VersionedTask => ({ task: t, version: `v${++n}` });
  const client = {
    async getTask(id: string) {
      const t = store.get(id);
      if (!t) throw new ApiError('Mindwtr: not found', 404);
      return v(t);
    },
    async createTask(title: string, props: Record<string, unknown>) {
      const bad = Object.keys(props).find((k) => opts.refuseFields?.includes(k));
      if (bad) throw new ApiError(`Mindwtr: Invalid task field: ${bad}`, 400);
      const t = { ...(props as Partial<Task>), id: 'next', title } as Task;
      store.set('next', t);
      log.push(`create ${Object.keys(props).sort().join(',')}`);
      return v(t);
    },
    async patchTask(id: string, patch: Record<string, unknown>) {
      const t = { ...store.get(id)!, ...patch } as Task;
      store.set(id, t);
      log.push(`patch ${id} ${JSON.stringify(patch)}`);
      return v(t);
    },
    async completeTask(id: string) {
      if (opts.failComplete) throw new ApiError('Mindwtr: boom', 500);
      const t = { ...store.get(id)!, status: 'done' } as Task;
      store.set(id, t);
      log.push(`complete ${id}`);
      if (opts.loseCompleteReply) throw new ApiError('Mindwtr: timeout', 504);
      return v(t);
    },
    async reopenTask(id: string) {
      const t = { ...store.get(id)!, status: 'next' } as Task;
      store.set(id, t);
      log.push(`reopen ${id}`);
      return v(t);
    },
    async deleteTask(id: string) {
      if (opts.failDelete) throw new ApiError('Mindwtr: nope', 500);
      store.delete(id);
      log.push(`delete ${id}`);
    },
  };
  return { client, store, log };
}

const weeklyTuesday = {
  id: 'opp38',
  title: 'Opp 38',
  status: 'next',
  tags: ['#today', '#work'],
  dueDate: '2026-12-22',
  recurrence: { rule: 'weekly', byDay: ['TU'] },
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
} as unknown as Task;

describe('completeByHand', () => {
  it('creates the next occurrence, takes the repeat off, completes the original', async () => {
    const { client, store, log } = fakeClient(weeklyTuesday);
    const { done, undo } = await completeByHand(client, await client.getTask('opp38'), new Date('2026-12-21T10:00:00'));
    expect(done.task.status).toBe('done');
    expect(store.get('opp38')?.recurrence).toBeNull();
    const next = store.get('next')!;
    expect(next.dueDate).toBe('2026-12-29');
    expect(next.tags).toEqual(['#work']);
    expect((next.recurrence as { byDay?: string[] }).byDay).toEqual(['TU']);
    expect(undo).toEqual({ nextId: 'next', recurrence: weeklyTuesday.recurrence });
    expect(log.map((l) => l.split(' ')[0])).toEqual(['create', 'patch', 'complete']);
  });

  it('drops fields the API refuses when creating', async () => {
    const { client, store } = fakeClient(weeklyTuesday, { refuseFields: ['status'] });
    await completeByHand(client, await client.getTask('opp38'), new Date('2026-12-21T10:00:00'));
    expect(store.get('next')).toBeTruthy();
  });

  it('rolls back when completing fails', async () => {
    const { client, store } = fakeClient(weeklyTuesday, { failComplete: true });
    await expect(completeByHand(client, await client.getTask('opp38'), new Date('2026-12-21T10:00:00'))).rejects.toThrow('boom');
    expect(store.has('next')).toBe(false);
    expect(store.get('opp38')?.recurrence).toEqual(weeklyTuesday.recurrence);
  });

  it('a lost reply after a completion that went through counts as done', async () => {
    const { client, store } = fakeClient(weeklyTuesday, { loseCompleteReply: true });
    const { done } = await completeByHand(client, await client.getTask('opp38'), new Date('2026-12-21T10:00:00'));
    expect(done.task.status).toBe('done');
    expect(store.has('next')).toBe(true);
  });

  it('says so when cleaning up fails', async () => {
    const { client } = fakeClient(weeklyTuesday, { failComplete: true, failDelete: true });
    await expect(completeByHand(client, await client.getTask('opp38'), new Date('2026-12-21T10:00:00'))).rejects.toThrow(/Check “Opp 38” in Mindwtr: there may be an extra copy/);
  });

  it('undo reopens, restores the repeat and deletes the new occurrence', async () => {
    const { client, store } = fakeClient(weeklyTuesday);
    const { undo } = await completeByHand(client, await client.getTask('opp38'), new Date('2026-12-21T10:00:00'));
    await reopenByHand(client, 'opp38', undo);
    expect(store.get('opp38')?.status).toBe('next');
    expect(store.get('opp38')?.recurrence).toEqual(weeklyTuesday.recurrence);
    expect(store.has('next')).toBe(false);
  });
});

describe('error helpers', () => {
  it('spots the refusal and named fields', () => {
    expect(needsHandCompletion(new ApiError('x', 409, 'recurrence_requires_app'))).toBe(true);
    expect(needsHandCompletion(new ApiError('x', 409, 'task_version_conflict'))).toBe(false);
    expect(rejectedField(new ApiError('Mindwtr: Invalid task field: taskMode', 400))).toBe('taskMode');
    expect(rejectedField(new ApiError('Mindwtr: Unsupported task fields: textDirection', 400))).toBe('textDirection');
  });
});
