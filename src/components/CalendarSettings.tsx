// The calendar in Settings: connect one (ConnectCalendar has the two ways),
// choose what to show, disconnect.
import { useState } from 'react';
import { useCalendar } from '../calendar/events';
import { isDesktop } from '../backend/transport';
import { useOverlay } from '../state/overlay';

/** Signed in to Google: which of its calendars to show. */
export function CalendarChoice() {
  const { calendars, chosen, setChosen } = useCalendar();
  return (
    <>
      <span className="small">Calendars to show:</span>
      <div className="cal-settings-list">
        {calendars.map((c) => (
          <label key={c.id} className="settings-row small">
            <input
              type="checkbox"
              checked={chosen.includes(c.id)}
              onChange={(e) => void setChosen(e.target.checked ? [...chosen, c.id] : chosen.filter((x) => x !== c.id))}
            />
            <span className="dot" style={{ background: c.color }} />
            <span>{c.name}</span>
          </label>
        ))}
      </div>
    </>
  );
}

export function CalendarSettings({ onLeave }: { onLeave: () => void }) {
  const { google, linked, error, signOut, removeLink, clearLinks } = useCalendar();
  const [removing, setRemoving] = useState<string | null>(null);

  if (!isDesktop) return <p className="muted small">Connecting a calendar works in the desktop app.</p>;
  if (!google) return error ? <p className="error-text small">{error}</p> : <p className="muted small">Checking…</p>;

  const connect = () => {
    onLeave();
    useOverlay.getState().open({ kind: 'calendar' });
  };
  const errorLine = error && <p className="error-text small">{error}</p>;

  if (google.signedIn) {
    return (
      <div className="gcal-setup">
        <CalendarChoice />
        <button className="link-button" onClick={() => void signOut()}>Disconnect Google Calendar</button>
        {errorLine}
      </div>
    );
  }

  if (linked.length) {
    return (
      <div className="gcal-setup">
        <span className="small">Connected by private link (read only):</span>
        <div className="cal-settings-list">
          {linked.map((c) => (
            <div key={c.id} className="settings-row small">
              <span className="dot" style={{ background: c.color }} />
              <span className="linked-name">{c.name}</span>
              <button
                className="link-button"
                disabled={removing !== null}
                aria-label={`Disconnect ${c.name}`}
                onClick={async () => {
                  setRemoving(c.id);
                  await removeLink(c.id);
                  setRemoving(null);
                }}
              >
                Disconnect
              </button>
            </div>
          ))}
        </div>
        <button className="btn btn-muted btn-sm" onClick={connect}>Add or change connection…</button>
        {errorLine}
      </div>
    );
  }

  return (
    <div className="gcal-setup">
      <button className="btn btn-primary btn-sm" onClick={connect}>Connect calendar…</button>
      {errorLine}
      {error?.startsWith("Couldn't read the saved calendar links") && <button className="link-button" onClick={() => void clearLinks()}>Forget saved calendar links</button>}
    </div>
  );
}
