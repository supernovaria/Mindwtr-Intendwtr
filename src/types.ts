export type { Area, Project, Task, TaskStatus } from '../vendor/mindwtr-core/src/types';

/** Date picker side panel options (shared with QuickAdd's HighlightedField). */
export interface CalendarPanelSettings {
  when: boolean;
  picks: boolean;
  due: boolean;
}
