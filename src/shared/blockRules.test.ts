import { describe, expect, it } from 'vitest';
import { checkSplit, checkTimes, isOwnBlock } from './blockRules';
import { daysBetween, planningDay, rollSkips } from '../state/logic';

const at = (h: number, m = 0) => new Date(2026, 11, 11, h, m);

describe('work block rules', () => {
  it('end must be after start', () => {
    expect(() => checkTimes(at(9), at(10))).not.toThrow();
    expect(() => checkTimes(at(10), at(10))).toThrow();
    expect(() => checkTimes(at(11), at(10))).toThrow();
  });
  it('split time must be strictly inside the block', () => {
    expect(() => checkSplit(at(9), at(11), at(10))).not.toThrow();
    expect(() => checkSplit(at(9), at(11), at(9))).toThrow();
    expect(() => checkSplit(at(9), at(11), at(11))).toThrow();
    expect(() => checkSplit(at(9), at(11), at(12))).toThrow();
  });
  it('a work block is your own event with no other guests', () => {
    expect(isOwnBlock({})).toBe(true);
    expect(isOwnBlock({ organizer: { self: true }, attendees: [{ self: true }, { resource: true }] })).toBe(true);
    expect(isOwnBlock({ organizer: { self: true }, attendees: [{ self: true }, {}] })).toBe(false);
    expect(isOwnBlock({ organizer: {} })).toBe(false);
  });
});

describe('day rules', () => {
  it('the planning day starts at 04:00', () => {
    expect(planningDay(new Date(2026, 11, 12, 1, 30))).toBe('2026-12-11');
    expect(planningDay(new Date(2026, 11, 12, 4, 0))).toBe('2026-12-12');
  });
  it('counts days between dates, across months', () => {
    expect(daysBetween('2026-11-30', '2026-12-02')).toBe(2);
  });
  it('a day counts once, and a first step taken starts the count over', () => {
    expect(rollSkips({ c: 2 }, ['a', 'b', 'c'], ['b'], new Set(['a', 'b', 'c']), ['c'])).toEqual({ a: 1 });
  });
});
