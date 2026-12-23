// Keeps today's list in the calendar's order when a work block with tasks in it
// moves, here or in the calendar itself. Assigning a task sorts it right away
// (store.assignBlock). Runs in the triage window only.
import { useEffect } from 'react';
import { calendarOrder } from '../state/logic';
import { useStore } from '../state/store';
import { withoutRecording } from '../state/undo';
import { useCalendar } from './events';

export function useCalendarOrder() {
  useEffect(() => {
    let known = new Map(useCalendar.getState().events.map((e) => [e.id, e.start.getTime()]));
    return useCalendar.subscribe(({ events }, before) => {
      if (events === before.events) return;
      const { day, reorder } = useStore.getState();
      const moved = events.some((e) => known.has(e.id) && known.get(e.id) !== e.start.getTime());
      known = new Map(events.map((e) => [e.id, e.start.getTime()]));
      if (!moved) return;
      const pick = calendarOrder(day.pick, day.done, day.blocks ?? {}, events, new Date());
      if (pick.join() !== day.pick.join()) void withoutRecording(() => reorder(pick));
    });
  }, []);
}
