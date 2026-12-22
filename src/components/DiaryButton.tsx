// The way into the review of the day: a diary icon with a dot when a day is
// waiting, and a one-line offer that can be put away.
import { useEffect, useState } from 'react';
import { layoutNow } from '../backend/windows';
import { useStore } from '../state/store';
import { useSettings } from '../state/settings';
import { reviewDue, useReviews } from '../state/review';
import { useOverlay } from '../state/overlay';
import { dayName } from '../state/dayNames';
import { Icon } from './icons';

/** The day waiting to be reviewed, or null. */
export function useReviewDue(): string | null {
  const on = useSettings((s) => s.review);
  const time = useSettings((s) => s.reviewTime);
  const day = useStore((s) => s.day);
  const days = useReviews((s) => s.days);
  const reviews = useReviews((s) => s.reviews);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(id);
  }, []);
  return reviewDue({ now: new Date(), on, time, day, days, reviews });
}

const reviewLabel = (date: string) => {
  const name = dayName(date);
  return name === 'today' ? 'Review the day' : `Review ${name}`;
};
export const openReview = (date: string) => useOverlay.getState().open({ kind: 'review', date });

export function DiaryButton({ onlyWhenDue = false }: { onlyWhenDue?: boolean }) {
  const due = useReviewDue();
  const on = useSettings((s) => s.review);
  const today = useStore((s) => s.day.date);
  const open = useOverlay((s) => s.overlay?.kind === 'review') && layoutNow() === 'triage';
  const close = useOverlay((s) => s.close);
  if (!on || (onlyWhenDue && !due)) return null;
  const label = due ? reviewLabel(due) : 'Diary';
  return (
    <button
      type="button"
      className={`icon-button diary-button${open ? ' on' : ''}`}
      title={open ? 'Close the diary (Esc)' : due ? label : 'Diary: review the day, or look back'}
      aria-label={label}
      aria-pressed={open}
      onClick={() => (open ? close() : openReview(due ?? today))}
    >
      <Icon name="diary" />
      {due && !open && <span className="due-dot" />}
    </button>
  );
}

/** One quiet line; nothing waits for it. */
export function ReviewOffer({ due }: { due: string }) {
  return (
    <div className="review-offer">
      <button type="button" className="review-offer-open" onClick={() => openReview(due)}><Icon name="diary" /> {reviewLabel(due)}</button>
      <button type="button" className="icon-button small" title="Not now" aria-label="Not now" onClick={() => useReviews.getState().update(due, { dismissed: true })}><Icon name="close" size={13} /></button>
    </div>
  );
}
