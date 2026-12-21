import { describe, expect, it } from 'vitest';
import { advance, initialTimer, minutesLeft, progress, reset, sessionsForTask, sessionsToday, setPreset, toggle } from './pomodoro';

const MIN = 60_000;
const t0 = new Date(2026, 11, 14, 9, 0).getTime();

describe('pomodoro timer', () => {
  it('starts, shows whole minutes rounded up, and pauses where it was', () => {
    let s = toggle(initialTimer(), t0, 'task-a');
    expect(s.status).toBe('running');
    expect(minutesLeft(s, t0)).toBe(25);
    expect(minutesLeft(s, t0 + 30_000)).toBe(25);
    expect(minutesLeft(s, t0 + 7 * MIN + 1)).toBe(18);
    s = toggle(s, t0 + 7 * MIN, 'task-a');
    expect(s.status).toBe('paused');
    expect(minutesLeft(s, t0 + 60 * MIN)).toBe(18);
    s = toggle(s, t0 + 60 * MIN);
    expect(s.status).toBe('running');
    expect(minutesLeft(s, t0 + 60 * MIN)).toBe(18);
  });

  it('moves progress in whole-minute steps', () => {
    const s = toggle(initialTimer(), t0);
    expect(progress(s, t0 + 30_000)).toBe(0);
    expect(progress(s, t0 + 5 * MIN)).toBeCloseTo(5 / 25);
  });

  it('counts a finished focus session for its task and today, then waits on a break', () => {
    const running = toggle(initialTimer(), t0, 'task-a');
    expect(advance(running, t0 + 10 * MIN).event).toBeNull();
    const { state, event } = advance(running, t0 + 25 * MIN, 'task-b');
    expect(event).toBe('focus-finished');
    expect(state.phase).toBe('break');
    expect(state.status).toBe('idle');
    expect(minutesLeft(state, t0 + 25 * MIN)).toBe(5);
    expect(sessionsForTask(state, 'task-a')).toBe(1);
    expect(sessionsForTask(state, 'task-b')).toBe(0);
    expect(sessionsToday(state, t0 + 25 * MIN)).toBe(1);
    expect(sessionsToday(state, t0 + 24 * 60 * MIN)).toBe(0);

    const brk = toggle(state, t0 + 26 * MIN, 'task-b');
    expect(brk.taskId).toBeUndefined();
    const after = advance(brk, t0 + 31 * MIN);
    expect(after.event).toBe('break-finished');
    expect(after.state.phase).toBe('focus');
    expect(after.state.status).toBe('idle');
  });

  it('reset and preset change go back to an idle focus session', () => {
    const s = toggle(initialTimer(), t0);
    expect(reset(s)).toMatchObject({ phase: 'focus', status: 'idle', remainingMs: 25 * MIN });
    expect(setPreset(s, 'deep')).toMatchObject({ presetId: 'deep', status: 'idle', remainingMs: 50 * MIN });
  });
});
