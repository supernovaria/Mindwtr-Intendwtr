// Triage uses Mindwtr's own Focus sections (Today, Review Due, Next Actions,
// Upcoming), computed by Mindwtr's code. Overdue is Intendwtr's own: Mindwtr
// spreads those tasks over its sections and leaves some out.
import { buildFocusPools, deriveFocusTaskLists } from '../../vendor/mindwtr-core/src/focus-sections';
import type { Project, Task } from '../types';
import { dueBucket, isoDate, localDay } from './logic';

/** The statuses Mindwtr's Focus view starts from. */
const FOCUS_STATUSES = new Set<Task['status']>(['inbox', 'next', 'waiting', 'someday']);

export type SectionKey = 'overdue' | 'today' | 'reviewDue' | 'next' | 'upcoming';

export const SECTION_TITLES: Record<SectionKey, string> = {
  overdue: 'Overdue',
  today: 'Today',
  reviewDue: 'Review Due',
  next: 'Next Actions',
  upcoming: 'Upcoming',
};

export type TriageSections = Record<SectionKey, Task[]>;

/**
 * Overdue holds every open task whose due day is past, whatever its status or
 * start date, starred ones included; the other sections leave those out. Starred
 * tasks are left out of Mindwtr's sections, as there (they have their own list).
 */
export function triageSections(tasks: Task[], projects: Project[], now: Date = new Date()): TriageSections {
  const visible = tasks.filter((t) => !t.deletedAt && FOCUS_STATUSES.has(t.status));
  const pools = buildFocusPools({ tasks: visible, visibleTasks: visible, projects, criteria: undefined, now });
  // Project sections only matter for sequential projects; Intendwtr doesn't load them.
  const lists = deriveFocusTaskLists(pools, { now, projects, sections: [], sortBy: 'default', prioritiesEnabled: true });
  const today = isoDate(now);
  const isOverdue = (t: Task) => dueBucket(t, today) === 'overdue';
  const rest = (list: Task[]) => list.filter((t) => !isOverdue(t));
  return {
    overdue: visible.filter(isOverdue).sort((a, b) => (localDay(a.dueDate) ?? '').localeCompare(localDay(b.dueDate) ?? '')),
    today: rest(lists.schedule),
    reviewDue: rest(lists.reviewDue),
    next: rest(lists.nextActions),
    upcoming: rest(lists.upcoming),
  };
}
