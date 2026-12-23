// Keeps today's list in the calendar's order when a work block with tasks in it
// moves, here or in the calendar itself, also while Intendwtr was closed.
// Assigning a task sorts it right away (store.assignBlock). Runs in the triage
// window only.
import { useEffect } from 'react';
import { calendarOrder } from '../state/logic';
import { useStore } from '../state/store';
import { withoutRecording } from '../state/undo';
import { useCalendar, type CalEvent } from './events';

const KEY = 'intendwtr.blockStarts';

type Starts = Record<string, number>;

function known(): Starts {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? '{}') as Starts | null) ?? {};
  } catch {
    return {};
  }
}

/** Sorts the list if one of its blocks starts at another time than when last seen. */
export function followCalendar(events: CalEvent[]): void {
  if (!events.length) return; // not loaded yet, or signed out: keep what we know
  const before = known();
  localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(events.map((e) => [e.id, e.start.getTime()]))));
  const { day, reorder } = useStore.getState();
  const used = new Set(Object.values(day.blocks ?? {}));
  if (!events.some((e) => used.has(e.id) && before[e.id] !== undefined && before[e.id] !== e.start.getTime())) return;
  const pick = calendarOrder(day.pick, day.done, day.blocks ?? {}, events, new Date());
  if (pick.join() !== day.pick.join()) void withoutRecording(() => reorder(pick));
}

export function useCalendarOrder() {
  useEffect(() => {
    followCalendar(useCalendar.getState().events);
    return useCalendar.subscribe(({ events }, before) => {
      if (events !== before.events) followCalendar(events);
    });
  }, []);
}
