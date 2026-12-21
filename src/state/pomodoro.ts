// Pomodoro timer for the focus strip. Mindwtr's own timer lives only inside its
// app window (no Local API endpoint, no deep link), so this is a separate timer
// built on Mindwtr's presets and session-count helpers. Local to this machine
// (localStorage). The clock runs on wall time (endsAt), so sleep or a reload
// doesn't drift it; the strip shows whole minutes only.
import { create } from 'zustand';
import {
  POMODORO_PRESETS,
  getPomodoroFocusSessionsCompletedToday,
  getPomodoroPhaseSeconds,
  recordPomodoroFocusSessions,
  sanitizePomodoroSessionHistory,
  type PomodoroPhase,
  type PomodoroPreset,
  type PomodoroSessionHistory,
} from '../../vendor/mindwtr-core/src/pomodoro';

export type PresetId = 'quick' | 'classic' | 'deep';
export type TimerStatus = 'idle' | 'running' | 'paused';

export interface TimerState {
  phase: PomodoroPhase;
  presetId: PresetId;
  status: TimerStatus;
  /** While running: when the phase ends (ms since epoch). */
  endsAt: number | null;
  /** While idle or paused: what is left (ms). */
  remainingMs: number;
  /** The task the running focus session counts for. */
  taskId?: string;
  history: PomodoroSessionHistory;
}

export type TimerEvent = 'focus-finished' | 'break-finished';

export const PRESETS = POMODORO_PRESETS.filter((p): p is PomodoroPreset & { id: PresetId } => p.id !== 'custom');

function preset(id: PresetId) {
  return PRESETS.find((p) => p.id === id) ?? PRESETS[1];
}

export function phaseMs(phase: PomodoroPhase, presetId: PresetId): number {
  return getPomodoroPhaseSeconds(phase, preset(presetId)) * 1000;
}

export function initialTimer(presetId: PresetId = 'classic'): TimerState {
  return {
    phase: 'focus',
    presetId,
    status: 'idle',
    endsAt: null,
    remainingMs: phaseMs('focus', presetId),
    history: sanitizePomodoroSessionHistory(undefined),
  };
}

export function remainingMs(s: TimerState, now: number): number {
  const left = s.status === 'running' && s.endsAt !== null ? s.endsAt - now : s.remainingMs;
  return Math.min(phaseMs(s.phase, s.presetId), Math.max(0, left));
}

/** Whole minutes left, rounded up: "1 min" until it ends. */
export function minutesLeft(s: TimerState, now: number): number {
  return Math.ceil(remainingMs(s, now) / 60_000);
}

/** 0..1, moving in whole-minute steps to match the number. */
export function progress(s: TimerState, now: number): number {
  const totalMin = phaseMs(s.phase, s.presetId) / 60_000;
  return Math.min(1, Math.max(0, (totalMin - minutesLeft(s, now)) / totalMin));
}

export function sessionsToday(s: TimerState, now = Date.now()): number {
  return getPomodoroFocusSessionsCompletedToday(s.history, dayKey(now));
}

export function sessionsForTask(s: TimerState, taskId: string | undefined): number {
  return taskId ? s.history.completedFocusSessionsByTaskId[taskId] ?? 0 : 0;
}

/** Click on the number: idle starts, running pauses, paused resumes. */
export function toggle(s: TimerState, now: number, taskId?: string): TimerState {
  if (s.status === 'running') return { ...s, status: 'paused', endsAt: null, remainingMs: remainingMs(s, now) };
  return {
    ...s,
    status: 'running',
    endsAt: now + s.remainingMs,
    taskId: s.phase === 'focus' ? s.taskId ?? taskId : undefined,
  };
}

/** Back to a fresh focus session, not running. */
export function reset(s: TimerState): TimerState {
  return { ...s, phase: 'focus', status: 'idle', endsAt: null, remainingMs: phaseMs('focus', s.presetId), taskId: undefined };
}

export function setPreset(s: TimerState, presetId: PresetId): TimerState {
  return reset({ ...s, presetId });
}

/**
 * Ends the phase once its time is up. Like Mindwtr's defaults, the next phase
 * waits for a click (no auto-start). A finished focus session is counted for
 * its task and for today.
 */
export function advance(s: TimerState, now: number, currentTaskId?: string): { state: TimerState; event: TimerEvent | null } {
  if (s.status !== 'running' || remainingMs(s, now) > 0) return { state: s, event: null };
  if (s.phase === 'focus') {
    const history = recordPomodoroFocusSessions(s.history, s.taskId ?? currentTaskId, 1, dayKey(now));
    return {
      state: { ...s, phase: 'break', status: 'idle', endsAt: null, remainingMs: phaseMs('break', s.presetId), taskId: undefined, history },
      event: 'focus-finished',
    };
  }
  return {
    state: { ...s, phase: 'focus', status: 'idle', endsAt: null, remainingMs: phaseMs('focus', s.presetId), taskId: undefined },
    event: 'break-finished',
  };
}

function dayKey(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// ---- store ----

const KEY = 'intendwtr.pomodoro';

function load(): TimerState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return initialTimer();
    const saved = JSON.parse(raw) as Partial<TimerState>;
    const base = initialTimer(PRESETS.some((p) => p.id === saved.presetId) ? saved.presetId : 'classic');
    return { ...base, ...saved, history: sanitizePomodoroSessionHistory(saved.history) };
  } catch {
    return initialTimer();
  }
}

interface TimerStore {
  timer: TimerState;
  toggle: (taskId?: string) => void;
  reset: () => void;
  setPreset: (id: PresetId) => void;
  /** Called every few seconds by the strip; returns the phase that just ended, if any. */
  tick: (currentTaskId?: string) => TimerEvent | null;
}

export const usePomodoro = create<TimerStore>((set, get) => {
  const save = (timer: TimerState) => {
    localStorage.setItem(KEY, JSON.stringify(timer));
    set({ timer });
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key === KEY) set({ timer: load() });
    });
  }
  return {
    timer: load(),
    toggle: (taskId) => save(toggle(get().timer, Date.now(), taskId)),
    reset: () => save(reset(get().timer)),
    setPreset: (id) => save(setPreset(get().timer, id)),
    tick(currentTaskId) {
      const { state, event } = advance(get().timer, Date.now(), currentTaskId);
      if (event) save(state);
      return event;
    },
  };
});
