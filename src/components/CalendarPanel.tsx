import { useEffect, useState } from 'react';
import { formatTime, nowAndNext, useCalendar, type CalEvent } from '../calendar/events';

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

/** Today's events. `editable`: work blocks can be renamed, moved and split. `compact`: now + next few. */
export function CalendarPanel({ editable, compact }: { editable?: boolean; compact?: boolean }) {
  const { events, error, load, provider, init } = useCalendar();
  useTick(60_000);
  useEffect(() => {
    void init().then(() => load());
    const id = setInterval(() => void load(), 5 * 60_000);
    return () => clearInterval(id);
  }, [load, init]);
  const now = new Date();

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
      <h2>Calendar</h2>
      <p className="muted small">{provider.name}</p>
      <CalendarSettings />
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

  return (
    <div className={`cal-event${past ? ' past' : ''}${now ? ' now' : ''}${editable ? ' editable' : ''}`}>
      <span className="cal-bar" style={{ background: event.color ?? 'var(--primary)' }} />
      {!editing ? (
        <button className="cal-main" onClick={editable ? open : undefined} disabled={!editable} title={editable ? 'Edit work block' : undefined}>
          <span className="cal-time">{formatTime(event.start)} – {formatTime(event.end)}</span>
          <span className="cal-title">{event.title}</span>
        </button>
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

function CalendarSettings() {
  const { google, calendars, chosen, signIn, signOut, setChosen } = useCalendar();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!google) return null;
  if (!google.hasCredentials) {
    return <p className="muted small">To connect Google Calendar, put <code>credentials.json</code> in <code>{google.credentialsPath.replace(/[\\/]credentials\.json$/, '')}</code> and restart.</p>;
  }
  if (!google.signedIn) {
    return (
      <button className="btn btn-muted btn-sm" disabled={busy} onClick={async () => { setBusy(true); await signIn(); setBusy(false); }}>
        {busy ? 'Waiting for Google sign-in in your browser…' : 'Connect Google Calendar'}
      </button>
    );
  }
  return (
    <div className="cal-settings">
      <button className="link-button" onClick={() => setOpen(!open)}>{open ? 'Done' : 'Choose calendars'}</button>
      {open && (
        <div className="cal-settings-list">
          {calendars.map((c) => (
            <label key={c.id} className="checkbox">
              <input
                type="checkbox"
                checked={chosen.includes(c.id)}
                onChange={(e) => void setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))}
              />
              <span className="dot" style={{ background: c.color }} /> {c.name}
            </label>
          ))}
          <button className="link-button" onClick={() => void signOut()}>Disconnect Google</button>
        </div>
      )}
    </div>
  );
}
