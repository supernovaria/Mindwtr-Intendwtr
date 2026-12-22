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

const notNow = (due: string) => useReviews.getState().update(due, { dismissed: true });

/** `small`: no room for the word (the strip's title bar). */
export function DiaryButton({ onlyWhenDue = false, small = false }: { onlyWhenDue?: boolean; small?: boolean }) {
  const due = useReviewDue();
  const on = useSettings((s) => s.review);
  const today = useStore((s) => s.day.date);
  const open = useOverlay((s) => s.overlay?.kind === 'review') && layoutNow() === 'triage';
  const close = useOverlay((s) => s.close);
  if (!on || (onlyWhenDue && !due)) return null;
  if (due && !open && !small) return <ReviewOffer due={due} />;
  const label = due ? reviewLabel(due) : 'Diary';
  return (
    <button
      type="button"
      className={`icon-button diary-button${open || due ? ' on' : ''}`}
      title={open ? 'Close the diary (Esc)' : due ? label : 'Diary: review the day, or look back'}
      aria-label={label}
      aria-pressed={open}
      onClick={() => (open ? close() : openReview(due ?? today))}
    >
      <Icon name="diary" />
    </button>
  );
}

/** Time to write: blue, wider, and easy to put away. Nothing waits for it. */
export function ReviewOffer({ due }: { due: string }) {
  return (
    <span className="review-offer">
      <button type="button" className="review-offer-open" title={reviewLabel(due)} onClick={() => openReview(due)}><Icon name="diary" /><Icon name="pen" size={14} /> Review</button>
      <button type="button" className="review-offer-close" title="Not now" aria-label="Not now" onClick={() => notNow(due)}><Icon name="close" size={12} /></button>
    </span>
  );
}
