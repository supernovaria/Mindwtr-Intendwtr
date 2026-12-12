// Google Calendar setup, inside Settings: add the OAuth client file, connect,
// choose calendars, disconnect.
import { useState } from 'react';
import { useCalendar } from '../calendar/events';
import { isDesktop } from '../backend/transport';

const CONSOLE_URL = 'https://console.cloud.google.com/apis/credentials';

export function CalendarSettings() {
  const { google, calendars, chosen, error, signIn, signOut, setChosen, importCredentials } = useCalendar();
  const [busy, setBusy] = useState<null | 'import' | 'signin'>(null);
  const run = async (what: 'import' | 'signin', action: () => Promise<void>) => {
    setBusy(what);
    try {
      await action();
    } finally {
      setBusy(null);
    }
  };

  if (!isDesktop) return <p className="muted small">Google Calendar works in the desktop app.</p>;
  if (!google) return <p className="muted small">Checking…</p>;

  const errorLine = error && <p className="error-text small">{error}</p>;

  if (!google.hasCredentials) {
    return (
      <div className="gcal-setup">
        <p className="small">Intendwtr needs its own Google OAuth client (free, one-off):</p>
        <ol className="gcal-steps small">
          <li>
            In <a href={CONSOLE_URL} target="_blank" rel="noreferrer">Google Cloud Console</a>, create a project and enable the <strong>Google Calendar API</strong>.
          </li>
          <li>Set up the OAuth consent screen (External) and add your Google account as a test user.</li>
          <li>Create credentials → OAuth client ID → <strong>Desktop app</strong>, then download the JSON.</li>
          <li>Publish the app (“In production”), or Google signs you out every 7 days. No verification needed.</li>
        </ol>
        <button className="btn btn-muted btn-sm" disabled={busy !== null} onClick={() => void run('import', importCredentials)}>
          {busy === 'import' ? 'Choosing…' : 'Choose the downloaded file…'}
        </button>
        {errorLine}
      </div>
    );
  }

  if (!google.signedIn) {
    return (
      <div className="gcal-setup">
        <button className="btn btn-primary btn-sm" disabled={busy !== null} onClick={() => void run('signin', signIn)}>
          {busy === 'signin' ? 'Finish signing in in your browser…' : 'Connect Google Calendar'}
        </button>
        <button className="link-button" disabled={busy !== null} onClick={() => void run('import', importCredentials)}>
          Use a different OAuth client file
        </button>
        {errorLine}
      </div>
    );
  }

  return (
    <div className="gcal-setup">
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
      <button className="link-button" onClick={() => void signOut()}>Disconnect Google Calendar</button>
      {errorLine}
    </div>
  );
}
