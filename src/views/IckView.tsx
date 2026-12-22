// An ick task, one question per screen: what the ick is and what would help
// with that, what gets better, the smallest first step (and more, if you like),
// a reward, and starting. Then only that step, with a timer. The goop is the
// progress bar. Everything is saved as it is typed.
import { useEffect, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { useSettings } from '../state/settings';
import { advance, back, CLEANED, emptyIck, FEELS, HELPS, helpsBeside, helpsOf, putAway, STEP_HINTS, stepDone, stepIdeas, toggleStepIdea, useIcks, type Feel, type Ick } from '../state/ick';
import { useOverlay } from '../state/overlay';
import { useReviews } from '../state/review';
import { isoDate, planningDay } from '../state/logic';
import { whenLabel } from '../state/dayNames';
import { formatTime } from '../calendar/events';
import { switchTo } from '../backend/windows';
import { okToMarkDone } from '../components/confirmDone';
import { Icon } from '../components/icons';
import { Key } from '../components/WayPrompt';
import { WindowGoop } from '../components/ick/Goop';
import { Badge, Burst, cheer, CleanSparkles } from '../components/ick/Cheer';
import { calmMotion } from '../components/ick/motion';
import { useReturnFocus } from '../components/useReturnFocus';

const TITLES: Partial<Record<Ick['screen'], string>> = {
  feel: 'What’s the ick?',
  better: 'What gets better once it’s done?',
  step: 'What’s the smallest first step?',
  reward: 'What’s a small reward for after?',
  next: 'What’s the next small step?',
};
const titleOf = (ick: Ick) =>
  ick.screen === 'help' ? (ick.feels.length === 1 ? HELPS[ick.feels[0]].title : 'What would make it easier?') : ick.screen === 'when' ? ick.step : TITLES[ick.screen];

/** On today's list; added quietly if it wasn't. */
function ensureOnToday(id: string) {
  const s = useStore.getState();
  if (s.day.pick.includes(id)) return;
  s.togglePick(id);
  useStore.setState({ asking: null });
}

const local = (d: Date) => `${isoDate(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

/** Later today, while there is some day left. Another day is there too, but not offered. */
function laterToday(now: Date): string[] {
  const at = (h: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate(), h);
  return [1, 2, 4].map((n) => now.getHours() + 1 + n).filter((h) => h <= 22 && now.getHours() >= 4).map((h) => local(at(h)));
}

export function IckView({ taskId }: { taskId: string }) {
  const task = useStore((s) => s.tasks.find((t) => t.id === taskId));
  const online = useStore((s) => s.connection === 'online');
  const stored = useIcks((s) => s.icks[taskId]);
  const ick = stored ?? emptyIck();
  const save = (next: Ick) => useIcks.getState().save(taskId, next);
  const patch = (p: Partial<Ick>) => save({ ...ick, ...p });
  const close = useOverlay((s) => s.close);
  const look = useSettings((s) => s.goop);
  const review = useOverlay((s) => (s.overlay?.kind === 'ick' && s.overlay.over?.kind === 'review' ? s.overlay.over.date : null));
  useReturnFocus();
  const title = task?.title ?? '';
  const next = () => save(advance(tidy(ick)));

  // Finished or deleted in Mindwtr meanwhile: nothing left to do here.
  useEffect(() => {
    if (online && !task && ick.screen !== 'finale') close();
  }, [online, task, ick.screen, close]);

  useEffect(() => {
    // Enter held a little long presses one button, not the next screen's too.
    const onHeld = (e: KeyboardEvent) => {
      if (e.repeat && (e.key === 'Enter' || e.key === ' ') && e.target instanceof HTMLButtonElement) e.preventDefault();
    };
    window.addEventListener('keydown', onHeld, true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        if (ick.screen === 'finale') finish('later');
        else close();
        return;
      }
      if ((ick.screen !== 'feel' && ick.screen !== 'help') || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'Enter' && (e.target as HTMLElement).matches?.('.ick-option')) {
        // Space picks; Enter goes on.
        e.preventDefault();
        next();
        return;
      }
      const option = document.querySelector<HTMLButtonElement>(`.ick-option[data-n="${e.key}"]`);
      if (option) {
        e.preventDefault();
        option.click();
        option.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onHeld, true);
      window.removeEventListener('keydown', onKey);
    };
  });

  // A second press meant for the last screen's button shouldn't answer this one.
  const arrived = useRef(0);
  useEffect(() => {
    arrived.current = performance.now();
  }, [ick.screen]);
  const tooSoon = () => performance.now() - arrived.current < 450;

  /** Just that step, with the timer going. */
  const start = (from: Ick) => {
    ensureOnToday(taskId);
    save({ ...from, screen: 'doing', endsAt: Date.now() + from.minutes * 60_000, when: undefined });
  };
  const startNow = () => !tooSoon() && start(advance({ ...ick, screen: 'when' }));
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
    if (tooSoon()) return;
    useStore.getState().tookStep(taskId, ick.step.trim());
    save(stepDone(ick));
  };
  const finishing = useRef(false);
  /** `top`: no step, the task just goes to the top of today. */
  const finish = (how: 'done' | 'on' | 'top' | 'enough' | 'later') => {
    if (tooSoon() || finishing.current) return;
    const s = useStore.getState();
    if (how === 'done') {
      finishing.current = true;
      void (async () => {
        // Cheer only once Mindwtr has taken it; otherwise the answers stay as they are.
        if ((await okToMarkDone(task)) && (await s.complete(taskId))) {
          cheer(title);
          const top = useOverlay.getState().overlay;
          if (top?.kind === 'ick' && top.taskId === taskId) close();
          useIcks.getState().clear(taskId);
        }
        finishing.current = false;
      })();
      return;
    }
    if (how === 'on' && ick.step.trim()) return start(ick);
    if (how === 'on' && ick.screen === 'finale') return save({ ...ick, screen: 'next' });
    close();
    save(putAway(how === 'top' ? { ...ick, step: '', then: [] } : ick));
    if (how === 'enough' && s.day.pick.includes(taskId)) void s.removeFromPick(taskId);
    if (how === 'top') {
      ensureOnToday(taskId);
      const { day, reorder } = useStore.getState();
      if (day.pick[0] !== taskId) void reorder([taskId, ...day.pick.filter((x) => x !== taskId)]);
      if (day.started && !review) void switchTo('strip');
    }
  };

  // The step screens: the number stamps in before the next screen comes.
  const [stamping, setStamping] = useState(false);
  const stampTimer = useRef(0);
  useEffect(() => () => clearTimeout(stampTimer.current), []);
  const stepWritten = (go: (now: Ick) => void) => {
    if (!ick.step.trim() || stamping) return;
    if (calmMotion()) return go(ick);
    setStamping(true);
    stampTimer.current = window.setTimeout(() => {
      setStamping(false);
      const now = useIcks.getState().icks[taskId];
      if (now?.screen === ick.screen) go(now); // unless you went back meanwhile
    }, 420);
  };
  const toNext = (now: Ick) => save(advance(tidy(now)));
  const toStart = (now: Ick) => start(tidy(now));

  const levelBefore = useRef(1 - ick.cleaned);
  if (ick.screen !== 'finale') levelBefore.current = 1 - ick.cleaned;

  if (ick.screen === 'finale') {
    const reward = ick.taken.length <= 1 ? ick.reward.trim() : '';
    const total = ick.taken.length + (ick.step.trim() ? 1 : 0) + ick.then.length;
    return (
      <div className="screen ick-finale" role="dialog" aria-label="Step done">
        <WindowGoop level={0} from={levelBefore.current} />
        <CleanSparkles />
        <div className="ick-column finale-column">
          <div className="badge-spot"><span className="ring" /><Badge /><Burst count={18} reach={120} delay={190} /></div>
          {reward ? (
            <>
              <p className="finale-step">{ick.taken.at(-1) || 'First step done'}</p>
              <h1 className="finale-reward"><Icon name="gift" size={38} weight={1.6} /> <span>{reward}</span></h1>
            </>
          ) : (
            <h1>{ick.taken.at(-1) || 'First step done'}</h1>
          )}
          {total > 1 && (
            <p className="finale-dots" role="img" aria-label={`${ick.taken.length} of ${total} steps done`}>
              {Array.from({ length: total }, (_, i) => <i key={i} className={i < ick.taken.length ? 'on' : ''} />)}
            </p>
          )}
          <button type="button" className="keep-going" autoFocus onClick={() => finish('on')}>
            <span>
              Keep going
              {ick.step.trim() && <small>{ick.step}</small>}
            </span>
            <Momentum />
          </button>
          <div className="finale-choices">
            <button type="button" className="btn-choice" disabled={!online} onClick={() => finish('done')}><Icon name="check" /> Whole task done</button>
            <button type="button" className="btn-choice" onClick={() => finish('enough')}><Icon name="sun" /> Enough for today</button>
          </div>
          <p className="finale-task">{title}{ick.better.trim() && <span>{ick.better}</span>}</p>
        </div>
      </div>
    );
  }

  const toggleFeel = (id: Feel) => {
    const feels = ick.feels.includes(id) ? ick.feels.filter((f) => f !== id) : FEELS.map((f) => f.id).filter((f) => f === id || ick.feels.includes(f));
    // What helped with an ick that was taken back goes with it.
    const offered = new Set(feels.flatMap((f) => HELPS[f].ideas));
    patch({ feels, help: ick.help.filter((h) => offered.has(h)) });
  };
  const toggleHelp = (idea: string) => patch({ help: ick.help.includes(idea) ? ick.help.filter((h) => h !== idea) : [...ick.help, idea] });
  const answered = { feel: ick.feels.length > 0, help: helpsOf(ick).length > 0, better: Boolean(ick.better.trim()), reward: Boolean(ick.reward.trim()), step: Boolean(ick.step.trim()), next: Boolean(ick.step.trim()) }[ick.screen as string];
  const helps = helpsBeside(ick);
  const shown = new Set<string>();
  let n = 0;
  return (
    <div className={`screen ick-view goop-${look}`} role="dialog" aria-label={titleOf(ick) ?? 'First step'}>
      <WindowGoop level={1 - ick.cleaned} />
      <div className="ick-column" data-keep-clear>
        <div className="ick-top">
          <span>{title}</span>
          <button type="button" className="ick-close" title="Close, keeps your answers (Esc)" aria-label="Close" onClick={close}><Icon name="close" size={18} /></button>
        </div>
        <div className="ick-screen" key={ick.screen}>
          {ick.screen !== 'doing' && <h1>{titleOf(ick)}</h1>}
          {ick.screen === 'feel' && (
            <div className="ick-feels">
              {FEELS.map((f, i) => (
                <button key={f.id} type="button" className={`ick-option${ick.feels.includes(f.id) ? ' on' : ''}`} data-n={i + 1} aria-pressed={ick.feels.includes(f.id)} autoFocus={i === 0} onClick={() => toggleFeel(f.id)}>
                  <Key n={i + 1} /> {f.label}
                </button>
              ))}
            </div>
          )}
          {ick.screen === 'help' && (
            <div className="ick-helps">
              {ick.feels.map((feel) => {
                const ideas = HELPS[feel].ideas.filter((idea) => !shown.has(idea) && shown.add(idea));
                return (
                  <div key={feel} role="group" aria-label={FEELS.find((f) => f.id === feel)?.label}>
                    {ick.feels.length > 1 && <h2>{FEELS.find((f) => f.id === feel)?.label}</h2>}
                    {ideas.map((idea) => {
                      n += 1;
                      return (
                        <button key={idea} type="button" className={`ick-option${ick.help.includes(idea) ? ' on' : ''}`} data-n={n} aria-pressed={ick.help.includes(idea)} autoFocus={n === 1} onClick={() => toggleHelp(idea)}>
                          {idea}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
              <input className="ick-field small" type="text" aria-label="Something else that would help" placeholder="Something else" value={ick.helpOwn} onChange={(e) => patch({ helpOwn: e.target.value })} onKeyDown={onEnter(next)} />
            </div>
          )}
          {ick.screen === 'better' && <Field value={ick.better} label={TITLES.better!} hint="I can stop thinking about it" onChange={(better) => patch({ better })} onEnter={next} />}
          {ick.screen === 'step' && <Steps ick={ick} patch={patch} stamping={stamping} hint={STEP_HINTS[ick.feels[0] ?? 'none']} onNext={() => stepWritten(toNext)} />}
          {ick.screen === 'next' && <Steps ick={ick} patch={patch} stamping={stamping} first={ick.taken.length + 1} onNext={() => stepWritten(toStart)} />}
          {ick.screen === 'reward' && <Field value={ick.reward} label={TITLES.reward!} hint="Coffee on the balcony" onChange={(reward) => patch({ reward })} onEnter={next} />}
          {ick.screen === 'when' && <When minutes={ick.minutes} helps={helps} planned={ick.when} online={online} onStart={startNow} onPlan={planAt} />}
          {ick.screen === 'doing' && <Doing ick={ick} helps={helps} onStart={() => start(ick)} onDone={didIt} onStop={() => { patch({ endsAt: undefined }); close(); }} />}
        </div>
        {ick.screen !== 'doing' && (
          <div className="ick-foot">
            {ick.screen !== 'feel' && ick.screen !== 'next' && <button type="button" className="ick-quiet" onClick={() => { clearTimeout(stampTimer.current); setStamping(false); save(back(ick)); }}><Icon name="back" /> Back</button>}
            <span className="grow" />
            {ick.screen === 'next' ? (
              <>
                <button type="button" className="ick-quiet" title="Close this, with the task at the top of today" onClick={() => finish('top')}>Go on without one</button>
                <button type="button" className="ick-primary" disabled={!answered} onClick={() => stepWritten(toStart)}>Start</button>
              </>
            ) : ick.screen === 'step' ? (
              <button type="button" className="ick-primary" disabled={!answered} onClick={() => stepWritten(toNext)}>Next</button>
            ) : ick.screen !== 'when' && (
              <button type="button" className={answered ? 'ick-primary' : 'ick-primary skip'} onClick={next}>{answered ? 'Next' : 'Skip'}</button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

const onEnter = (go: () => void) => (e: React.KeyboardEvent) => {
  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
  e.preventDefault();
  if (!e.repeat) go();
};
const tidy = (ick: Ick): Ick => ({ ...ick, then: ick.then.filter((t) => t.trim()) });

function Field({ value, label, hint, onChange, onEnter: go }: { value: string; label: string; hint: string; onChange: (v: string) => void; onEnter: () => void }) {
  return <input className="ick-field" type="text" autoFocus aria-label={label} placeholder={hint} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={onEnter(go)} />;
}

/** The step to do now, how long it takes, and as many after it as you like. A number fills in once its step is written. */
function Steps({ ick, patch, stamping, hint, first = 1, onNext }: { ick: Ick; patch: (p: Partial<Ick>) => void; stamping: boolean; hint?: string; first?: number; onNext: () => void }) {
  const list = useRef<HTMLDivElement>(null);
  /** The row being typed in: its number waits until you leave it. */
  const [at, setAt] = useState(-1);
  const focus = (i: number) => setTimeout(() => list.current?.querySelectorAll<HTMLInputElement>('.ick-step input')[i]?.focus());
  const add = () => {
    patch({ then: [...ick.then, ''] });
    focus(ick.then.length + 1);
  };
  const setThen = (i: number, text: string) => patch({ then: ick.then.map((t, k) => (k === i ? text : t)) });
  const remove = (i: number) => {
    patch({ then: ick.then.filter((_, k) => k !== i) });
    focus(i);
  };
  const ideas = stepIdeas(ick);
  const steps = [ick.step, ...ick.then].map((t) => t.trim());
  const full = ick.step.trim() && ick.then.every((t) => t.trim());
  return (
    <div ref={list} onFocus={(e) => setAt([...e.currentTarget.querySelectorAll('.ick-step input')].indexOf(e.target))} onBlur={() => setAt(-1)}>
      <div className="ick-step">
        <StepNumber n={first} text={ick.step} editing={at === 0 && !ideas.includes(ick.step.trim())} stamp={stamping} />
        <input className="ick-field" type="text" autoFocus readOnly={stamping} aria-label={first > 1 ? 'Next step' : 'First step'} value={ick.step} onChange={(e) => patch({ step: e.target.value })} onKeyDown={onEnter(onNext)} />
      </div>
      {ideas.length > 0 ? (
        <div className="ick-ideas" role="group" aria-label="Use what helps as a step">
          {ideas.map((idea) => {
            const on = steps.includes(idea);
            return (
              <button key={idea} type="button" className={`ick-option${on ? ' on' : ''}`} aria-pressed={on} disabled={stamping} onClick={() => { patch(toggleStepIdea(ick, idea)); focus(0); }}>
                <Icon name={on ? 'check' : 'plus'} size={14} weight={2.4} /> <span>{idea}</span>
              </button>
            );
          })}
        </div>
      ) : hint && <p className="ick-hint">{hint}</p>}
      <div className="ick-minutes">
        <label htmlFor="ick-minutes">About how long</label>
        <button type="button" className="ick-small" aria-label="Shorter" onClick={() => patch({ minutes: Math.max(1, ick.minutes - 1) })}><Icon name="minus" /></button>
        <input id="ick-minutes" type="range" min={1} max={20} value={ick.minutes} aria-valuetext={`${ick.minutes} minutes`} onChange={(e) => patch({ minutes: Number(e.target.value) })} />
        <button type="button" className="ick-small" aria-label="Longer" onClick={() => patch({ minutes: Math.min(20, ick.minutes + 1) })}><Icon name="plus" /></button>
        <strong>{ick.minutes} min</strong>
      </div>
      <div className="ick-then">
        {ick.then.map((text, i) => (
          <div className="ick-step" key={i}>
            <StepNumber n={first + i + 1} text={text} editing={at === i + 1} stamp={stamping && Boolean(text.trim())} />
            <input
              className="ick-field small"
              type="text"
              aria-label={`Step ${first + i + 1}`}
              placeholder="And after that"
              readOnly={stamping}
              value={text}
              onChange={(e) => setThen(i, e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Backspace' && !text) {
                  e.preventDefault();
                  remove(i);
                } else if (e.key === 'Enter' && text.trim() && i === ick.then.length - 1 && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  if (!e.repeat) add();
                } else onEnter(onNext)(e);
              }}
            />
            <button type="button" className="ick-close" title="Remove" aria-label={`Remove step ${first + i + 1}`} onClick={() => remove(i)}><Icon name="close" size={14} /></button>
          </div>
        ))}
      </div>
      <button type="button" className="ick-quiet ick-add" disabled={!full} onClick={add}><Icon name="plus" size={14} /> Add the step after that</button>
    </div>
  );
}

function StepNumber({ n, text, editing, stamp }: { n: number; text: string; editing: boolean; stamp: boolean }) {
  const written = Boolean(text.trim()) && !editing;
  const [fresh] = useState(!text); // already written when the screen opened: no burst for it
  return (
    <span className={`step-number${written || stamp ? ' on' : ''}${stamp ? ' stamp' : ''}`} aria-hidden>
      {stamp ? <Icon name="check" size={17} weight={3} /> : n}
      {(stamp || (written && fresh)) && <Burst key={String(stamp)} count={stamp ? 12 : 8} reach={stamp ? 48 : 34} />}
    </span>
  );
}

const Helps = ({ helps }: { helps: string[] }) => (helps.length ? <ul className="ick-with" aria-label="What helps">{helps.map((h) => <li key={h}><Icon name="check" size={13} weight={2.4} /> {h}</li>)}</ul> : null);

/** One big button. Putting it off is possible, but takes a second look. */
function When({ minutes, helps, planned, online, onStart, onPlan }: { minutes: number; helps: string[]; planned?: string; online: boolean; onStart: () => void; onPlan: (when: string) => void }) {
  const [later, setLater] = useState(false);
  const [own, setOwn] = useState(planned ?? '');
  const now = new Date();
  const valid = own && !Number.isNaN(Date.parse(own)) && new Date(own) > now;
  return (
    <>
      <Helps helps={helps} />
      <button type="button" className="ick-start" autoFocus onClick={onStart}>
        <Icon name="step" size={26} /> Start now <small>{minutes} min</small>
      </button>
      {!later ? (
        <button type="button" className="ick-quiet ick-later" aria-expanded={false} onClick={() => setLater(true)}>Not now</button>
      ) : (
        <div className="ick-times">
          {laterToday(now).map((w, i) => (
            <button key={w} type="button" className="ick-quiet" autoFocus={i === 0} disabled={!online} onClick={() => onPlan(w)}>{whenLabel(w, formatTime)}</button>
          ))}
          <input type="datetime-local" aria-label="Another time" value={own} min={local(now)} onChange={(e) => setOwn(e.target.value)} />
          <button type="button" className="ick-quiet" disabled={!valid || !online} onClick={() => onPlan(own)}>Plan it</button>
        </div>
      )}
    </>
  );
}

function Doing({ ick, helps, onStart, onDone, onStop }: { ick: Ick; helps: string[]; onStart: () => void; onDone: () => void; onStop: () => void }) {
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
      <Helps helps={helps} />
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

/** Three chevrons that run forward while the pointer is on the button. */
const Momentum = () => (
  <span className="momentum" aria-hidden>
    {[0, 1, 2].map((i) => <Icon key={i} name="forward" size={26} weight={3} />)}
  </span>
);

/** Opens a planned or begun first step: straight to it, with the timer going. */
export function openFirstStep(taskId: string) {
  const { icks, save } = useIcks.getState();
  const ick = icks[taskId];
  if (!ick) return;
  save(taskId, { ...ick, screen: 'doing', cleaned: Math.max(ick.cleaned, CLEANED.when), when: undefined, endsAt: ick.endsAt && ick.endsAt > Date.now() ? ick.endsAt : Date.now() + ick.minutes * 60_000 });
  useOverlay.getState().open({ kind: 'ick', taskId });
}
