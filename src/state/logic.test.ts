import { describe, expect, it } from 'vitest';
import type { Task } from '../types';
import { dueBucket, isAvailable, patchFor, plannedWrites, rollSkips, syncTarget, withTodayTag } from './logic';

const t = (id: string, extra: Partial<Task> = {}): Task =>
  ({ id, title: id, status: 'next', tags: [], contexts: [], createdAt: '', updatedAt: '', ...extra }) as Task;

describe('dates', () => {
  it('buckets due dates', () => {
    expect(dueBucket(t('a', { dueDate: '2026-12-10' }), '2026-12-11')).toBe('overdue');
    expect(dueBucket(t('a', { dueDate: '2026-12-11' }), '2026-12-11')).toBe('today');
    expect(dueBucket(t('a', { dueDate: '2026-12-17' }), '2026-12-11')).toBe('week');
    expect(dueBucket(t('a', { dueDate: '2026-12-18' }), '2026-12-11')).toBeNull();
    expect(dueBucket(t('a'), '2026-12-11')).toBeNull();
  });
  it('treats start date as "available from"', () => {
    expect(isAvailable(t('a', { startTime: '2026-12-12' }), '2026-12-11')).toBe(false);
    expect(isAvailable(t('a', { startTime: '2026-12-11' }), '2026-12-11')).toBe(true);
  });
});

describe('today tag', () => {
  it('adds and removes only #today, case-insensitively', () => {
    expect(withTodayTag(['#x', '#Today'], false)).toEqual(['#x']);
    expect(withTodayTag(['#x'], true)).toEqual(['#x', '#today']);
  });
});

describe('sync target', () => {
  const tasks = [
    t('a'),
    t('b', { tags: ['#today'] }),
    t('c', { isFocusedToday: true }),
    t('d', { tags: ['#today'], isFocusedToday: true }),
    t('e'),
  ];

  it('morning reset: tags the pick, untags the rest, focuses the top N', () => {
    const target = syncTarget(['a', 'e', 'b'], [], 2, true);
    const pick = new Set(['a', 'e', 'b']);
    expect(patchFor(tasks[0], target, pick)).toEqual({ tags: ['#today'], isFocusedToday: true, focusOrder: 0 });
    expect(patchFor(tasks[1], target, pick)).toBeNull(); // tagged, third in line, not focused
    expect(patchFor(tasks[2], target, pick)).toEqual({ isFocusedToday: false });
    expect(patchFor(tasks[3], target, pick)).toEqual({ tags: [], isFocusedToday: false });
    expect(patchFor(tasks[4], target, pick)).toEqual({ tags: ['#today'], isFocusedToday: true, focusOrder: 1 });
  });

  it('mid-day: leaves other tasks alone unless just removed from the pick', () => {
    const target = syncTarget(['a'], [], 3, false, ['d']);
    const pick = new Set(['a']);
    expect(patchFor(tasks[1], target, pick)).toBeNull();
    expect(patchFor(tasks[2], target, pick)).toBeNull();
    expect(patchFor(tasks[3], target, pick)).toEqual({ tags: [], isFocusedToday: false });
  });

  it('moves focus along as tasks get done', () => {
    const target = syncTarget(['a', 'e', 'b'], ['a'], 2, false);
    expect([...target.focused.entries()]).toEqual([['e', 0], ['b', 1]]);
  });

  it('writes unfocus first, then focus in pick order', () => {
    const target = syncTarget(['a', 'e'], [], 2, true);
    expect(plannedWrites(tasks, target, ['a', 'e'])).toEqual(['c', 'd', 'a', 'e', 'b']);
  });
});

describe('skip counter', () => {
  it('counts picked-but-not-done, clears done and gone tasks', () => {
    const open = new Set(['a', 'b']);
    expect(rollSkips({ a: 2, z: 5 }, ['a', 'b', 'c'], ['c'], open)).toEqual({ a: 3, b: 1 });
  });
});
