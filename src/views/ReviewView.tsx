// The review of the day, one thing at a time: what got done, where the rest
// goes, and whether it was enough. Works for today and, the next morning, for
// yesterday. Closed days are pages to look back on.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../state/store';
import { emptyReview, useReviews, type Choice, type Enough, type Review } from '../state/review';
import { closeDay, daySoFar, SETTLED } from '../state/dayReview';
import { hasFirstStep, useIcks } from '../state/ick';
import { useOverlay } from '../state/overlay';
import { dayName, longDate } from '../state/dayNames';
import { withoutRecording } from '../state/undo';
import type { Task } from '../types';
import { BreakDown, Dialog } from '../components/BreakDown';
import { DiaryButton } from '../components/DiaryButton';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { Icon } from '../components/icons';
import { IckButton } from '../components/ick/Goop';
import { openIck } from '../components/WayPrompt';
import { ViewSwitch } from '../components/ViewSwitch';
import { useReturnFocus } from '../components/useReturnFocus';

const ENOUGH: { id: Enough; label: string; key: string }[] = [
  { id: 'yes', label: 'Enough', key: 'Y' },
  { id: 'no', label: 'Not enough', key: 'N' },
  { id: 'off', label: 'Day off', key: 'D' },
];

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
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState(false);
  const [big, setBig] = useState<Task | null>(null);
  useReturnFocus();

  const isToday = day.date === date;
  const now = useMemo(() => daySoFar({ date, day, record: days[date], tasks, online }), [date, day, days, tasks, online]);
  const reading = Boolean(review.closedAt) && !editing;
  const step = review.step;

  // ‹ › goes through every day there is something about.
  const all = [...new Set([...Object.keys(days), ...Object.keys(reviews).filter((d) => reviews[d].closedAt), day.date, date])].sort();
  const at = all.indexOf(date);
  const turn = (to: string | undefined) => {
    if (!to) return;
    setEditing(false);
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
    setEditing(false);
    if (!isToday) close(); // the morning after: on to today
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || big) return;
      if (e.key === 'Escape') {
        if (document.querySelector('.settings-panel')) return;
        e.preventDefault();
        close();
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !reading) {
        e.preventDefault();
        void forward();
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
            <ClosedDay review={review} isToday={isToday} onEdit={() => { update({ step: 1 }); setEditing(true); }} onClose={close} />
          ) : (
            <section className="review-card" key={`${date}-${step}`}>
              <div className="review-steps" aria-label={`Step ${step} of 3`}>
                {([1, 2, 3] as const).map((n) => (
                  <button key={n} type="button" className={n === step ? 'now' : n < step ? 'past' : ''} aria-label={['What got done', 'What’s left', 'Was it enough'][n - 1]} aria-current={n === step ? 'step' : undefined} onClick={() => go(n)} />
                ))}
              </div>
              <div className="review-body">
              {step === 1 && <Done done={now.done} steps={now.steps} also={review.also} onAlso={(also) => update({ also })} />}
              {step === 2 && <Left date={date} left={now.left} review={review} isToday={isToday} online={online} update={update} onBig={setBig} />}
              {step === 3 && <Enoughness name={dayName(date)} isToday={isToday} review={review} update={update} />}
              </div>
              <footer className="review-foot">
                {step > 1 ? <button type="button" className="quiet-button" onClick={() => go((step - 1) as 1 | 2)}><Icon name="back" /> Back</button> : <span />}
                <button type="button" className="btn btn-primary btn-large" disabled={closing} onClick={() => void forward()}>
                  {step < 3 ? 'Continue' : closing ? 'Saving…' : 'Close the day'} <kbd>Ctrl ↵</kbd>
                </button>
              </footer>
            </section>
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
              if (!rest) setBig(null);
            }}
          />
        </Dialog>
      )}
    </div>
  );
}

