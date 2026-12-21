import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { moveFocus, numberedBlocks } from '../calendar/blockKeys';
import { CALENDAR_CHANGED_KEY, formatTime, nowAndNext, useCalendar, type CalEvent } from '../calendar/events';
import { EditableTitle } from './EditableTitle';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { useStore } from '../state/store';
import { okToMarkDone } from './confirmDone';

function toTimeInput(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function fromTimeInput(base: Date, value: string): Date {
  const [h, m] = value.split(':').map(Number);
  const d = new Date(base);
  d.setHours(h, m, 0, 0);
  return d;
}

function useTick(ms: number) {
  const [, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((n) => n + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}

/** Connects (if signed in) and keeps today's events fresh. Call once per window. */
export function useCalendarSync() {
  const init = useCalendar((s) => s.init);
  const load = useCalendar((s) => s.load);
  useEffect(() => {
    void init();
    const id = setInterval(() => void load(), 5 * 60_000);
    // The other window changed something (an edit, sign-in, chosen calendars): catch up now.
    const onStorage = (event: StorageEvent) => {
      if (event.key === CALENDAR_CHANGED_KEY || event.key === 'intendwtr.calendars') void init();
    };
    window.addEventListener('storage', onStorage);
    // Back to the window after a while: catch up on changes made in Google Calendar.
    const onFocus = () => {
      const last = useCalendar.getState().lastSynced;
      if (!last || Date.now() - last.getTime() > 60_000) void load();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(id);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener('focus', onFocus);
    };
  }, [load, init]);
}

/** True when there is a calendar to show (Google connected, or the browser dev sample). */
export function useCalendarShown(): boolean {
  return useCalendar((s) => s.provider !== null);
}

/** Today's events. `editable`: work blocks can be renamed, moved and split. `compact`: now + next few. */
export function CalendarPanel({ editable, compact }: { editable?: boolean; compact?: boolean }) {
  const { events, error, provider, lastSynced, syncing, init } = useCalendar();
  useTick(60_000);
  const now = new Date();
  if (!provider) return null;

  if (compact) {
    const { current, upcoming } = nowAndNext(events, now);
    const shown = [...(current ? [current] : []), ...upcoming].slice(0, 3);
    return (
      <div className="cal compact">
        {shown.length === 0 && <p className="muted small">No more events today.</p>}
        {shown.map((e) => (
          <div key={e.id} className={`cal-event${e === current ? ' now' : ''}`}>
            <span className="cal-bar" style={{ background: e.color ?? 'var(--primary)' }} />
            <span className="cal-time">{e === current ? `now – ${formatTime(e.end)}` : formatTime(e.start)}</span>
            <span className="cal-title">{e.title}</span>
          </div>
        ))}
      </div>
    );
  }

  const numbers = new Map(numberedBlocks(events, now).map((e, i) => [e.id, i + 1]));
  // Between events: a "now" rule above the next one, so it's clear it hasn't started.
  const timed = events.filter((e) => !e.allDay);
  const running = timed.some((e) => e.start <= now && e.end > now);
  const gapBefore = running ? null : (timed.find((e) => e.start > now) ?? null);
  return (
    <div className="cal">
      <div className="cal-head">
        <h2 className="cal-head-title" title={`${provider.name}${lastSynced ? ` · updated ${formatTime(lastSynced)}` : ''}`}>Calendar</h2>
        <button
          className="icon-button small cal-sync"
          title="Sync now: fetch your calendars and today's events from Google"
          aria-label="Sync calendar now"
          disabled={syncing}
          onClick={() => void init()}
        >
          <span className={syncing ? 'spin' : undefined}>↻</span>
        </button>
      </div>
      {error && <p className="error-text">{error}</p>}
      {events.filter((e) => e.allDay).map((e) => (
        <div key={e.id} className="cal-event all-day"><span className="cal-title">{e.title}</span></div>
      ))}
      {events.filter((e) => !e.allDay).map((e) => {
        const num = editable ? numbers.get(e.id) : undefined;
        return (
          <Fragment key={e.id}>
            {e === gapBefore && <NowGap next={e} now={now} />}
            <EventRow
              event={e}
              num={num}
              editable={Boolean(editable && e.editable)}
              // Work blocks take tasks; once over, any event does, to log what you actually did then.
              holds={Boolean(editable && (e.editable || e.end <= now))}
              past={e.end <= now}
              now={e.start <= now && e.end > now}
            />
          </Fragment>
        );
      })}
    </div>
  );
}

function EventRow({ event, editable, holds, past, now, num }: { event: CalEvent; editable: boolean; holds: boolean; past: boolean; now: boolean; num?: number }) {
  const [picking, setPicking] = useState(false);
  const mainRef = useRef<HTMLDivElement>(null);
  const closePicker = (refocus: boolean) => {
    setPicking(false);
    if (refocus) mainRef.current?.focus();
  };
  const update = useCalendar((s) => s.update);
  const split = useCalendar((s) => s.split);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(event.title);
  const [start, setStart] = useState(toTimeInput(event.start));
  const [end, setEnd] = useState(toTimeInput(event.end));
  const mid = new Date((event.start.getTime() + event.end.getTime()) / 2);
  mid.setMinutes(Math.round(mid.getMinutes() / 15) * 15, 0, 0);
  const [splitAt, setSplitAt] = useState(toTimeInput(mid));

  const open = () => {
    setTitle(event.title);
    setStart(toTimeInput(event.start));
    setEnd(toTimeInput(event.end));
    setEditing(true);
  };

  const { setNodeRef, isOver } = useDroppable({ id: `block:${event.id}`, disabled: !holds });
  return (
    <div ref={setNodeRef} className={`cal-event${past ? ' past' : ''}${now ? ' now' : ''}${editable ? ' editable' : ''}${isOver ? ' drop-over' : ''}`}>
      <span className="cal-bar" style={{ background: event.color ?? 'var(--primary)' }} />
      {!editing ? (
        <div
          ref={mainRef}
          className="cal-main"
          {...(num
            ? {
                tabIndex: 0,
                'data-block-num': num,
                'aria-label': `Work block ${num}: ${formatTime(event.start)} ${event.title}. Enter to add tasks.`,
                onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
                  if (e.target !== e.currentTarget || e.ctrlKey || e.altKey || e.metaKey) return;
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    setPicking(true);
                  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                    e.preventDefault();
                    moveFocus(e.currentTarget, '[data-block-num]', e.key === 'ArrowDown' ? 1 : -1);
                  }
                },
              }
            : {})}
        >
          <span className="cal-time-row">
            {num && <span className="block-num" title={`Block ${num}: press ${num} on a task in Today, or type >${num} when adding one`}>{num}</span>}
            {editable ? (
              <button className="cal-time cal-time-button" onClick={open} title="Move, resize or split this work block">
                {formatTime(event.start)} – {formatTime(event.end)}
              </button>
            ) : (
              <span className="cal-time">{formatTime(event.start)} – {formatTime(event.end)}</span>
            )}
            {holds && !picking && (
              <button
                className="icon-button small block-add"
                title={past ? 'Log what you did in this time' : 'Add tasks to this block (Enter)'}
                aria-label={past ? 'Log tasks done in this time' : 'Add tasks to this block'}
                onClick={() => setPicking(true)}
              >
                +
              </button>
            )}
          </span>
          <EditableTitle className="cal-title" value={event.title} disabled={!editable} onSave={(next) => void update(event.id, { title: next })} />
          {holds && <BlockTasks eventId={event.id} />}
          {picking && <BlockPicker eventId={event.id} past={past} title={`${formatTime(event.start)} ${event.title}`} onClose={closePicker} />}
        </div>
      ) : (
        <div className="cal-edit">
          <input className="text-input" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Title" />
          <div className="cal-edit-row">
            <input className="text-input" type="time" value={start} onChange={(e) => setStart(e.target.value)} aria-label="Start" />
            <span>–</span>
            <input className="text-input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} aria-label="End" />
          </div>
          <div className="cal-edit-row">
            <button className="btn btn-muted btn-sm" onClick={() => { void split(event.id, fromTimeInput(event.start, splitAt)); setEditing(false); }}>Split at</button>
            <input className="text-input" type="time" value={splitAt} onChange={(e) => setSplitAt(e.target.value)} aria-label="Split at" />
          </div>
          <div className="actions">
            <button className="btn btn-muted btn-sm" onClick={() => setEditing(false)}>Cancel</button>
            <button
              className="btn btn-primary btn-sm"
              onClick={() => {
                void update(event.id, { title: title.trim() || event.title, start: fromTimeInput(event.start, start), end: fromTimeInput(event.start, end) });
                setEditing(false);
              }}
            >
              Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Time blocks: today's tasks planned in this work block. Drag one out to take it out of the block. */
function BlockTasks({ eventId }: { eventId: string }) {
  const day = useStore((s) => s.day);
  const tasks = useStore((s) => s.tasks);
  const ids = day.pick.filter((id) => day.blocks?.[id] === eventId);
  if (!ids.length) return null;
  const done = new Set(day.done);
  return (
    <ul className="block-tasks">
      {ids.map((id) => (
        <BlockTask key={id} id={id} done={done.has(id)} title={tasks.find((t) => t.id === id)?.title ?? day.doneTitles?.[id] ?? '(not found in Mindwtr)'} />
      ))}
    </ul>
  );
}

function BlockTask({ id, title, done }: { id: string; title: string; done: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `chip:${id}` });
  const complete = useStore((s) => s.complete);
  const reopen = useStore((s) => s.reopen);
  const online = useStore((s) => s.connection === 'online');
  const toggle = async () => {
    if (done) return void reopen(id);
    const task = useStore.getState().tasks.find((t) => t.id === id);
    if (task && !(await okToMarkDone(task))) return;
    void complete(id);
  };
  return (
    <li ref={setNodeRef} className={`block-task${done ? ' done' : ''}${isDragging ? ' dragging' : ''}`} title="Drag to another block, or out to take it out" {...attributes} {...listeners}>
      <button
        className={`block-check${done ? ' on' : ''}`}
        role="checkbox"
        aria-checked={done}
        aria-label={done ? `Not done: ${title}` : `Done: ${title}`}
        title={done ? 'Not done after all? Uncheck it' : 'Mark done'}
        disabled={!online}
        // Not a drag handle: the row's drag listeners mustn't see clicks or Space/Enter here.
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        onClick={() => void toggle()}
      >
        {done && (
          <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden>
            <path d="M2.5 6.2 5 8.6 9.5 3.6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
      <span className="block-task-title">{title}</span>
    </li>
  );
}

/**
 * Fill a block from the calendar side: today's tasks not yet in a block, type
 * to filter, Enter adds the highlighted one and stays open for the next.
 * Enter with no match adds the text as a new task. Esc closes.
 */
function BlockPicker({ eventId, title, past, onClose }: { eventId: string; title: string; past: boolean; onClose: (refocus: boolean) => void }) {
  const day = useStore((s) => s.day);
  const tasks = useStore((s) => s.tasks);
  const assignBlock = useStore((s) => s.assignBlock);
  const quickAdd = useStore((s) => s.quickAdd);
  const online = useStore((s) => s.connection === 'online');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const q = query.trim().toLowerCase();
  const options = useMemo(() => {
    const done = new Set(day.done);
    const byId = new Map(tasks.map((t) => [t.id, t]));
    // A past event also offers what's already done: logging what happened then.
    const title = (id: string) => byId.get(id)?.title ?? (done.has(id) ? day.doneTitles?.[id] : undefined);
    return day.pick
      .filter((id) => (past || !done.has(id)) && !day.blocks?.[id] && title(id))
      .map((id) => ({ id, title: title(id)!, done: done.has(id) }))
      .filter((o) => !q || o.title.toLowerCase().includes(q));
  }, [day, tasks, q, past]);
  const current = Math.min(selected, Math.max(options.length - 1, 0));

  const addNew = async () => {
    const text = query.trim();
    if (!text || !online) return;
    setQuery('');
    try {
      const task = await quickAdd(text, {});
      assignBlock(task.id, eventId);
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose(true);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (options.length) setSelected((current + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const pick = options[current];
      if (pick) {
        assignBlock(pick.id, eventId);
        setQuery('');
      } else {
        void addNew();
      }
    }
  };

  return (
    <div
      ref={boxRef}
      className="block-picker"
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={(e) => {
        if (!boxRef.current?.contains(e.relatedTarget as Node | null)) onClose(false);
      }}
    >
      <span className="block-picker-head">Add to {title}</span>
      <input
        ref={inputRef}
        autoFocus
        className="text-input"
        value={query}
        placeholder="Type to filter, Enter to add"
        aria-label={`Add tasks to ${title}`}
        onChange={(e) => {
          setQuery(e.target.value);
          setSelected(0);
          setError(null);
        }}
        onKeyDown={onKeyDown}
      />
      <ul className="block-picker-list" role="listbox" aria-label="Today's tasks not in a block">
        {options.map((o, i) => (
          <li key={o.id} role="option" aria-selected={i === current}>
            <button
              tabIndex={-1}
              className={`block-picker-option${i === current ? ' active' : ''}`}
              onMouseEnter={() => setSelected(i)}
              onClick={() => {
                assignBlock(o.id, eventId);
                inputRef.current?.focus();
              }}
            >
              {o.done ? '✓ ' : ''}
              {o.title}
            </button>
          </li>
        ))}
      </ul>
      {!options.length && q && online && <p className="muted small">Enter adds “{query.trim()}” as a new task in this block.</p>}
      {!options.length && !q && <p className="muted small">Every task in Today is in a block{past ? ' or event' : ''}. Type to add a new one.</p>}
      {error && <p className="error-text small">{error}</p>}
      <span className="muted small">↑↓ to move · Enter to add · Esc to close</span>
    </div>
  );
}

/** The free time before the next event: a thin rule marking now. */
function NowGap({ next, now }: { next: CalEvent; now: Date }) {
  const minutes = Math.max(1, Math.round((next.start.getTime() - now.getTime()) / 60_000));
  const free = minutes >= 60 ? `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}` : `${minutes} min`;
  return <div className="now-gap" role="separator" title={`Now · ${free} until ${next.title}`} aria-label={`Now: ${free} until ${next.title}`} />;
}
