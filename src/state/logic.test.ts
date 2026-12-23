import { describe, expect, it } from 'vitest';
import type { Task } from '../types';
import { blockQueue, calendarOrder, dueBucket, insertIntoPick, isAvailable, mergeSubset, patchFor, plannedWrites, rollSkips, syncTarget, withTaskList, withTodayTag } from './logic';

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

  it('morning reset: tags the pick, untags the rest, stars the top N', () => {
    const target = syncTarget(['a', 'e', 'b'], [], 2, true);
    const pick = new Set(['a', 'e', 'b']);
    expect(patchFor(tasks[0], target, pick)).toEqual({ tags: ['#today'], isFocusedToday: true });
    expect(patchFor(tasks[1], target, pick)).toBeNull(); // tagged, third in line, not focused
    expect(patchFor(tasks[2], target, pick)).toBeNull(); // stars outside the pick stay
    expect(patchFor(tasks[3], target, pick)).toEqual({ tags: [] });
    expect(patchFor(tasks[4], target, pick)).toEqual({ tags: ['#today'], isFocusedToday: true });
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
    const target = syncTarget(['b', 'a', 'e'], [], 2, true, []);
    const withStar = [...tasks, t('f', { tags: ['#today'], isFocusedToday: true })];
    expect(plannedWrites(withStar, syncTarget(['a', 'f'], [], 1, true), ['a', 'f'])).toEqual(['f', 'a', 'b', 'd']);
    expect(plannedWrites(tasks, target, ['b', 'a', 'e'])).toEqual(['b', 'a', 'd', 'e']);
  });
});

describe('skip counter', () => {
  it('counts picked-but-not-done, clears done and gone tasks', () => {
    const open = new Set(['a', 'b']);
    expect(rollSkips({ a: 2, z: 5 }, ['a', 'b', 'c'], ['c'], open)).toEqual({ a: 3, b: 1 });
  });
});

describe('skip', () => {
  it('moves down one, then passes over already-skipped tasks', async () => {
    const { skipCurrent } = await import('./logic');
    let s = skipCurrent(['A', 'B', 'C', 'D'], []);
    expect(s.active).toEqual(['B', 'A', 'C', 'D']);
    s = skipCurrent(s.active, s.skipped);
    expect(s.active[0]).toBe('C'); // not back to A
    s = skipCurrent(s.active, s.skipped);
    expect(s.active[0]).toBe('D');
    s = skipCurrent(s.active, s.skipped); // everything skipped: new round
    expect(s.skipped).toEqual(['D']);
    expect(s.active[1]).toBe('D');
  });
});

describe('pick follows the tag', () => {
  it('adds newly tagged, drops untagged, keeps done and order', async () => {
    const { reconcilePick } = await import('./logic');
    expect(reconcilePick(['a', 'b', 'c'], ['c'], ['b', 'a', 'x'])).toEqual(['a', 'b', 'c', 'x']);
  });
});

describe('time blocks', () => {
  const at = (h: number) => new Date(2026, 11, 11, h, 0, 0);
  const blocks = [
    { id: 'am', start: at(9), end: at(11) },
    { id: 'pm', start: at(13), end: at(15) },
  ];
  const active = ['a', 'b', 'c', 'd'];
  const assigned = { a: 'pm', b: 'am', c: 'am' };

  it('shows the running block', () => {
    expect(blockQueue(active, assigned, blocks, at(10))).toMatchObject({ ids: ['b', 'c'], mode: 'block', block: { id: 'am' } });
  });
  it('shows tasks in no block between blocks, a finished block frees its tasks', () => {
    expect(blockQueue(active, assigned, blocks, at(12))).toMatchObject({ ids: ['b', 'c', 'd'], mode: 'free' });
  });
  it('falls back to the next block when nothing is free', () => {
    expect(blockQueue(['a', 'b'], { a: 'pm', b: 'pm' }, blocks, at(8))).toMatchObject({ ids: ['a', 'b'], mode: 'next', block: { id: 'pm' } });
  });
  it('is everything when no block is used', () => {
    expect(blockQueue(active, {}, blocks, at(10))).toEqual({ ids: active, mode: 'all' });
  });
  it('merges a reordered subset back', () => {
    expect(mergeSubset(['a', 'b', 'c', 'd'], ['c', 'b'])).toEqual(['a', 'c', 'b', 'd']);
  });
  it('writes, replaces and removes the task list in a description', () => {
    const once = withTaskList('Agenda here', ['☐ One']);
    expect(once).toBe('— Intendwtr tasks —\n☐ One\n— end —\n\nAgenda here');
    expect(withTaskList(once, ['✓ One', '☐ Two'])).toBe('— Intendwtr tasks —\n✓ One\n☐ Two\n— end —\n\nAgenda here');
    expect(withTaskList(once, [])).toBe('Agenda here');
    expect(withTaskList(undefined, [])).toBe('');
  });
});

