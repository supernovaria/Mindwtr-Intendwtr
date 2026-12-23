import { describe, expect, it } from 'vitest';
import { hairlineBands, hairlineTooltip } from './hairline';
import type { CalEvent } from './events';

const at = (h: number, m = 0) => new Date(2026, 11, 20, h, m);
const ev = (id: string, start: Date, end: Date, allDay = false): CalEvent => ({ id, calendarId: 'c', title: id, start, end, allDay, editable: true, takesTasks: true });
const now = at(13, 5);
const fmt = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;

describe('hairlineBands', () => {
  it('draws events at their real length on a 3-hour scale', () => {
    const bands = hairlineBands([ev('call', at(13), at(13, 15)), ev('deep', at(13, 45), at(15, 45))], now);
    expect(bands[0]).toMatchObject({ id: 'call', left: 0, current: true, runsOff: false });
    expect(bands[0].width).toBeCloseTo((10 / 180) * 100);
    expect(bands[1]).toMatchObject({ id: 'deep', current: false, runsOff: false });
    expect(bands[1].left).toBeCloseTo((40 / 180) * 100);
    expect(bands[1].width).toBeCloseTo((120 / 180) * 100);
  });
  it('a long event runs off the right edge', () => {
    const [b] = hairlineBands([ev('workshop', at(12), at(18))], now);
    expect(b).toMatchObject({ left: 0, width: 100, runsOff: true, current: true });
  });
  it('leaves out ended, all-day and too-far events', () => {
    expect(hairlineBands([ev('past', at(11), at(13)), ev('late', at(17), at(18)), ev('day', at(0), at(23, 59), true)], now)).toEqual([]);
  });
});

describe('hairlineTooltip', () => {
  it('names what runs, time left, and the next start', () => {
    const text = hairlineTooltip([ev('Call', at(13), at(13, 15)), ev('Deep work', at(13, 45), at(15, 45))], now, fmt);
    expect(text).toBe('Call · 10 min left (until 13:15)\nNext: Deep work · 13:45–15:45 (in 40 min)');
  });
  it('hours and minutes', () => {
    expect(hairlineTooltip([ev('Workshop', at(12), at(18))], now, fmt)).toBe('Workshop · 4 h 55 min left (until 18:00)');
  });
  it('nothing left', () => {
    expect(hairlineTooltip([], now, fmt)).toBe('No more events today');
  });
});
