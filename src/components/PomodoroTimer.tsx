// Pomodoro in the focus strip: a panel (ring, minutes, presets) and, in
// taskbar mode, the minutes and a progress edge on the bar. Click the number to
// pause or go on; paused shows a pulsing "Paused" and hides the progress edge.
import { useEffect, useState } from 'react';
import { PRESETS, minutesLeft, progress, sessionsForTask, sessionsToday, usePomodoro, type TimerEvent } from '../state/pomodoro';

const TICK_MS = 5_000;
const RING_R = 22;
const RING_C = 2 * Math.PI * RING_R;

/** Re-render every few seconds and end the phase when its time is up. Mount once (in the strip). */
export function usePomodoroClock(currentTaskId: string | undefined): number {
  const tick = usePomodoro((s) => s.tick);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const run = () => {
      setNow(Date.now());
      const event = tick(currentTaskId);
      if (event) notify(event);
    };
    run();
    const id = setInterval(run, TICK_MS);
    return () => clearInterval(id);
  }, [tick, currentTaskId]);
  return now;
}

function notify(event: TimerEvent) {
  const text = event === 'focus-finished' ? 'Focus session done. Take a short break.' : 'Break over. Ready for the next focus session.';
  try {
    if (typeof Notification === 'undefined') return;
    if (Notification.permission === 'granted') new Notification('Pomodoro', { body: text, silent: false });
    else if (Notification.permission !== 'denied') void Notification.requestPermission().then((p) => p === 'granted' && new Notification('Pomodoro', { body: text }));
  } catch {
    // no notifications here; the panel still shows the new phase
  }
}

export function PomodoroPanel({ now: tickedAt, taskId }: { now: number; taskId?: string }) {
  const now = Math.max(tickedAt, Date.now());
  const timer = usePomodoro((s) => s.timer);
  const toggle = usePomodoro((s) => s.toggle);
  const reset = usePomodoro((s) => s.reset);
  const setPreset = usePomodoro((s) => s.setPreset);
  const minutes = minutesLeft(timer, now);
  const paused = timer.status === 'paused';
  const isBreak = timer.phase === 'break';
  const today = sessionsToday(timer, now);
  const onTask = sessionsForTask(timer, taskId);
  const phaseLabel = isBreak ? 'Break' : 'Focus';
  const hint = timer.status === 'idle' ? `${phaseLabel} · click to start` : `${phaseLabel} · ${today} today${onTask ? ` · ${onTask} on this task` : ''}`;
  const numberTitle = timer.status === 'running' ? 'Pause' : timer.status === 'paused' ? 'Go on' : `Start ${phaseLabel.toLowerCase()}`;

  return (
    <div className={`pomo${isBreak ? ' break' : ''}${paused ? ' paused' : ''}`}>
      <div className="pomo-main">
        <svg className="pomo-ring" width="52" height="52" viewBox="0 0 52 52" aria-hidden>
          <circle cx="26" cy="26" r={RING_R} className="pomo-ring-track" />
          <circle cx="26" cy="26" r={RING_R} className="pomo-ring-fill" strokeDasharray={RING_C} strokeDashoffset={RING_C * (1 - progress(timer, now))} transform="rotate(-90 26 26)" />
        </svg>
        <div className="pomo-text">
          <button className="pomo-number" title={numberTitle} onClick={() => toggle(taskId)}>
            {paused ? <span className="pomo-paused">Paused</span> : <><span className="pomo-min">{minutes}</span> <span className="pomo-unit">min{timer.status === 'running' ? ' left' : ''}</span></>}
          </button>
          <span className="pomo-hint">{hint}</span>
        </div>
        {timer.status !== 'idle' || isBreak ? (
          <button className="icon-button small" title="Reset to a new focus session" aria-label="Reset timer" onClick={reset}>↺</button>
        ) : null}
      </div>
      <div className="pomo-presets">
        {PRESETS.map((p) => (
          <button key={p.id} className={`pomo-preset${p.id === timer.presetId ? ' on' : ''}`} aria-pressed={p.id === timer.presetId} title={`${p.focusMinutes} min focus, ${p.breakMinutes} min break`} onClick={() => setPreset(p.id)}>
            {p.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Taskbar bar: minutes (or a pulsing Paused) to click, while a timer is going. */
export function BarTimer({ now: tickedAt, taskId }: { now: number; taskId?: string }) {
  const now = Math.max(tickedAt, Date.now());
  const timer = usePomodoro((s) => s.timer);
  const toggle = usePomodoro((s) => s.toggle);
  if (timer.status === 'idle') return null;
  const paused = timer.status === 'paused';
  return (
    <button className={`bar-timer${timer.phase === 'break' ? ' break' : ''}`} title={paused ? 'Go on' : 'Pause'} onClick={() => toggle(taskId)}>
      {paused ? <span className="pomo-paused">Paused</span> : `${minutesLeft(timer, now)} min`}
    </button>
  );
}

/** Taskbar bar: progress along its bottom edge; hidden while paused or idle. */
export function BarProgress({ now: tickedAt }: { now: number }) {
  const now = Math.max(tickedAt, Date.now());
  const timer = usePomodoro((s) => s.timer);
  if (timer.status !== 'running') return null;
  return (
    <div className={`bar-progress${timer.phase === 'break' ? ' break' : ''}`} aria-hidden>
      <div style={{ width: `${progress(timer, now) * 100}%` }} />
    </div>
  );
}