function Done({ done, steps, also, onAlso }: { done: { id: string; title: string }[]; steps: { id: string; title: string; step: string }[]; also: string[]; onAlso: (also: string[]) => void }) {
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
        {done.map((t) => <li key={t.id}><Icon name="check" weight={2} /> <span>{t.title}</span></li>)}
        {steps.map((t) => (
          <li key={`s-${t.id}`}><Icon name="step" size={13} /> <span>{t.step} <span className="muted small">{t.title}</span></span></li>
        ))}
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

function Left({ date, left, review, isToday, online, update, onBig }: {
  date: string; left: { id: string; title: string }[]; review: Review; isToday: boolean; online: boolean; update: (p: Partial<Review>) => void; onBig: (task: Task) => void;
}) {
  const [openFor, setOpenFor] = useState<string | null>(null);
  const tasks = useStore((s) => s.tasks);
  const projects = useStore((s) => s.projects);
  const icks = useIcks((s) => s.icks);
  const list = useRef<HTMLUListElement>(null);
  const settled = new Map((review.closed?.left ?? []).filter((t) => SETTLED.has(t.choice)).map((t) => [t.id, t.choice]));
  const rows = left.filter((t) => !settled.has(t.id));
  const next = isToday ? 'Tomorrow' : 'Today';
  const options: { id: Choice; label: string; key: string; write?: boolean }[] = [
    { id: 'next', label: next, key: 'T' },
    { id: 'list', label: 'Back to the list', key: 'L' },
    { id: 'someday', label: 'Someday', key: 'S', write: true },
    { id: 'done', label: 'Did it', key: 'D', write: true },
  ];
  const choose = (id: string, choice: Choice) => update({ choices: { ...review.choices, [id]: choice } });
  // The first row has the keyboard, so T L S D work straight away.
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('.left-task')?.focus({ preventScroll: true });
  }, []);

  return (
    <>
      <h2>What’s left</h2>
      {rows.length === 0 && <p className="muted review-none">Nothing. The list is clear.</p>}
      <ul className="left-tasks" ref={list}>
        {rows.map((t) => {
          const choice = review.choices[t.id] ?? 'list';
          const task = tasks.find((x) => x.id === t.id);
          const project = projects.find((p) => p.id === task?.projectId)?.title;
          const isOpen = openFor === t.id;
          return (
            <li
              key={t.id}
              className="left-task"
              tabIndex={0}
              aria-label={t.title}
              onKeyDown={(e) => {
                if (typing(e.target) || e.ctrlKey || e.altKey || e.metaKey) return;
                const option = options.find((o) => o.key.toLowerCase() === e.key.toLowerCase());
                if (option && !(option.write && !online)) {
                  e.preventDefault();
                  choose(t.id, option.id);
                  if (e.target === e.currentTarget) (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus();
                } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  (e.currentTarget[e.key === 'ArrowDown' ? 'nextElementSibling' : 'previousElementSibling'] as HTMLElement | null)?.focus();
                }
              }}
            >
              <div className="left-head">
                <span className="left-title">{t.title}</span>
                {project && <span className="muted small">{project}</span>}
                <button type="button" className="way-toggle" aria-expanded={isOpen} disabled={!online || !task} onClick={() => setOpenFor(isOpen ? null : t.id)}>
                  What’s in the way? <Icon name="caret" size={12} />
                </button>
              </div>
              <div className="left-options" role="group" aria-label={`Where “${t.title}” goes`}>
                {options.map((o) => (
                  <button key={o.id} type="button" className={`left-option${choice === o.id ? (review.choices[t.id] ? ' on' : ' default') : ''}`} aria-pressed={choice === o.id} disabled={o.write && !online} onClick={() => choose(t.id, o.id)}>
                    {o.label}<kbd>{o.key}</kbd>
                  </button>
                ))}
              </div>
              {(isOpen || choice === 'waiting') && task && (
                <div className="left-way" ref={isOpen ? showAll : undefined}>
                  {choice !== 'waiting' && (
                    <>
                      <button type="button" className="way-small" onClick={() => onBig(task)}>It’s too big</button>
                      <IckButton className="way-small" onOpen={() => openIck(t.id, undefined, { kind: 'review', date })}>{hasFirstStep(icks[t.id]) ? icks[t.id].step : 'It’s an ick task'}</IckButton>
                      <button type="button" className="way-quiet" onClick={() => choose(t.id, 'waiting')}><Icon name="waiting" size={13} /> Waiting on something</button>
                    </>
                  )}
                  {choice === 'waiting' && (
                    <label className="left-waiting">
                      <Icon name="waiting" size={14} /> Waiting on
                      <input className="text-input" autoFocus={isOpen} placeholder="a reply from Sam" value={review.waitingOn[t.id] ?? ''} onChange={(e) => update({ waitingOn: { ...review.waitingOn, [t.id]: e.target.value } })} />
                    </label>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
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
      <label className="review-label" htmlFor="review-next">{isToday ? 'For tomorrow' : 'For today'}</label>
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
        {done.map((t) => <li key={t.id}><Icon name="check" weight={2} /> <span>{t.title}</span></li>)}
        {steps.map((t) => <li key={`s-${t.id}`}><Icon name="step" size={13} /> <span>{t.step} <span className="muted small">{t.title}</span></span></li>)}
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
