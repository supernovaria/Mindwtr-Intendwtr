import { useEffect, useState } from 'react';
import { CALENDAR_CHANGED_KEY, formatTime, nowAndNext, useCalendar, type CalEvent } from '../calendar/events';
import { EditableTitle } from './EditableTitle';
import { useDraggable, useDroppable } from '@dnd-kit/core';
import { useStore } from '../state/store';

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

  return (
    <div className="cal">
      <div className="cal-head">
        <h2>Calendar</h2>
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
      <p className="muted small">
        {provider.name}
        {lastSynced && ` · updated ${formatTime(lastSynced)}`}
      </p>
      {error && <p className="error-text">{error}</p>}
      {events.filter((e) => e.allDay).map((e) => (
        <div key={e.id} className="cal-event all-day"><span className="cal-title">{e.title}</span></div>
      ))}
      {events.filter((e) => !e.allDay).map((e) => (
        <EventRow key={e.id} event={e} editable={Boolean(editable && e.editable)} past={e.end <= now} now={e.start <= now && e.end > now} />
      ))}
    </div>
  );
}

function EventRow({ event, editable, past, now }: { event: CalEvent; editable: boolean; past: boolean; now: boolean }) {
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

  const { setNodeRef, isOver } = useDroppable({ id: `block:${event.id}`, disabled: !editable || past });
  return (
    <div ref={setNodeRef} className={`cal-event${past ? ' past' : ''}${now ? ' now' : ''}${editable ? ' editable' : ''}${isOver ? ' drop-over' : ''}`}>
      <span className="cal-bar" style={{ background: event.color ?? 'var(--primary)' }} />
      {!editing ? (
        <div className="cal-main">
          {editable ? (
            <button className="cal-time cal-time-button" onClick={open} title="Move, resize or split this work block">
              {formatTime(event.start)} – {formatTime(event.end)}
            </button>
          ) : (
            <span className="cal-time">{formatTime(event.start)} – {formatTime(event.end)}</span>
          )}
          <EditableTitle className="cal-title" value={event.title} disabled={!editable} onSave={(next) => void update(event.id, { title: next })} />
          {editable && <BlockTasks eventId={event.id} />}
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
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `chip:${id}`, disabled: done });
  return (
    <li ref={setNodeRef} className={`block-task${done ? ' done' : ''}${isDragging ? ' dragging' : ''}`} title={done ? undefined : 'Drag out to take it out of this block'} {...attributes} {...listeners}>
      {done ? '✓ ' : ''}
      {title}
    </li>
  );
}
