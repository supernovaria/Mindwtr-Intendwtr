// The taskbar bar's calendar hairline: a clock, not a progress bar. Its left
// end is now, its right end WINDOW_MIN minutes ahead; every event is drawn at
// its real length on that scale, so bands slide right to left and an event is
// over once its band has left the left edge.
import type { CalEvent } from './events';

export const WINDOW_MIN = 180;

export interface Band {
  id: string;
  /** Percent of the line's width. */
  left: number;
  width: number;
  color?: string;
  /** Running now (full strength); else still to come (paler). */
  current: boolean;
  /** Ends beyond the window: fades out at the right edge. */
  runsOff: boolean;
}

const MIN = 60_000;

export function hairlineBands(events: CalEvent[], now: Date, windowMin = WINDOW_MIN): Band[] {
  const t = now.getTime();
  const end = t + windowMin * MIN;
  return events
    .filter((e) => !e.allDay && e.end.getTime() > t && e.start.getTime() < end)
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .map((e) => {
      const from = Math.max(e.start.getTime(), t);
      const to = Math.min(e.end.getTime(), end);
      return {
        id: e.id,
        left: ((from - t) / (windowMin * MIN)) * 100,
        width: ((to - from) / (windowMin * MIN)) * 100,
        color: e.color,
        current: e.start.getTime() <= t,
        runsOff: e.end.getTime() > end,
      };
    });
}

function duration(ms: number): string {
  const total = Math.max(1, Math.round(ms / MIN));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? (m ? `${h} h ${m} min` : `${h} h`) : `${m} min`;
}

/** Hover text: what's running and how long it has left, then what comes next. */
export function hairlineTooltip(events: CalEvent[], now: Date, time: (d: Date) => string): string {
  const t = now.getTime();
  const timed = events.filter((e) => !e.allDay).sort((a, b) => a.start.getTime() - b.start.getTime());
  const lines = timed
    .filter((e) => e.start.getTime() <= t && e.end.getTime() > t)
    .map((e) => `${e.title} · ${duration(e.end.getTime() - t)} left (until ${time(e.end)})`);
  const next = timed.find((e) => e.start.getTime() > t);
  if (next) lines.push(`Next: ${next.title} · ${time(next.start)}–${time(next.end)} (in ${duration(next.start.getTime() - t)})`);
  return lines.length ? lines.join('\n') : 'No more events today';
}
