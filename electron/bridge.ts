// The surface the page sees as `window.intendwtr` (preload.ts), and the IPC
// channel names behind it. Types only, shared by main, preload and the page.

export interface RawResponse {
  status: number;
  etag: string | null;
  body: unknown;
}

export interface RawRequest {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface ConnectionInfo {
  port: number;
  tokenFound: boolean;
  enabledInConfig: boolean | null;
  configDir: string | null;
}

export interface Snapshot {
  tasks: unknown[];
  projects: unknown[];
  areas: unknown[];
}

export interface GoogleStatus {
  hasCredentials: boolean;
  signedIn: boolean;
  credentialsPath: string;
}

export interface GoogleCalendarInfo {
  id: string;
  name: string;
  color?: string;
  primary: boolean;
  writable: boolean;
}

export interface GoogleEvent {
  id: string;
  calendarId: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  recurring: boolean;
}

export type WindowName = 'triage' | 'strip';

export interface IntendwtrBridge {
  /** Which window this page is in. */
  window: WindowName;
  request: (req: RawRequest) => Promise<RawResponse>;
  connection: () => Promise<ConnectionInfo>;
  focusLimit: () => Promise<number | null>;
  snapshot: () => Promise<Snapshot | null>;
  switchTo: (to: WindowName) => Promise<void>;
  gcal: {
    status: () => Promise<GoogleStatus>;
    signIn: () => Promise<void>;
    signOut: () => Promise<void>;
    /** Asks for the downloaded OAuth client file and keeps a copy. Null if cancelled. */
    importCredentials: () => Promise<GoogleStatus | null>;
    calendars: () => Promise<GoogleCalendarInfo[]>;
    events: (calendarIds: string[], from: string, to: string) => Promise<GoogleEvent[]>;
    update: (calendarId: string, eventId: string, change: { title?: string; start?: string; end?: string }) => Promise<void>;
    split: (calendarId: string, eventId: string, at: string) => Promise<void>;
    setTaskList: (calendarId: string, eventId: string, lines: string[]) => Promise<void>;
  };
}

export const IPC = {
  request: 'mindwtr:request',
  connection: 'mindwtr:connection',
  focusLimit: 'mindwtr:focus-limit',
  snapshot: 'mindwtr:snapshot',
  switchTo: 'window:switch-to',
  gcalStatus: 'gcal:status',
  gcalSignIn: 'gcal:sign-in',
  gcalSignOut: 'gcal:sign-out',
  gcalImportCredentials: 'gcal:import-credentials',
  gcalCalendars: 'gcal:calendars',
  gcalEvents: 'gcal:events',
  gcalUpdate: 'gcal:update',
  gcalSplit: 'gcal:split',
  gcalSetTaskList: 'gcal:set-task-list',
} as const;
