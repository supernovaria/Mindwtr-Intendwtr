// "Connect your calendar": the two ways to do it side by side, with what each
// one can and can't do, how long it takes, and all the steps folded away.
import { useEffect, useRef, useState } from 'react';
import { useCalendar } from '../calendar/events';
import { useOverlay } from '../state/overlay';
import { Dialog, DialogHead } from './BreakDown';
import { CalendarChoice } from './CalendarSettings';
import { Icon } from './icons';
import { useReturnFocus } from './useReturnFocus';

const Out = ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to} target="_blank" rel="noreferrer">{children}</a>;

function Can({ yes = [], no = [] }: { yes?: string[]; no?: string[] }) {
  return (
    <ul className="connect-can">
      {yes.map((t) => <li key={t}><Icon name="check" size={14} /><span className="sr-only">Yes: </span>{t}</li>)}
      {no.map((t) => <li key={t} className="no"><Icon name="close" size={14} /><span className="sr-only">No: </span>{t}</li>)}
    </ul>
  );
}

const Steps = ({ children }: { children: React.ReactNode }) => (
  <details className="connect-steps">
    <summary><Icon name="forward" size={14} /> Here are all the steps</summary>
    {children}
  </details>
);

export function ConnectCalendar() {
  const close = useOverlay((s) => s.close);
  const { google, linked, events } = useCalendar();
  const [done, setDone] = useState<null | 'link' | 'google'>(null);
  useReturnFocus();

  if (done) {
    const n = events.length;
    return (
      <Dialog label="Calendar connected" onClose={close}>
        <DialogHead title="Calendar connected" task={n ? `${n} event${n === 1 ? '' : 's'} today` : 'Nothing in it today'} onClose={close} />
        {done === 'link' ? (
          <ul className="connect-linked">
            {linked.map((c) => <li key={c.id}><span className="dot" style={{ background: c.color }} />{c.name}</li>)}
          </ul>
        ) : (
          <CalendarChoice />
        )}
        <div className="dialog-foot">
          {done === 'link' ? <button type="button" className="quiet-button" onClick={() => setDone(null)}><Icon name="plus" size={16} /> Another calendar</button> : <span />}
          <button type="button" autoFocus className="btn btn-primary btn-large" onClick={close}>Done</button>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog wide label="Connect your calendar" onClose={close}>
      <DialogHead title="Connect your calendar" task="Two ways to do it. You can switch later in Settings." onClose={close} />
      <div className="connect-ways">
        <LinkWay more={linked.length > 0} onDone={() => setDone('link')} />
        <GoogleWay ready={Boolean(google?.hasCredentials)} replaces={linked.length > 0} onDone={() => setDone('google')} />
      </div>
    </Dialog>
  );
}

function LinkWay({ more, onDone }: { more: boolean; onDone: () => void }) {
  const addLink = useCalendar((s) => s.addLink);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const gone = useGone();
  const connect = async () => {
    if (!link.trim() || busy) return;
    setBusy(true);
    setProblem(null);
    try {
      await addLink(link);
      if (!gone.current) onDone();
    } catch (error) {
      if (gone.current) return;
      setProblem(error instanceof Error ? error.message : String(error));
      field.current?.focus();
    } finally {
      if (!gone.current) setBusy(false);
    }
  };
  return (
    <section className="connect-way" aria-labelledby="connect-link">
      <h2 id="connect-link">Private link <span className="connect-tag">Easiest</span></h2>
      <p className="connect-time">About 2 minutes for one calendar</p>
      <p>Paste a secret link from your calendar’s settings. Intendwtr can read that calendar, but not change it.</p>
      <Can
        yes={['See your day in every view', 'Plan tasks into your own work blocks (saved in Intendwtr only)', 'Works with Google, and other calendars that give you an .ics link']}
        no={['Move, rename or split work blocks', 'Write a block’s tasks into the calendar event', 'Add a whole account at once: each calendar in it needs its own link']}
      />
      <Steps>
        <ol>
          <li>On a computer, open <Out to="https://calendar.google.com/calendar/r/settings">Google Calendar’s settings</Out>.</li>
          <li>On the left, under <strong>Settings for my calendars</strong>, click the calendar you want.</li>
          <li>Scroll down to <strong>Integrate calendar</strong>.</li>
          <li>Copy the <strong>Secret address in iCal format</strong>. It ends in <em>.ics</em>.</li>
          <li>Paste it below and click Connect. Do the same for each further calendar.</li>
        </ol>
        <p>No secret address there? A work or school account may have it switched off.</p>
        <p>Treat the link like a password: anyone who has it can read that calendar. Intendwtr keeps it encrypted on this computer. To make it stop working, click <strong>Reset</strong> next to it in Google Calendar.</p>
      </Steps>
      <form className="connect-act" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
        <input
          ref={field}
          autoFocus
          className="text-input"
          value={link}
          onChange={(e) => { setLink(e.target.value); setProblem(null); }}
          placeholder="https://calendar.google.com/…/basic.ics"
          aria-label="Private calendar link"
          aria-describedby={problem ? 'connect-problem' : undefined}
          spellCheck={false}
          autoComplete="off"
        />
        <button type="submit" className="btn btn-primary" disabled={!link.trim() || busy}>{busy ? 'Checking…' : more ? 'Add' : 'Connect'}</button>
      </form>
      {problem && <p id="connect-problem" className="dialog-problem" role="alert">{problem}</p>}
    </section>
  );
}

function GoogleWay({ ready, replaces, onDone }: { ready: boolean; replaces: boolean; onDone: () => void }) {
  const { signIn, importCredentials } = useCalendar();
  const [busy, setBusy] = useState<null | 'import' | 'signin'>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const gone = useGone();
  const run = async (what: 'import' | 'signin') => {
    setBusy(what);
    setProblem(null);
    await (what === 'import' ? importCredentials() : signIn());
    if (gone.current) return;
    setBusy(null);
    const { google, error } = useCalendar.getState();
    if (what === 'signin' && google?.signedIn && !error) onDone();
    else setProblem(error);
  };
  return (
    <section className="connect-way" aria-labelledby="connect-google">
      <h2 id="connect-google">Full Google connection</h2>
      <p className="connect-time">About 15 minutes, once</p>
      <p>Connect through a free Google project of your own. Setting that up means clicking through Google’s developer pages.</p>
      <Can
        yes={['Everything the private link does', 'Move, rename and split work blocks', 'Write a block’s tasks into the calendar event', 'Pick from all calendars in your account at once']}
        no={['Calendars outside Google']}
      />
      <Steps>
        <ol>
          <li><Out to="https://console.cloud.google.com/projectcreate">Create a project</Out> in Google Cloud. Any name will do.</li>
          <li>Open the <Out to="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com">Google Calendar API</Out> and click <strong>Enable</strong>.</li>
          <li>Open <Out to="https://console.cloud.google.com/auth/overview">Google Auth Platform</Out> and click <strong>Get started</strong>. Enter a name and your email address, and choose <strong>External</strong>.</li>
          <li>Under <Out to="https://console.cloud.google.com/auth/audience">Audience</Out>, click <strong>Publish app</strong>. Otherwise Google signs you out every 7 days. You don’t need to have it verified.</li>
          <li>Under <Out to="https://console.cloud.google.com/auth/clients">Clients</Out>, create a client of the type <strong>Desktop app</strong> and download its JSON file right away.</li>
          <li>Choose that file below, then click <strong>Connect Google Calendar</strong>.</li>
          <li>Google warns that the app isn’t verified. That is your own project: click <strong>Advanced</strong>, then continue.</li>
        </ol>
        <p>Google shows the email address from step 3 when you sign in. Only you see it, because nobody else uses your project.</p>
      </Steps>
      <div className="connect-act stacked">
        {ready ? (
          <>
            <button type="button" className="btn btn-muted" disabled={busy !== null} onClick={() => void run('signin')}>{busy === 'signin' ? 'Finish signing in in your browser…' : 'Connect Google Calendar'}</button>
            <button type="button" className="link-button" disabled={busy !== null} onClick={() => void run('import')}>Use a different file</button>
          </>
        ) : (
          <button type="button" className="btn btn-muted" disabled={busy !== null} onClick={() => void run('import')}>{busy === 'import' ? 'Choosing…' : 'Choose the downloaded file…'}</button>
        )}
      </div>
      {replaces && <p className="connect-time">This takes the place of your private links.</p>}
      {problem && <p className="dialog-problem" role="alert">{problem}</p>}
    </section>
  );
}

/** True once the dialog is closed: signing in can take minutes in the browser. */
function useGone() {
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
    };
  }, []);
  return gone;
}
