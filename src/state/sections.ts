// Triage uses Mindwtr's own Focus sections (Today, Review Due, Next Actions,
// Upcoming), computed by Mindwtr's code, so the lists and counts match the app.
import { buildFocusPools, deriveFocusTaskLists } from '../../vendor/mindwtr-core/src/focus-sections';
import type { Project, Task } from '../types';

/** The statuses Mindwtr's Focus view starts from. */
const FOCUS_STATUSES = new Set<Task['status']>(['inbox', 'next', 'waiting', 'someday']);

export type SectionKey = 'today' | 'reviewDue' | 'next' | 'upcoming';

export const SECTION_TITLES: Record<SectionKey, string> = {
  today: 'Today',
  reviewDue: 'Review Due',
  next: 'Next Actions',
  upcoming: 'Upcoming',
};

export type TriageSections = Record<SectionKey, Task[]>;

/** Starred tasks are left out here, as in Mindwtr (they have their own list). */
export function triageSections(tasks: Task[], projects: Project[], now: Date = new Date()): TriageSections {
  const visible = tasks.filter((t) => !t.deletedAt && FOCUS_STATUSES.has(t.status));
  const pools = buildFocusPools({ tasks: visible, visibleTasks: visible, projects, criteria: undefined, now });
  // Project sections only matter for sequential projects; Intendwtr doesn't load them.
  const lists = deriveFocusTaskLists(pools, { now, projects, sections: [], sortBy: 'default', prioritiesEnabled: true });
  return { today: lists.schedule, reviewDue: lists.reviewDue, next: lists.nextActions, upcoming: lists.upcoming };
}
