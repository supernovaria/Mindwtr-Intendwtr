// The review of the day, one thing at a time: what got done, where the rest
// goes, and whether it was enough. Works for today and, the next morning, for
// yesterday. Closed days are pages to look back on.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { emptyReview, useReviews, type Choice, type Enough, type Review, type StepTaken, type TitledTask } from '../state/review';
import { useSettings } from '../state/settings';
import { closeDay, daySoFar, isSettled } from '../state/dayReview';
import { hasFirstStep, useIcks } from '../state/ick';
import { useOverlay } from '../state/overlay';
import { dayName, longDate } from '../state/dayNames';
import { withoutRecording } from '../state/undo';
import type { Task } from '../types';
import { BreakDown, Dialog } from '../components/BreakDown';
import { DiaryButton } from '../components/DiaryButton';
import { DayRecordPanel } from '../components/DayRecordPanel';
import { CleanSparkles } from '../components/ick/Cheer';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { Icon, type IconName } from '../components/icons';
import { IckButton } from '../components/ick/Goop';
import { openIck } from '../components/WayPrompt';
import { ViewSwitch } from '../components/ViewSwitch';
import { useReturnFocus } from '../components/useReturnFocus';

const ENOUGH: { id: Enough; label: string; key: string }[] = [
  { id: 'yes', label: 'Enough', key: 'Y' },
  { id: 'no', label: 'Not enough', key: 'N' },
  { id: 'off', label: 'Day off', key: 'D' },
];

const ORDER: Choice[] = ['done', 'next', 'list', 'someday', 'waiting'];

/** Scrolls what just opened into view. */
const showAll = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest' });

const typing = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

