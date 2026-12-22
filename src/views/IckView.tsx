// An ick task, one question per screen: what the ick is, what gets better, the
// smallest first step, a reward, and when. Then only that first step, with a
// timer. The goop is the progress bar. Everything is saved as it is typed.
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { advance, back, emptyIck, FEELS, STEP_HINTS, useIcks, type Ick } from '../state/ick';
import { useOverlay } from '../state/overlay';
import { useReviews } from '../state/review';
import { isoDate, planningDay } from '../state/logic';
import { whenLabel } from '../state/dayNames';
import { formatTime } from '../calendar/events';
import { switchTo } from '../backend/windows';
import { okToMarkDone } from '../components/confirmDone';
import { Icon } from '../components/icons';
import { Key } from '../components/WayPrompt';
import { flood, WindowGoop } from '../components/ick/Goop';
import { useReturnFocus } from '../components/useReturnFocus';

const TITLES: Partial<Record<Ick['screen'], string>> = {
  feel: 'What’s the ick?',
  better: 'What gets better once it’s done?',
  step: 'What’s the smallest first step?',
  reward: 'What’s a small reward for after?',
  when: 'Start now?',
};

/** On today's list; added quietly if it wasn't. */
function ensureOnToday(id: string) {
  const s = useStore.getState();
  if (s.day.pick.includes(id)) return;
  s.togglePick(id);
  useStore.setState({ asking: null });
}

