import { describe, expect, it } from 'vitest';
import { findBlockToken, numberedBlocks } from './blockKeys';
import type { CalEvent } from './events';

const at = (h: number) => new Date(2026, 11, 20, h);
const ev = (id: string, h: number, takesTasks = true, allDay = false): CalEvent => ({ id, calendarId: 'c', title: id, start: at(h), end: at(h + 1), allDay, takesTasks, editable: false });

describe('numberedBlocks', () => {
  it('numbers work blocks still to come, in time order', () => {
    const list = [ev('late', 15), ev('meeting', 11, false), ev('past', 8), ev('soon', 10), ev('allday', 0, true, true)];
    expect(numberedBlocks(list, at(9)).map((e) => e.id)).toEqual(['soon', 'late']);
  });
  it('keeps the block running now', () => {
    expect(numberedBlocks([ev('now', 9)], new Date(2026, 11, 20, 9, 30)).map((e) => e.id)).toEqual(['now']);
  });
});

describe('findBlockToken', () => {
  it('finds >N and blanks it out', () => {
    const t = findBlockToken('Write intro >2 @home');
    expect(t?.num).toBe(2);
    expect(t?.text).toBe('Write intro    @home');
    expect(t && [t.start, t.end]).toEqual([12, 14]);
  });
  it('works at the start and with two digits', () => {
    expect(findBlockToken('>12 Call')?.num).toBe(12);
  });
  it('ignores > inside words or without a number', () => {
    expect(findBlockToken('a>2 b')).toBeNull();
    expect(findBlockToken('cost > 2')).toBeNull();
    expect(findBlockToken('x >2b')).toBeNull();
  });
  it('the last token wins', () => {
    expect(findBlockToken('a >1 b >3')?.num).toBe(3);
  });
});