export function ReviewView({ date }: { date: string }) {
  const day = useStore((s) => s.day);
  const tasks = useStore((s) => s.tasks);
  const online = useStore((s) => s.connection === 'online');
  const days = useReviews((s) => s.days);
  const reviews = useReviews((s) => s.reviews);
  const review = reviews[date] ?? emptyReview(date);
  const update = (patch: Partial<Review>) => useReviews.getState().update(date, patch);
  const open = useOverlay((s) => s.open);
  const close = useOverlay((s) => s.close);
  const [closing, setClosing] = useState(false);
  const [big, setBig] = useState<Task | null>(null);
  useReturnFocus();
  const held = useRef<string | null>(null);
  /** Counts the tasks broken down here, so "what's left" moves on. */
  const [brokenDown, setBrokenDown] = useState(0);
  const wasBig = useRef<string | null>(null);
  useEffect(() => {
    if (big) wasBig.current = big.id;
    else if (wasBig.current) document.querySelector<HTMLElement>(`.left-task[data-id="${CSS.escape(wasBig.current)}"]`)?.focus();
  }, [big]);

  const isToday = day.date === date;
  const now = useMemo(() => daySoFar({ date, day, record: days[date], tasks, online }), [date, day, days, tasks, online]);
  const reading = Boolean(review.closedAt) && !review.editing;
  const step = review.step;
  const oneByOne = useSettings((s) => s.reviewLeft === 'one');
  const setSettings = useSettings((s) => s.update);
  const labels: Record<Choice, string> = { next: isToday ? 'Tomorrow' : 'Today', list: 'List', someday: 'Someday', waiting: 'Waiting', done: 'Did it' };
  const placed = now.left
    .filter((t) => review.choices[t.id] || step === 3)
    .map((t) => ({ ...t, choice: review.choices[t.id] ?? ('list' as Choice) }))
    .sort((a, b) => ORDER.indexOf(a.choice) - ORDER.indexOf(b.choice));

  // ‹ › goes through every day there is something about.
  const all = [...new Set([...Object.keys(days), ...Object.keys(reviews).filter((d) => reviews[d].closedAt), day.date, date])].sort();
  const at = all.indexOf(date);
  const turn = (to: string | undefined) => {
    if (!to) return;
    open({ kind: 'review', date: to });
  };

  const go = (to: 1 | 2 | 3) => update({ step: to });
  const forward = async () => {
    if (step < 3) return go((step + 1) as 2 | 3);
    if (closing) return;
    setClosing(true);
    try {
      await closeDay(date, now, useReviews.getState().reviews[date] ?? review);
    } finally {
      setClosing(false);
    }
    if (!isToday) close(); // the morning after: on to today
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A letter held down answers once: not the next screen, and not into the notes.
      if (e.repeat && e.key === held.current) return e.preventDefault();
      if (!e.repeat) held.current = !typing(e.target) && e.key.length === 1 ? e.key : null;
      if (e.defaultPrevented || big) return;
      if (e.key === 'Escape') {
        if (document.querySelector('.settings-panel')) return;
        e.preventDefault();
        close();
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !reading) {
        e.preventDefault();
        if (!e.repeat) void forward(); // held a little long: still one step
      } else if (!reading && step === 3 && !typing(e.target) && !e.ctrlKey && !e.altKey && !e.metaKey) {
        const pick = ENOUGH.find((x) => x.key.toLowerCase() === e.key.toLowerCase());
        if (!pick) return;
        e.preventDefault();
        update({ enough: pick.id });
        document.getElementById('review-note')?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="screen review" role="dialog" aria-label="Review of the day">
      <div className="review-page" inert={Boolean(big)}>
        <header className="review-header">
          <div className="review-date">
            <button type="button" className="icon-button" aria-label="Earlier day" title="Earlier day" disabled={at <= 0} onClick={() => turn(all[at - 1])}><Icon name="back" /></button>
            <h1>{longDate(date)}</h1>
            <button type="button" className="icon-button" aria-label="Later day" title="Later day" disabled={at >= all.length - 1} onClick={() => turn(all[at + 1])}><Icon name="forward" /></button>
          </div>
          <div className="header-actions">
            <ViewSwitch />
            <span className="header-divider" aria-hidden />
            <DiaryButton />
          </div>
        </header>
        <ConnectionBanner />
        <div className="review-scroll">
          {reading ? (
            <ClosedDay review={review} isToday={isToday} onEdit={() => update({ step: 1, editing: true })} onClose={close} />
          ) : (
            <>
            <DayRecordPanel date={date} now={now} review={review} withDone={step > 1} placed={step > 1 ? placed : []} labels={labels} />
            <section className="review-card" key={`${date}-${step}`}>
              <div className="review-steps" aria-label={`Step ${step} of 3`}>
                {([1, 2, 3] as const).map((n) => (
                  <button key={n} type="button" className={n === step ? 'now' : n < step ? 'past' : ''} aria-label={['What got done', 'What’s left', 'Was it enough'][n - 1]} aria-current={n === step ? 'step' : undefined} onClick={() => go(n)} />
                ))}
              </div>
              <div className="review-body">
              {step === 1 && <Done done={now.done} steps={now.steps} also={review.also} onAlso={(also) => update({ also })} />}
              {step === 2 && (
                <>
                  <div className="left-heading">
                    <h2>What’s left</h2>
                    <div className="view-switch" role="group" aria-label="Show">
                      {([['one', 'one', 'One at a time'], ['all', 'list', 'All in a list']] as ['one' | 'all', IconName, string][]).map(([id, icon, label]) => (
                        <button key={id} type="button" className={`icon-button${(id === 'one') === oneByOne ? ' on' : ''}`} title={label} aria-label={label} aria-pressed={(id === 'one') === oneByOne} onClick={() => setSettings({ reviewLeft: id })}><Icon name={icon} /></button>
                      ))}
                    </div>
                  </div>
                  <Left key={String(oneByOne)} oneByOne={oneByOne} date={date} left={now.left} review={review} isToday={isToday} online={online} update={update} onBig={setBig} brokenDown={brokenDown} onEnd={() => go(3)} />
                </>
              )}
              {step === 3 && <Enoughness name={dayName(date)} isToday={isToday} review={review} update={update} />}
              </div>
              <footer className="review-foot">
                {step > 1 ? <button type="button" className="quiet-button" onClick={() => go((step - 1) as 1 | 2)}><Icon name="back" /> Back</button> : <span />}
                <button type="button" className="btn btn-primary btn-large" disabled={closing} onClick={() => void forward()}>
                  {step < 3 ? 'Continue' : closing ? 'Saving…' : 'Close the day'} <kbd>Ctrl ↵</kbd>
                </button>
              </footer>
            </section>
            </>
          )}
        </div>
      </div>
      {big && (
        <Dialog label="What are the smaller tasks?" onClose={() => setBig(null)}>
          <BreakDown
            task={big}
            dayLabel={isToday ? 'Tomorrow' : 'Today'}
            onBack={() => setBig(null)}
            onClose={() => setBig(null)}
            onMade={(chosen, bigToSomeday, rest) => {
              const choices = { ...(useReviews.getState().reviews[date]?.choices ?? {}) };
              if (isToday) for (const t of chosen) choices[t.id] = 'next';
              else for (const t of chosen) withoutRecording(() => useStore.getState().togglePick(t.id));
              if (!rest) choices[big.id] = bigToSomeday ? 'someday' : 'list';
              update({ choices });
              if (!rest) {
                setBig(null);
                setBrokenDown((n) => n + 1);
              }
            }}
          />
        </Dialog>
      )}
    </div>
  );
}

/** What got done. A finished ick comes first, in its own colours, with the steps that led there folded into it. */
function DoneLines({ done, steps, sparkle }: { done: TitledTask[]; steps: StepTaken[]; sparkle?: boolean }) {
  const icks = done.filter((t) => t.ick !== undefined);
  const beaten = new Set(icks.map((t) => t.id));
  return (
    <>
      {icks.map((t) => (
        <li key={t.id} className="ick-beaten">
          {sparkle && <CleanSparkles first={7} />}
          <span className="ick-dot"><Icon name="check" size={18} weight={3.2} /></span>
          <span>
            <strong>{t.title}</strong>
            {t.ick && <span className="ick-better">{t.ick}</span>}
          </span>
          <small>No more ick</small>
        </li>
      ))}
      {done.filter((t) => t.ick === undefined).map((t) => <li key={t.id}><Icon name="check" weight={2} /> <span>{t.title}</span></li>)}
      {steps.filter((t) => !beaten.has(t.id)).map((t, i) => (
        <li key={`s-${i}`}><span className="ick-dot small"><Icon name="step" size={9} weight={3} /></span> <span>{t.step} <span className="muted small">{t.title}</span></span></li>
      ))}
    </>
  );
}

function Done({ done, steps, also, onAlso }: { done: TitledTask[]; steps: StepTaken[]; also: string[]; onAlso: (also: string[]) => void }) {
  const [text, setText] = useState('');
  const latest = useRef({ text, also, onAlso });
  latest.current = { text, also, onAlso };
  const add = () => {
    const { text: t, also: list, onAlso: save } = latest.current;
    if (!t.trim()) return;
    latest.current.text = '';
    save([...list, t.trim()]);
    setText('');
  };
  // Continue with something still typed: keep it.
  useEffect(() => () => add(), []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <h2>What got done</h2>
      <ul className="done-lines">
        <DoneLines done={done} steps={steps} sparkle />
        {also.map((t, i) => (
          <li key={`a-${i}`}>
            <Icon name="check" weight={2} /> <span>{t}</span>
            <button type="button" className="icon-button small" aria-label={`Remove “${t}”`} title="Remove" onClick={() => onAlso(also.filter((_, n) => n !== i))}><Icon name="close" size={13} /></button>
          </li>
        ))}
      </ul>
      <input
        className="text-input also-input"
        autoFocus
        aria-label="Also did"
        placeholder="Also did…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          add();
        }}
      />
    </>
  );
}