const local = (d: Date) => `${isoDate(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Times to offer: later today while there is some day left, tomorrow, and the day after. */
function suggestions(now: Date): string[] {
  const at = (days: number, h: number) => local(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h));
  return [...(now.getHours() < 21 ? [at(0, Math.max(9, now.getHours() + 2))] : []), at(1, 9), at(1, 14), at(2, 9)].slice(0, 3);
}

export function IckView({ taskId }: { taskId: string }) {
  const task = useStore((s) => s.tasks.find((t) => t.id === taskId));
  const online = useStore((s) => s.connection === 'online');
  const stored = useIcks((s) => s.icks[taskId]);
  const ick = stored ?? emptyIck();
  const save = (next: Ick) => useIcks.getState().save(taskId, next);
  const patch = (p: Partial<Ick>) => save({ ...ick, ...p });
  const close = useOverlay((s) => s.close);
  const review = useOverlay((s) => (s.overlay?.kind === 'ick' && s.overlay.over?.kind === 'review' ? s.overlay.over.date : null));
  useReturnFocus();
  const title = task?.title ?? '';
  const next = () => save(advance(ick));

  // Finished or deleted in Mindwtr meanwhile: nothing left to do here.
  useEffect(() => {
    if (online && !task && ick.screen !== 'finale') close();
  }, [online, task, ick.screen, close]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        if (ick.screen === 'finale') finish('later');
        else close();
        return;
      }
      if (ick.screen !== 'feel' || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      const feel = FEELS[Number(e.key) - 1];
      if (feel) {
        e.preventDefault();
        save({ ...advance(ick), feel: feel.id });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const startNow = () => {
    ensureOnToday(taskId);
    save({ ...advance({ ...ick, screen: 'when' }), endsAt: Date.now() + ick.minutes * 60_000, when: undefined });
  };
  const planning = useRef(false);
  const planAt = (when: string) => {
    if (planning.current) return;
    const go = () => {
      save({ ...(useIcks.getState().icks[taskId] ?? ick), when, endsAt: undefined });
      const top = useOverlay.getState().overlay; // closed meanwhile with Esc: leave what's there now
      if (top?.kind === 'ick' && top.taskId === taskId) close();
    };
    if (planningDay(new Date(when)) <= planningDay()) {
      ensureOnToday(taskId);
      return go();
    }
    planning.current = true;
    void useStore.getState().planFor(taskId, when).then((ok) => {
      planning.current = false;
      if (!ok) return;
      if (review) {
        // It has its day now: the review needn't ask about it.
        const { [taskId]: _asked, ...choices } = useReviews.getState().reviews[review]?.choices ?? {};
        useReviews.getState().update(review, { choices });
      }
      go();
    });
  };
  const didIt = () => {
    useStore.getState().tookStep(taskId, ick.step.trim());
    flood(() => save({ ...advance({ ...ick, screen: 'doing' }), endsAt: undefined, when: undefined }), 'off');
  };
  const finish = (how: 'done' | 'on' | 'enough' | 'later') => {
    const s = useStore.getState();
    const leave = () => {
      close();
      useIcks.getState().clear(taskId);
    };
    if (how === 'done') {
      void okToMarkDone(task).then((ok) => {
        if (!ok) return;
        leave();
        void s.complete(taskId);
      });
      return;
    }
    leave();
    if (how === 'enough' && s.day.pick.includes(taskId)) void s.removeFromPick(taskId);
    if (how === 'on') {
      ensureOnToday(taskId);
      const { day, reorder } = useStore.getState();
      if (day.pick[0] !== taskId) void reorder([taskId, ...day.pick.filter((x) => x !== taskId)]);
      if (day.started && !review) void switchTo('strip');
    }
  };

  if (ick.screen === 'finale') {
    return (
      <div className="screen ick-finale" role="dialog" aria-label="First step done">
        <div className="ick-column finale-column">
          <p className="finale-step"><Icon name="check" size={18} weight={2.2} /> {ick.step}</p>
          <div className="finale-reward">
            <Sparkles />
            {ick.reward.trim() ? (
              <h1><Icon name="gift" size={44} weight={1.4} /> <span>{ick.reward}</span></h1>
            ) : (
              <h1><span>First step done</span></h1>
            )}
          </div>
          {ick.better.trim() && <p className="finale-better">{ick.better}</p>}
          <p className="finale-task">{title}</p>
          <div className="finale-choices">
            <button type="button" className="btn-choice" disabled={!online} onClick={() => finish('done')}><Icon name="check" /> Whole task done</button>
            <button type="button" className="btn-choice" autoFocus onClick={() => finish('on')}><Icon name="arrow" /> Keep going</button>
            <button type="button" className="btn-choice" onClick={() => finish('enough')}><Icon name="sun" /> Enough for today</button>
          </div>
        </div>
      </div>
    );
  }

  const canSkip = ick.screen === 'feel' || ick.screen === 'better' || ick.screen === 'reward';
  return (
    <div className="screen ick-view" role="dialog" aria-label={TITLES[ick.screen] ?? 'First step'}>
      <WindowGoop level={1 - ick.cleaned} />
      <div className="ick-column" data-keep-clear>
        <div className="ick-top">
          <span>{title}</span>
          <button type="button" className="ick-close" title="Close, keeps your answers (Esc)" aria-label="Close" onClick={close}><Icon name="close" size={18} /></button>
        </div>
        <div className="ick-screen" key={ick.screen}>
          {ick.screen !== 'doing' && <h1>{TITLES[ick.screen]}</h1>}
          {ick.screen === 'feel' && (
            <div className="ick-feels">
              {FEELS.map((f, i) => (
                <button key={f.id} type="button" className={`ick-option${ick.feel === f.id ? ' on' : ''}`} aria-pressed={ick.feel === f.id} autoFocus={ick.feel ? ick.feel === f.id : i === 0} onClick={() => save({ ...advance(ick), feel: f.id })}>
                  <Key n={i + 1} /> {f.label}
                </button>
              ))}
            </div>
          )}
          {ick.screen === 'better' && <Field value={ick.better} label={TITLES.better!} hint="I can stop thinking about it" onChange={(better) => patch({ better })} onEnter={next} />}
          {ick.screen === 'step' && (
            <>
              <Field value={ick.step} label={TITLES.step!} hint={STEP_HINTS[ick.feel ?? 'none']} below onChange={(step) => patch({ step })} onEnter={() => ick.step.trim() && next()} />
              <div className="ick-minutes">
                <label htmlFor="ick-minutes">About how long</label>
                <button type="button" className="ick-small" aria-label="Shorter" onClick={() => patch({ minutes: Math.max(1, ick.minutes - 1) })}><Icon name="minus" /></button>
                <input id="ick-minutes" type="range" min={1} max={20} value={ick.minutes} aria-valuetext={`${ick.minutes} minutes`} onChange={(e) => patch({ minutes: Number(e.target.value) })} />
                <button type="button" className="ick-small" aria-label="Longer" onClick={() => patch({ minutes: Math.min(20, ick.minutes + 1) })}><Icon name="plus" /></button>
                <strong>{ick.minutes} min</strong>
              </div>
            </>
          )}
          {ick.screen === 'reward' && <Field value={ick.reward} label={TITLES.reward!} hint="Coffee on the balcony" onChange={(reward) => patch({ reward })} onEnter={next} />}
          {ick.screen === 'when' && <When step={ick.step} minutes={ick.minutes} planned={ick.when} online={online} onStart={startNow} onPlan={planAt} />}
          {ick.screen === 'doing' && <Doing ick={ick} onStart={startNow} onDone={didIt} onStop={() => { patch({ endsAt: undefined }); close(); }} />}
        </div>
        {ick.screen !== 'doing' && (
          <div className="ick-foot">
            {ick.screen !== 'feel' && <button type="button" className="ick-quiet" onClick={() => save(back(ick))}><Icon name="back" /> Back</button>}
            <span className="grow" />
            {canSkip && <button type="button" className="ick-quiet" onClick={next}>Skip</button>}
            {(ick.screen === 'better' || ick.screen === 'step' || ick.screen === 'reward') && (
              <button type="button" className="ick-primary" disabled={ick.screen === 'step' && !ick.step.trim()} onClick={next}>Next</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function Field({ value, label, hint, below, onChange, onEnter }: { value: string; label: string; hint: string; below?: boolean; onChange: (v: string) => void; onEnter: () => void }) {
  return (
    <>
      <input
        className="ick-field"
        type="text"
        autoFocus
        aria-label={label}
        placeholder={below ? '' : hint}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); onEnter(); } }}
      />
      {below && <p className="ick-hint">{hint}</p>}
    </>
  );
}

function When({ step, minutes, planned, online, onStart, onPlan }: { step: string; minutes: number; planned?: string; online: boolean; onStart: () => void; onPlan: (when: string) => void }) {
  const [own, setOwn] = useState(planned ?? '');
  const now = new Date();
  const valid = own && !Number.isNaN(Date.parse(own)) && new Date(own) > now;
  return (
    <>
      <button type="button" className="ick-start" autoFocus onClick={onStart}>
        <Icon name="step" size={20} />
        <span>{step}</span>
        <small>{minutes} min</small>
      </button>
      <p className="ick-or">Or pick a time</p>
      <div className="ick-times">
        {suggestions(now).map((w) => (
          <button key={w} type="button" className="ick-option" disabled={!online} onClick={() => onPlan(w)}>
            {whenLabel(w, formatTime)}
          </button>
        ))}
      </div>
      <div className="ick-own">
        <input type="datetime-local" aria-label="Another time" value={own} min={local(now)} onChange={(e) => setOwn(e.target.value)} />
        <button type="button" className="ick-small wide" disabled={!valid || !online} onClick={() => onPlan(own)}>Plan it</button>
      </div>
    </>
  );
}

function Doing({ ick, onStart, onDone, onStop }: { ick: Ick; onStart: () => void; onDone: () => void; onStop: () => void }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const total = ick.minutes * 60_000;
  const left = ick.endsAt ? Math.max(0, ick.endsAt - Date.now()) : total;
  const minutes = Math.ceil(left / 60_000);
  return (
    <div className="ick-doing">
      <h1>{ick.step}</h1>
      <div className="ick-timer" role="progressbar" aria-label="Time" aria-valuemin={0} aria-valuemax={ick.minutes} aria-valuenow={ick.minutes - minutes}>
        <i style={{ width: `${(1 - left / total) * 100}%` }} />
      </div>
      <p className="ick-left">{!ick.endsAt ? `${ick.minutes} min` : left > 0 ? `${minutes} min left` : 'Time’s up. Take longer if you like.'}</p>
      <div className="ick-actions">
        {!ick.endsAt && <button type="button" className="ick-primary big" autoFocus onClick={onStart}><Icon name="step" size={18} /> Start</button>}
        <button type="button" className={ick.endsAt ? 'ick-primary big' : 'ick-option'} autoFocus={Boolean(ick.endsAt)} onClick={onDone}><Icon name="check" size={18} weight={2.2} /> Did it</button>
        <button type="button" className="ick-option" onClick={onStop}>Stop for now</button>
      </div>
    </div>
  );
}

/** A few glints where the goop was. */
function Sparkles() {
  const at = [[-26, -34, 16, 0], [180, -48, 11, 90], [330, -26, 20, 160], [455, 34, 12, 60], [250, 92, 10, 220], [60, 98, 14, 130]];
  return (
    <span className="sparkles" aria-hidden>
      {at.map(([x, y, s, delay]) => (
        <svg key={x} width={s * 2} height={s * 2} viewBox="-10 -10 20 20" style={{ left: x, top: y, animationDelay: `${delay}ms` }}>
          <path d="M0-10C1-2 2-1 10 0 2 1 1 2 0 10-1 2-2 1-10 0-2-1-1-2 0-10Z" />
        </svg>
      ))}
    </span>
  );
}

/** Opens a planned or begun first step: straight to it, with the timer going. */
export function openFirstStep(taskId: string) {
  const { icks, save } = useIcks.getState();
  const ick = icks[taskId];
  if (!ick) return;
  save(taskId, { ...ick, screen: 'doing', cleaned: Math.max(ick.cleaned, 0.76), when: undefined, endsAt: ick.endsAt && ick.endsAt > Date.now() ? ick.endsAt : Date.now() + ick.minutes * 60_000 });
  useOverlay.getState().open({ kind: 'ick', taskId });
}