describe('insertIntoPick', () => {
  const pick = ['a', 'b', 'c'];
  it('puts the task at the given place, shifting the rest down', () => {
    expect(insertIntoPick(pick, [], 'n', 1)).toEqual(['n', 'a', 'b', 'c']);
    expect(insertIntoPick(pick, [], 'n', 2)).toEqual(['a', 'n', 'b', 'c']);
    expect(insertIntoPick(pick, [], 'n', 3)).toEqual(['a', 'b', 'n', 'c']);
  });
  it('goes last past the end or without a position', () => {
    expect(insertIntoPick(pick, [], 'n', 4)).toEqual(['a', 'b', 'c', 'n']);
    expect(insertIntoPick(pick, [], 'n', 7)).toEqual(['a', 'b', 'c', 'n']);
    expect(insertIntoPick(pick, [], 'n')).toEqual(['a', 'b', 'c', 'n']);
  });
  it('counts only tasks not done yet', () => {
    expect(insertIntoPick(['a', 'b', 'c'], ['a'], 'n', 1)).toEqual(['a', 'n', 'b', 'c']);
    expect(insertIntoPick(['a', 'b', 'c'], ['a'], 'n', 3)).toEqual(['a', 'b', 'c', 'n']);
  });
});

describe('undo helpers', () => {
  it('restoreOrder puts shared ids back in the old order and keeps newer ones in place', async () => {
    const { restoreOrder } = await import('./logic');
    expect(restoreOrder(['b', 'x', 'a', 'c'], ['a', 'b', 'c'])).toEqual(['a', 'x', 'b', 'c']);
  });
  it('reinsert puts an id back before the next old neighbour still there', async () => {
    const { reinsert } = await import('./logic');
    expect(reinsert(['a', 'x', 'c'], 'b', ['a', 'b', 'c'])).toEqual(['a', 'x', 'b', 'c']);
    expect(reinsert(['a'], 'b', ['a', 'b'])).toEqual(['a', 'b']);
    expect(reinsert(['a', 'b'], 'b', ['b', 'a'])).toEqual(['a', 'b']);
  });
});

describe('calendarOrder', () => {
  const at = (h: number) => new Date(2026, 11, 23, h);
  const blocks = [{ id: 'two', start: at(14), end: at(16) }, { id: 'one', start: at(10), end: at(12) }, { id: 'over', start: at(7), end: at(8) }];
  const order = (pick: string, assigned: Record<string, string>, done: string[] = []) => calendarOrder([...pick], done, assigned, blocks, at(9)).join('');
  it('puts a task in a later block after those in an earlier one', () => {
    expect(order('abc', { a: 'one', c: 'one', b: 'two' })).toBe('acb');
  });
  it('leaves tasks without a block where they are, and keeps the order within a block', () => {
    expect(order('bxcay', { a: 'one', c: 'one', b: 'two' })).toBe('cxaby');
  });
  it('ignores finished tasks, past blocks and events that are gone', () => {
    expect(order('bcda', { a: 'over', b: 'two', c: 'one', d: 'gone' }, ['c'])).toBe('bcda');
  });
});
