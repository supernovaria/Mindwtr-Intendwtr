// How a day is called in the review: today, yesterday, or its weekday.
import { addDays, format, parseISO } from 'date-fns';
import { planningDay } from './logic';

export function dayName(date: string, now = new Date()): string {
  const today = planningDay(now);
  if (date === today) return 'today';
  if (date === format(addDays(parseISO(today), -1), 'yyyy-MM-dd')) return 'yesterday';
  return parseISO(date).toLocaleDateString(undefined, { weekday: 'long' });
}

export const longDate = (date: string) => parseISO(date).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

/** A planned start, `YYYY-MM-DDTHH:mm`: "14:30" today, "Wed 09:00" otherwise. */
export function whenLabel(when: string, time: (d: Date) => string, now = new Date()): string {
  const d = parseISO(when);
  return planningDay(d) === planningDay(now) ? time(d) : `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${time(d)}`;
}
