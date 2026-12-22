// A day to look back on, as an open diary: what got done on the left page, how
// it was and what came of the rest on the right. ‹ › or the arrow keys turn it.
import { useRef } from 'react';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { planningDay } from '../state/logic';
import { dayName, longDate } from '../state/dayNames';
import type { Choice, Review } from '../state/review';
import type { DaySoFar } from '../state/dayReview';
import { DoneLines, ENOUGH } from './DoneLines';
import { Icon } from './icons';

/** Where a task kept for "next" went: the day after, or the later day the review was filled in. */
function wentTo(date: string, closedAt?: string): string {
  const on = closedAt ? planningDay(new Date(closedAt)) : date;
  if (differenceInCalendarDays(parseISO(on), parseISO(date)) <= 1) return 'Next day';
  return dayName(on) === 'today' ? 'Today' : longDate(on);
}

export function DiaryBook({ date, review, day, isToday, earlier, later, onTurn, onEdit, onClose }: {
  date: string;
  review: Review;
  /** What was on the list, for a day that was never closed. */
  day: DaySoFar;
  isToday: boolean;
  earlier?: string;
  later?: string;
  onTurn: (to: string | undefined) => void;
  onEdit: () => void;
  onClose: () => void;
}) {
  const closed = review.closed;
  const { done, steps } = closed ?? day;
  const left: { id: string; title: string; choice?: Choice }[] = closed?.left ?? day.left;
  const where: Record<Choice, string> = { next: isToday ? 'Tomorrow' : wentTo(date, review.closedAt), list: 'Back to the list', someday: 'Someday', waiting: 'Waiting', done: 'Done' };
  const verdict = ENOUGH.find((x) => x.id === review.enough)?.label;
  const at = parseISO(date);
  const page = useRef({ date, way: '' });
  if (page.current.date !== date) page.current = { date, way: date < page.current.date ? 'back' : 'on' };
  const empty = !done.length && !steps.length && !review.also.length;
  return (
    <div className="diary">
      <button type="button" className="icon-button" title="Earlier day (←)" aria-label="Earlier day" aria-disabled={!earlier} onClick={() => onTurn(earlier)}><Icon name="back" /></button>
      <div className="book">
        <div className={`book-pages ${page.current.way}`} key={date}>
          <section className="book-page">
            <h1 className="book-date">
              <span className="book-number">{at.getDate()}</span>
              <span>{at.toLocaleDateString(undefined, { weekday: 'long' })}<small>{at.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</small></span>
            </h1>
            <h2>What got done</h2>
            <ul className="done-lines">
              <DoneLines done={done} steps={steps} times />
              {review.also.map((t, i) => <li key={`a-${i}`}><Icon name="check" weight={2} /> <span>{t}</span></li>)}
              {empty && <li className="muted">Nothing written down</li>}
            </ul>
            <div className="book-ruled" aria-hidden />
          </section>
          <section className="book-page">
            {verdict && <h2 className="book-verdict">{verdict}</h2>}
            {review.note.trim() && <p className="book-note">{review.note.trim()}</p>}
            {left.length > 0 && (
              <>
                <h2>What was left</h2>
                <ul className="done-lines">
                  {left.map((t) => (
                    <li key={t.id}>
                      <span>{t.title}</span>
                      {t.choice && <span className="muted small">{where[t.choice]}{t.choice === 'waiting' && review.waitingOn[t.id] ? `: ${review.waitingOn[t.id]}` : ''}</span>}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {review.forNext.trim() && (
              <>
                <h2>{isToday ? 'Note for tomorrow' : 'Note for the next day'}</h2>
                <p className="book-note">{review.forNext.trim()}</p>
              </>
            )}
            <div className="book-ruled" aria-hidden />
          </section>
        </div>
        <footer className="book-foot">
          <button type="button" className="quiet-button" onClick={onEdit}>{review.closedAt ? 'Edit' : 'Review this day'}</button>
          <button type="button" className="btn btn-primary btn-large" autoFocus onClick={onClose}>Close <kbd>Esc</kbd></button>
        </footer>
      </div>
      <button type="button" className="icon-button" title="Later day (→)" aria-label="Later day" aria-disabled={!later} onClick={() => onTurn(later)}><Icon name="forward" /></button>
    </div>
  );
}
