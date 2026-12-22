// The day beside the review: what the calendar held, what got checked off
// when, and where the rest goes so far.
import { useEffect, useMemo, useState } from 'react';
import { formatTime, useCalendar, type CalEvent } from '../calendar/events';
import { isoDate } from '../state/logic';
import type { Choice, Review } from '../state/review';
import type { DaySoFar } from '../state/dayReview';
import { Icon } from './icons';

/** Today's events as they are; another day's are fetched once. */
function useEventsOn(date: string): CalEvent[] {
  // By the calendar's own date: until 04:00, the day under review is already yesterday there.
  const isToday = date === isoDate(new Date());
  const today = useCalendar((s) => s.events);
  const provider = useCalendar((s) => s.provider);
  const [other, setOther] = useState<{ date: string; events: CalEvent[] } | null>(null);
  useEffect(() => {
    if (isToday || !provider) return;
    let gone = false;
    // The review works without them, so a failed fetch only leaves this list shorter.
    provider.listDay(date).then((events) => { if (!gone) setOther({ date, events }); }, () => undefined);
    return () => {
      gone = true;
    };
  }, [date, isToday, provider]);
  return isToday ? today : other?.date === date ? other.events : [];
}

export function DayRecordPanel({ date, now, review, withDone, placed, labels }: {
  date: string;
  now: DaySoFar;
  review: Review;
  /** Off on the first step, which lists what got done itself. */
  withDone: boolean;
  placed: { id: string; title: string; choice: Choice }[];
  labels: Record<Choice, string>;
}) {
  const events = useEventsOn(date);
  const lines = useMemo(() => {
    const cal = events.filter((e) => !e.allDay).map((e) => ({ key: e.id, at: e.start.getTime(), time: formatTime(e.start), title: e.title, color: e.color ?? 'var(--primary)', done: false, ick: false }));
    const done = withDone
      ? [
          ...now.done.map((t) => ({ key: t.id, at: t.at ? Date.parse(t.at) : Infinity, time: t.at ? formatTime(new Date(t.at)) : '', title: t.title, color: '', done: true, ick: t.ick !== undefined })),
          ...review.also.map((title, i) => ({ key: `a${i}`, at: Infinity, time: '', title, color: '', done: true, ick: false })),
        ]
      : [];
    return [...cal, ...done].sort((a, b) => (a.at === b.at ? 0 : a.at - b.at));
  }, [events, now.done, review.also, withDone]);
  const allDay = events.filter((e) => e.allDay);
  return (
    <aside className="day-record" aria-label="The day">
      <ul>
        {allDay.map((e) => <li key={e.id}><time /><i className="record-bar" style={{ background: e.color ?? 'var(--primary)' }} /><span className="muted">{e.title}</span></li>)}
        {lines.map((l) => (
          <li key={l.key} className={l.done ? 'done' : ''}>
            <time>{l.time}</time>
            {l.ick ? <span className="ick-dot"><Icon name="check" size={10} weight={3.5} /></span> : l.done ? <Icon name="check" size={13} weight={2.2} /> : <i className="record-bar" style={{ background: l.color }} />}
            <span className={l.done ? '' : 'muted'}>{l.title}</span>
          </li>
        ))}
      </ul>
      {placed.length > 0 && (
        <ul className="record-placed">
          {placed.map((t, i) => (
            <li key={t.id}><time>{placed[i - 1]?.choice === t.choice ? '' : labels[t.choice]}</time><span>{t.title}</span></li>
          ))}
        </ul>
      )}
    </aside>
  );
}