function Left({ oneByOne, date, left, review, isToday, online, update, onBig, brokenDown, onEnd }: {
  oneByOne: boolean; date: string; left: { id: string; title: string }[]; review: Review; isToday: boolean; online: boolean; update: (p: Partial<Review>) => void; onBig: (task: Task) => void; brokenDown: number;
  /** One at a time: the last one has its place. */
  onEnd: () => void;
}) {
  const [openFor, setOpenFor] = useState<string | null>(null);
  const tasks = useStore((s) => s.tasks);
  const projects = useStore((s) => s.projects);
  const icks = useIcks((s) => s.icks);
  const list = useRef<HTMLUListElement>(null);
  const rows = left.filter((t) => !isSettled(t.id, review, tasks, isToday));
  const next = isToday ? 'Tomorrow' : 'Today';
  const options: { id: Choice; label: string; key: string; icon: IconName; write?: boolean }[] = [
    { id: 'next', label: next, key: 'T', icon: 'arrow' },
    { id: 'list', label: 'Back to the list', key: 'L', icon: 'list' },
    { id: 'someday', label: 'Someday', key: 'S', icon: 'archive', write: true },
    { id: 'done', label: 'Did it', key: 'D', icon: 'check', write: true },
  ];
  const choose = (id: string, choice: Choice) => update({ choices: { ...review.choices, [id]: choice } });
  // One at a time starts at the first without a place.
  const [at, setAt] = useState(() => Math.max(0, rows.findIndex((t) => !review.choices[t.id])));
  const here = Math.min(at, rows.length - 1);
  // The row in view has the keyboard, so T L S D work straight away.
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('.left-task')?.focus({ preventScroll: true });
  }, [here]);
  const onward = () => (here < rows.length - 1 ? setAt(here + 1) : onEnd());
  const put = (id: string, choice: Choice, row?: HTMLElement) => {
    choose(id, choice);
    if (oneByOne) onward();
    else (row?.nextElementSibling as HTMLElement | null)?.focus();
  };
  const counted = useRef(brokenDown);
  useEffect(() => {
    if (counted.current === brokenDown) return;
    counted.current = brokenDown;
    if (oneByOne) onward();
  });

  if (!rows.length) return <p className="muted review-none">Nothing. The list is clear.</p>;
  return (
    <>
      <ul className={`left-tasks${oneByOne ? ' one' : ''}`} ref={list}>
        {(oneByOne ? [rows[here]] : rows).map((t) => {
          const choice = review.choices[t.id] ?? 'list';
          const task = tasks.find((x) => x.id === t.id);
          const project = projects.find((p) => p.id === task?.projectId)?.title;
          const isOpen = oneByOne || openFor === t.id;
          const showWay = (isOpen || choice === 'waiting') && task;
          return (
            <li
              key={t.id}
              className="left-task"
              data-id={t.id}
              tabIndex={0}
              aria-label={t.title}
              onKeyDown={(e) => {
                if (typing(e.target) || e.ctrlKey || e.altKey || e.metaKey || e.repeat) return;
                const option = options.find((o) => o.key.toLowerCase() === e.key.toLowerCase());
                if (option && !(option.write && !online)) {
                  e.preventDefault();
                  put(t.id, option.id, e.target === e.currentTarget ? e.currentTarget : undefined);
                } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  if (oneByOne) setAt(Math.min(rows.length - 1, Math.max(0, here + (e.key === 'ArrowDown' ? 1 : -1))));
                  else (e.currentTarget[e.key === 'ArrowDown' ? 'nextElementSibling' : 'previousElementSibling'] as HTMLElement | null)?.focus();
                }
              }}
            >
              <div className="left-head">
                <span className="left-title">{t.title}</span>
                {project && <span className="muted small">{project}</span>}
                {!oneByOne && (
                  <button type="button" className="way-toggle" aria-expanded={isOpen} disabled={!online || !task} onClick={() => setOpenFor(isOpen ? null : t.id)}>
                    What’s in the way? <Icon name="caret" size={12} />
                  </button>
                )}
              </div>
              <div className="left-options" role="group" aria-label={`Where “${t.title}” goes`}>
                {options.map((o) => (
                  <button key={o.id} type="button" className={`left-option${choice === o.id ? (review.choices[t.id] ? ' on' : ' default') : ''}`} aria-pressed={choice === o.id} disabled={o.write && !online} onClick={() => (oneByOne ? put(t.id, o.id) : choose(t.id, o.id))}>
                    {oneByOne && <Icon name={o.icon} size={20} />}
                    {o.label}<kbd>{o.key}</kbd>
                  </button>
                ))}
              </div>
              {showWay && (
                <div className="left-way" ref={isOpen && !oneByOne ? showAll : undefined}>
                  {choice !== 'waiting' && (
                    <>
                      {oneByOne && <span className="muted">What’s in the way?</span>}
                      <button type="button" className="way-small" disabled={!online} onClick={() => onBig(task)}>It’s too big</button>
                      <IckButton className="way-small" onOpen={() => openIck(t.id, undefined, { kind: 'review', date })}>{hasFirstStep(icks[t.id]) ? icks[t.id].step : 'It’s an ick task'}</IckButton>
                      <button type="button" className="way-quiet" disabled={!online} onClick={() => choose(t.id, 'waiting')}><Icon name="waiting" size={13} /> Waiting on something</button>
                    </>
                  )}
                  {choice === 'waiting' && (
                    <label className="left-waiting">
                      <Icon name="waiting" size={14} /> Waiting on
                      <input className="text-input" autoFocus={isOpen} placeholder="a reply from Sam" value={review.waitingOn[t.id] ?? ''} onChange={(e) => update({ waitingOn: { ...review.waitingOn, [t.id]: e.target.value } })} onKeyDown={(e) => { if (e.key === 'Enter' && oneByOne && !e.ctrlKey && !e.nativeEvent.isComposing) { e.preventDefault(); put(t.id, 'waiting'); } }} />
                    </label>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {oneByOne && rows.length > 1 && (
        <div className="left-others">
          <button type="button" className="icon-button" title="The one before (↑)" aria-label="The one before" disabled={here === 0} onClick={() => setAt(here - 1)}><Icon name="back" /></button>
          <button type="button" className="icon-button" title="The next one (↓)" aria-label="The next one" disabled={here === rows.length - 1} onClick={() => setAt(here + 1)}><Icon name="forward" /></button>
          {rows[here + 1] && <span>Then: {rows[here + 1].title}</span>}
        </div>
      )}
    </>
  );
}

function Enoughness({ name, isToday, review, update }: { name: string; isToday: boolean; review: Review; update: (p: Partial<Review>) => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => first.current?.focus(), []);
  return (
    <>
      <h2>Was {name === 'today' || name === 'yesterday' ? name : 'it'} enough?</h2>
      <div className="enough" role="group" aria-label="Was it enough">
        {ENOUGH.map((o, i) => (
          <button key={o.id} ref={i === 0 ? first : undefined} type="button" className={review.enough === o.id ? 'on' : ''} aria-pressed={review.enough === o.id} onClick={() => update({ enough: review.enough === o.id ? null : o.id })}>
            {o.label}<kbd>{o.key}</kbd>
          </button>
        ))}
      </div>
      <label className="review-label" htmlFor="review-note">Notes</label>
      <textarea id="review-note" className="text-input" value={review.note} onChange={(e) => update({ note: e.target.value })} />
      <label className="review-label" htmlFor="review-next">{isToday ? 'Note for tomorrow' : 'Note for today'}</label>
      <input id="review-next" className="text-input" placeholder="One line to start with" value={review.forNext} onChange={(e) => update({ forNext: e.target.value })} />
    </>
  );
}

function ClosedDay({ review, isToday, onEdit, onClose }: { review: Review; isToday: boolean; onEdit: () => void; onClose: () => void }) {
  const { done, steps, left } = review.closed ?? { done: [], steps: [], left: [] };
  const where: Record<Choice, string> = { next: isToday ? 'Tomorrow' : 'Next day', list: 'Back to the list', someday: 'Someday', waiting: 'Waiting', done: 'Done' };
  const verdict = ENOUGH.find((x) => x.id === review.enough)?.label;
  return (
    <section className="review-card closed">
      <div className="review-body">
      <h2>{verdict ?? 'Day closed'}</h2>
      {review.note.trim() && <p className="closed-note">{review.note}</p>}
      <ul className="done-lines">
        <DoneLines done={done} steps={steps} />
        {review.also.map((t, i) => <li key={`a-${i}`}><Icon name="check" weight={2} /> <span>{t}</span></li>)}
        {left.map((t) => <li key={`l-${t.id}`} className="moved"><Icon name="arrow" size={14} /> <span>{t.title}</span> <span className="muted small">{where[t.choice]}{t.choice === 'waiting' && review.waitingOn[t.id] ? `: ${review.waitingOn[t.id]}` : ''}</span></li>)}
      </ul>
      {review.forNext.trim() && <p className="closed-next"><Icon name="sun" size={15} /> {review.forNext}</p>}
      </div>
      <footer className="review-foot">
        <button type="button" className="quiet-button" onClick={onEdit}>Edit</button>
        <button type="button" className="btn btn-primary btn-large" autoFocus onClick={onClose}>Close <kbd>Esc</kbd></button>
      </footer>
    </section>
  );
}
