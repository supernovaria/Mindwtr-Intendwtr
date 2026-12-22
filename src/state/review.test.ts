import { describe, expect, it } from 'vitest';
import { advance, back, emptyIck, hasFirstStep, helpsBeside, putAway, stepDone, stepIdeas, toggleStepIdea } from './ick';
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

describe('what helps as a step', () => {
  const picked = { ...emptyIck(), help: ['Gloves on', 'A shower after', 'Window open'], helpOwn: 'Tie my hair back' };
  it('offers only what can be done first, in the words of a step', () => {
    expect(stepIdeas(picked)).toEqual(['Put gloves on', 'Open the window', 'Tie my hair back']);
    expect(stepIdeas({ ...picked, taken: ['Put gloves on'] })).toEqual(['Open the window', 'Tie my hair back']);
  });
  it('goes in front of what was typed, in the order tapped, and comes out again', () => {
    const typed = { ...picked, step: 'Scrub the sink', then: ['Rinse'] };
    const one = { ...typed, ...toggleStepIdea(typed, 'Open the window') };
    const two = { ...one, ...toggleStepIdea(one, 'Put gloves on') };
    expect([two.step, ...two.then]).toEqual(['Open the window', 'Put gloves on', 'Scrub the sink', 'Rinse']);
    expect(toggleStepIdea(two, 'Open the window')).toEqual({ step: 'Put gloves on', then: ['Scrub the sink', 'Rinse'] });
    expect(toggleStepIdea(picked, 'Put gloves on')).toEqual({ step: 'Put gloves on', then: [] });
    expect(toggleStepIdea({ ...picked, step: 'Put gloves on' }, 'Put gloves on')).toEqual({ step: '', then: [] });
  });
  it('is not repeated next to the step it became', () => {
    expect(helpsBeside({ ...picked, step: 'Put gloves on' })).toEqual(['A shower after', 'Window open', 'Tie my hair back']);
  });
});

describe('ick flow', () => {
  it('asks what would help only when there is an ick, and going back never refills the goop', () => {
    expect(advance(emptyIck()).screen).toBe('better');
    expect(back({ ...emptyIck(), screen: 'better' }).screen).toBe('feel');
    const i = advance({ ...emptyIck(), feels: ['boring', 'gross'] });
    expect(i.screen).toBe('help');
    const further = advance(i);
    expect(back(further)).toMatchObject({ screen: 'help', cleaned: further.cleaned });
    expect(advance(back(further)).cleaned).toBe(further.cleaned);
  });
  it('is only fully clean after the first step, and moves on to the next one written down', () => {
    let i = { ...emptyIck(), step: 'Open the letter', then: ['', 'Read it'] };
    while (i.screen !== 'doing') i = advance(i) as typeof i;
    expect(i.cleaned).toBeLessThan(1);
    expect(hasFirstStep(i)).toBe(true);
    const done = stepDone(i);
    expect(done).toMatchObject({ screen: 'finale', cleaned: 1, taken: ['Open the letter'], step: 'Read it', then: [] });
    // Enough for today: the step still to do is kept; with none left, only that it was begun.
    expect(hasFirstStep(putAway(done))).toBe(true);
    expect(putAway(stepDone(done))).toMatchObject({ screen: 'feel', begun: true, step: '' });
  });
});
