import { describe, expect, it } from 'vitest';
import type { Task } from '../types';
import { triageSections } from './sections';

const t = (id: string, extra: Partial<Task> = {}): Task =>
  ({ id, title: id, status: 'next', tags: [], contexts: [], createdAt: '2026-12-01T00:00:00Z', updatedAt: '', ...extra }) as Task;

describe('triage sections (Mindwtr Focus rules)', () => {
  const now = new Date(2026, 11, 12, 10, 0);
  const ids = (list: Task[]) => list.map((x) => x.id);

  it('sorts tasks into Today, Review Due, Next Actions and Upcoming', () => {
    const s = triageSections(
      [
        t('due-today', { dueDate: '2026-12-12' }),
        t('overdue', { dueDate: '2026-12-10' }),
        t('starts-today', { startTime: '2026-12-12' }),
        t('plain'),
        t('started-before', { startTime: '2026-12-01' }),
        t('review', { status: 'waiting', reviewAt: '2026-12-11' }),
        t('someday-review', { status: 'someday', reviewAt: '2026-12-12' }),
        t('starts-in-3-days', { startTime: '2026-12-15' }),
        t('starred', { dueDate: '2026-12-12', isFocusedToday: true }),
        t('finished', { status: 'done', dueDate: '2026-12-12' }),
      ],
      [],
      now,
    );
    expect(ids(s.today).sort()).toEqual(['due-today', 'overdue', 'starts-today']);
    expect(ids(s.reviewDue).sort()).toEqual(['review', 'someday-review']);
    expect(ids(s.next).sort()).toEqual(['plain', 'started-before']);
    expect(ids(s.upcoming)).toEqual(['starts-in-3-days']);
  });
});
