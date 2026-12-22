import { describe, expect, it } from 'vitest';
import { advance, back, emptyIck, hasFirstStep } from './ick';
import { emptyReview, handedOver, pastTime, reviewDue, type DayRecord, type Review } from './review';

const rec = (date: string): DayRecord => ({ date, done: [], left: [{ id: 'a', title: 'A' }], steps: [] });
const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m);
const base = { on: true, time: '18:00', days: {}, reviews: {} as Record<string, Review> };
const day = (d: string, done: string[] = []) => ({ date: d, pick: ['a', 'b'], done });

describe('when the review is offered', () => {
  it('counts the time from 04:00, so past midnight is still late', () => {
    expect(pastTime(at(21, 17, 59), '18:00')).toBe(false);
    expect(pastTime(at(22, 0, 30), '18:00')).toBe(true);
  });
  it('today: from the set time, or once everything is done', () => {
    expect(reviewDue({ ...base, now: at(21, 12), day: day('2026-12-21') })).toBeNull();
    expect(reviewDue({ ...base, now: at(21, 18), day: day('2026-12-21') })).toBe('2026-12-21');
    expect(reviewDue({ ...base, now: at(21, 12), day: day('2026-12-21', ['a', 'b']) })).toBe('2026-12-21');
    expect(reviewDue({ ...base, on: false, now: at(21, 18), day: day('2026-12-21') })).toBeNull();
  });
  it('the next morning: yesterday, unless closed, put off, or long ago', () => {
    const morning = { ...base, now: at(22, 9), day: { date: '2026-12-22', pick: [], done: [] } };
    expect(reviewDue({ ...morning, days: { '2026-12-21': rec('2026-12-21') } })).toBe('2026-12-21');
    expect(reviewDue({ ...morning, days: { '2026-12-01': rec('2026-12-01') } })).toBeNull();
    for (const patch of [{ closedAt: 'x' }, { dismissed: true }]) {
      expect(reviewDue({ ...morning, days: { '2026-12-21': rec('2026-12-21') }, reviews: { '2026-12-21': { ...emptyReview('2026-12-21'), ...patch } } })).toBeNull();
    }
  });
  it('hands over the kept tasks and the line, from a closed review only', () => {
    const r: Review = { ...emptyReview('2026-12-21'), choices: { a: 'next', b: 'list' }, forNext: 'Outline first' };
    const closed = { ...r, closedAt: 'x', closed: { done: [], steps: [], left: [], next: ['a'], line: 'Outline first' } };
    expect(handedOver({ [r.date]: r }, {}, '2026-12-22')).toBeNull();
    expect(handedOver({ [r.date]: closed }, {}, '2026-12-22')).toEqual({ from: '2026-12-21', ids: ['a'], line: 'Outline first' });
    expect(handedOver({ [r.date]: closed }, {}, '2026-12-21')).toBeNull();
    // Only to the next day with a list, not every day until another review.
    expect(handedOver({ [r.date]: closed }, { '2026-12-22': rec('2026-12-22') }, '2026-12-23')).toBeNull();
  });
});

describe('ick flow', () => {
  it('goes through the questions, and going back never refills the goop', () => {
    let i = advance(advance(emptyIck()));
    expect(i.screen).toBe('step');
    const { cleaned } = i;
    i = back(i);
    expect(i).toMatchObject({ screen: 'better', cleaned });
    expect(advance(i).cleaned).toBe(cleaned);
  });
  it('is only fully clean after the first step', () => {
    let i = { ...emptyIck(), step: 'Open the letter' };
    for (let n = 0; n < 5; n += 1) i = advance(i) as typeof i;
    expect(i.screen).toBe('doing');
    expect(i.cleaned).toBeLessThan(1);
    expect(hasFirstStep(i)).toBe(true);
    expect(advance(i)).toMatchObject({ screen: 'finale', cleaned: 1 });
  });
});
