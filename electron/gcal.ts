// Google Calendar from the main process: OAuth for an installed app (loopback
// redirect + PKCE), today's events, and editing work blocks.
//
// Files in the app's userData folder, never in the repo:
//   credentials.json   the "Desktop app" OAuth client Emily downloads
//   google-token.bin   refresh + access token after signing in, encrypted with
//                      Electron safeStorage (Windows DPAPI, the macOS Keychain,
//                      or the Linux keyring)
//
// Recurring events are listed with singleEvents=true, so every occurrence has
// its own id; editing that id changes only that occurrence.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { GoogleCalendarInfo, GoogleEvent, GoogleStatus } from './bridge';
import { safeStorage } from 'electron';
import { withTaskList } from '../src/shared/taskList';
import { checkSplit, checkTimes, isOwnBlock, type EventPeople } from '../src/shared/blockRules';

const SCOPES = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly';
const API = 'https://www.googleapis.com/calendar/v3';
const SIGN_IN_TIMEOUT_MS = 5 * 60_000;

interface Client {
  client_id: string;
  client_secret?: string;
  auth_uri?: string;
  token_uri?: string;
}

interface Token {
  access_token: string;
  refresh_token?: string;
  /** ms since epoch */
  expires_at: number;
}

const b64url = (buf: Buffer) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Without a keyring, Linux "encrypts" with a fixed password; that doesn't count. */
const canEncrypt = () => safeStorage.isEncryptionAvailable() && (process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text');

/** Encrypts for this user account, or says why it can't. `what` is e.g. "the Google sign-in". */
export function sealText(text: string, what: string): Buffer {
  if (!canEncrypt()) {
    throw new Error(
      process.platform === 'linux'
        ? `Can't store ${what} securely: no keyring found. Install GNOME Keyring or KWallet, log in again, then retry.`
        : `Can't store ${what} securely on this computer`,
    );
  }
  return safeStorage.encryptString(text);
}

export class GoogleCalendar {
  constructor(
    private readonly dir: string,
    private readonly openExternal: (url: string) => Promise<void>,
  ) {}

  private get credentialsPath() {
    return join(this.dir, 'credentials.json');
  }
  private get tokenPath() {
    return join(this.dir, 'google-token.bin');
  }
  /** Plain-text token file from before encryption; read once, then replaced. */
  private get legacyTokenPath() {
    return join(this.dir, 'google-token.json');
  }

  status(): GoogleStatus {
    return { hasCredentials: existsSync(this.credentialsPath), signedIn: existsSync(this.tokenPath) || existsSync(this.legacyTokenPath), credentialsPath: this.credentialsPath };
  }

  private client(): Client {
    let file: { installed?: Client; web?: Client };
    try {
      file = JSON.parse(readFileSync(this.credentialsPath, 'utf8'));
    } catch {
      throw new Error(`Put credentials.json in ${this.dir}`);
    }
    const c = file.installed ?? file.web;
    if (!c?.client_id) throw new Error('credentials.json has no "installed" client');
    return c;
  }

  /** Opens Google's consent page and waits for the redirect to a one-off loopback port. */
  async signIn(): Promise<void> {
    const c = this.client();
    const verifier = b64url(randomBytes(48));
    const state = b64url(randomBytes(18));
    const challenge = b64url(createHash('sha256').update(verifier).digest());

    const { code, redirect } = await new Promise<{ code: string; redirect: string }>((resolve, reject) => {
      const server = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const code = url.searchParams.get('code');
        const ok = url.searchParams.get('state') === state && code;
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(ok ? 'Intendwtr is connected to Google Calendar. You can close this tab.' : "Sign-in didn't work. Go back to Intendwtr and try again.");
        if (ok) {
          finish();
          resolve({ code: code!, redirect });
        } else if (url.searchParams.get('error')) {
          finish();
          reject(new Error('Google sign-in was cancelled'));
        }
      });
      let redirect = '';
      const timer = setTimeout(() => {
        finish();
        reject(new Error('Sign-in timed out'));
      }, SIGN_IN_TIMEOUT_MS);
      const finish = () => {
        clearTimeout(timer);
        server.close();
      };
      server.listen(0, '127.0.0.1', () => {
        redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        const auth = new URL(c.auth_uri ?? 'https://accounts.google.com/o/oauth2/v2/auth');
        auth.search = new URLSearchParams({
          client_id: c.client_id,
          redirect_uri: redirect,
          response_type: 'code',
          scope: SCOPES,
          code_challenge: challenge,
          code_challenge_method: 'S256',
          state,
          access_type: 'offline',
          prompt: 'consent',
        }).toString();
        void this.openExternal(auth.toString());
      });
    });

    const form: Record<string, string> = { code, client_id: c.client_id, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier };
    if (c.client_secret) form.client_secret = c.client_secret;
    this.saveToken(await this.tokenRequest(c, form));
  }

  /** Checks a downloaded OAuth client file and copies it in as credentials.json. */
  importCredentials(source: string): GoogleStatus {
    let file: { installed?: Client; web?: Client };
    try {
      file = JSON.parse(readFileSync(source, 'utf8'));
    } catch {
      throw new Error('That file is not valid JSON.');
    }
    const c = file.installed ?? file.web;
    if (!c?.client_id) throw new Error('That file has no OAuth client in it. Download the JSON of a "Desktop app" OAuth client.');
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.credentialsPath, JSON.stringify(file, null, 2));
    rmSync(this.tokenPath, { force: true });
    rmSync(this.legacyTokenPath, { force: true }); // a sign-in belongs to the old client
    return this.status();
  }

  signOut(): void {
    rmSync(this.tokenPath, { force: true });
    rmSync(this.legacyTokenPath, { force: true });
  }

  private async tokenRequest(c: Client, form: Record<string, string>, oldRefresh?: string): Promise<Token> {
    const res = await fetch(c.token_uri ?? 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form),
    });
    const json = (await res.json()) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; error_description?: string };
    if (!json.access_token) throw new Error(`Google: ${json.error_description ?? json.error ?? 'no token'}`);
    return {
      access_token: json.access_token,
      refresh_token: json.refresh_token ?? oldRefresh,
      expires_at: Date.now() + ((json.expires_in ?? 3600) - 60) * 1000,
    };
  }

  private saveToken(token: Token) {
    const sealed = sealText(JSON.stringify(token), 'the Google sign-in');
    mkdirSync(this.dir, { recursive: true });
    writeFileSync(this.tokenPath, sealed);
    rmSync(this.legacyTokenPath, { force: true });
  }

  private readToken(): Token {
    if (existsSync(this.tokenPath)) return JSON.parse(safeStorage.decryptString(readFileSync(this.tokenPath)));
    const legacy = JSON.parse(readFileSync(this.legacyTokenPath, 'utf8')) as Token;
    this.saveToken(legacy); // encrypt it and remove the plain copy
    return legacy;
  }

  private async accessToken(): Promise<string> {
    let token: Token;
    try {
      token = this.readToken();
    } catch {
      throw new Error('Not signed in to Google');
    }
    if (token.expires_at > Date.now()) return token.access_token;
    if (!token.refresh_token) throw new Error('Google sign-in expired; sign in again');
    const c = this.client();
    const form: Record<string, string> = { refresh_token: token.refresh_token, client_id: c.client_id, grant_type: 'refresh_token' };
    if (c.client_secret) form.client_secret = c.client_secret;
    const fresh = await this.tokenRequest(c, form, token.refresh_token);
    this.saveToken(fresh);
    return fresh.access_token;
  }

  private async call<T>(method: string, url: string, body?: unknown): Promise<T> {
    const res = await fetch(url, {
      method,
      headers: { Authorization: `Bearer ${await this.accessToken()}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15_000),
    });
    const json = (await res.json().catch(() => null)) as T & { error?: { message?: string } };
    if (!res.ok) throw new Error(`Google Calendar: ${json?.error?.message ?? res.status}`);
    return json;
  }

  async calendars(): Promise<GoogleCalendarInfo[]> {
    type Item = { id: string; summary?: string; summaryOverride?: string; backgroundColor?: string; primary?: boolean; accessRole?: string };
    const v = await this.call<{ items?: Item[] }>('GET', `${API}/users/me/calendarList?minAccessRole=reader`);
    return (v.items ?? []).map((c) => ({
      id: c.id,
      name: c.summaryOverride ?? c.summary ?? c.id,
      color: c.backgroundColor,
      primary: Boolean(c.primary),
      writable: c.accessRole === 'owner' || c.accessRole === 'writer',
    }));
  }

  async events(calendarIds: string[], from: string, to: string): Promise<GoogleEvent[]> {
    type Item = EventPeople & { id: string; status?: string; summary?: string; recurringEventId?: string; start: { dateTime?: string; date?: string }; end: { dateTime?: string; date?: string } };
    const out: GoogleEvent[] = [];
    for (const id of calendarIds) {
      const q = new URLSearchParams({ singleEvents: 'true', orderBy: 'startTime', timeMin: from, timeMax: to, maxResults: '100' });
      const v = await this.call<{ items?: Item[] }>('GET', `${API}/calendars/${encodeURIComponent(id)}/events?${q}`);
      for (const e of v.items ?? []) {
        if (e.status === 'cancelled') continue;
        out.push({
          id: e.id,
          calendarId: id,
          title: e.summary ?? '(no title)',
          start: e.start.dateTime ?? e.start.date ?? '',
          end: e.end.dateTime ?? e.end.date ?? '',
          allDay: Boolean(e.start.date),
          recurring: Boolean(e.recurringEventId),
          ownBlock: isOwnBlock(e),
        });
      }
    }
    return out;
  }

  /** Writes today's tasks for a work block into its description, between markers; the rest of the description is kept. */
  async setTaskList(calendarId: string, eventId: string, lines: string[]): Promise<void> {
    const clean = lines.filter((l) => typeof l === 'string').slice(0, 50).map((l) => l.slice(0, 300));
    const event = await this.call<{ description?: string }>('GET', this.eventUrl(calendarId, eventId));
    const description = withTaskList(event.description, clean);
    if (description === (event.description ?? '')) return;
    await this.call('PATCH', this.eventUrl(calendarId, eventId), { description });
  }

  private eventUrl(calendarId: string, eventId: string) {
    return `${API}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`;
  }

  async update(calendarId: string, eventId: string, change: { title?: string; start?: string; end?: string }): Promise<void> {
    const body: Record<string, unknown> = {};
    if (change.title) body.summary = change.title;
    if (change.start) body.start = { dateTime: change.start };
    if (change.end) body.end = { dateTime: change.end };
    if (change.start || change.end) {
      const current = await this.call<{ start: { dateTime?: string }; end: { dateTime?: string } }>('GET', this.eventUrl(calendarId, eventId));
      checkTimes(new Date(change.start ?? current.start.dateTime ?? ''), new Date(change.end ?? current.end.dateTime ?? ''));
    }
    await this.call('PATCH', this.eventUrl(calendarId, eventId), body);
  }

  /**
   * Split: the original ends at `at`; a copy (title, description, colour,
   * location) runs from `at` to the original end. For a recurring event only
   * this occurrence is shortened, and the copy is a one-off event.
   */
  async split(calendarId: string, eventId: string, at: string): Promise<void> {
    type Ev = Record<string, unknown> & { start: { timeZone?: string; dateTime?: string }; end: { timeZone?: string; dateTime?: string } };
    const original = await this.call<Ev>('GET', this.eventUrl(calendarId, eventId));
    if (!original.start.dateTime || !original.end.dateTime) throw new Error("All-day events can't be split");
    checkSplit(new Date(original.start.dateTime), new Date(original.end.dateTime), new Date(at));
    const atTime = (tz?: string) => ({ dateTime: at, ...(tz ? { timeZone: tz } : {}) });
    const copy: Record<string, unknown> = {};
    for (const key of ['summary', 'description', 'colorId', 'location', 'transparency', 'visibility']) {
      if (original[key] != null) copy[key] = original[key];
    }
    copy.start = atTime(original.start.timeZone);
    copy.end = original.end;
    // Second half first: if that fails, nothing has changed. Shortening the
    // original only after the copy exists means a failure can't lose time.
    await this.call('POST', `${API}/calendars/${encodeURIComponent(calendarId)}/events`, copy);
    await this.call('PATCH', this.eventUrl(calendarId, eventId), { end: atTime(original.end.timeZone) });
  }
}
