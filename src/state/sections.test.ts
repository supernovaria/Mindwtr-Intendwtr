import { describe, expect, it } from 'vitest';
import type { Project, Task } from '../types';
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
    expect(ids(s.overdue)).toEqual(['overdue']);
    expect(ids(s.today).sort()).toEqual(['due-today', 'starts-today']);
    expect(ids(s.reviewDue).sort()).toEqual(['review', 'someday-review']);
    expect(ids(s.next).sort()).toEqual(['plain', 'started-before']);
    expect(ids(s.upcoming)).toEqual(['starts-in-3-days']);
  });

  it('lists every overdue task once, oldest first, whatever its status', () => {
    const late = (id: string, dueDate: string, extra: Partial<Task> = {}) => t(id, { dueDate, ...extra });
    const s = triageSections(
      [
        late('next', '2026-12-11'),
        late('inbox', '2026-12-10', { status: 'inbox' }),
        late('waiting', '2026-12-09T08:00:00', { status: 'waiting', reviewAt: '2026-12-01' }),
        late('someday', '2026-12-08', { status: 'someday' }),
        late('starts-later', '2026-12-07', { startTime: '2026-12-14' }),
        late('starred', '2026-12-06', { isFocusedToday: true }),
        late('second-step', '2026-12-05', { projectId: 'p', order: 1 }),
        late('done', '2026-12-04', { status: 'done' }),
        late('deleted', '2026-12-04', { deletedAt: '2026-12-05T00:00:00Z' }),
        late('earlier-today', '2026-12-12T08:00:00'),
      ],
      [{ id: 'p', title: 'p', status: 'active', color: '#000', isSequential: true, order: 0, tagIds: [], createdAt: '', updatedAt: '' } as unknown as Project],
      now,
    );
    expect(ids(s.overdue)).toEqual(['second-step', 'starred', 'starts-later', 'someday', 'waiting', 'inbox', 'next']);
    expect(ids(s.today)).toEqual(['earlier-today']);
    expect([s.reviewDue, s.next, s.upcoming].flat()).toEqual([]);
  });
});
