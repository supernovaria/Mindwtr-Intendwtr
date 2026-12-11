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
  /** Made by you with no other guests: a work block, not a meeting. */
  ownBlock: boolean;
}

export type WindowName = 'triage' | 'strip';

export interface AppSettings {
  /** Global shortcut that opens quick add (Electron accelerator), '' for none. */
  quickAddHotkey: string;
  /** Start with Windows. */
  openAtLogin: boolean;
  /** False with the Vite dev server (`npm run dev`), which won't be running at login. */
  canOpenAtLogin: boolean;
}

export interface IntendwtrBridge {
  /** Which window this page is in. */
  window: WindowName;
  request: (req: RawRequest) => Promise<RawResponse>;
  connection: () => Promise<ConnectionInfo>;
  focusLimit: () => Promise<number | null>;
  snapshot: () => Promise<Snapshot | null>;
  switchTo: (to: WindowName) => Promise<void>;
  /** Strip: make the window exactly this tall (CSS px), within the screen. */
  fitHeight: (height: number) => void;
  /** Main asks the page to open quick add (global shortcut, tray). Returns an unsubscribe. */
  onQuickAdd: (listener: () => void) => () => void;
  app: {
    settings: () => Promise<AppSettings>;
    setOpenAtLogin: (on: boolean) => Promise<AppSettings>;
    /** Registers the shortcut; throws if Windows or another app already has it. */
    setQuickAddHotkey: (accelerator: string) => Promise<AppSettings>;
  };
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
  fitHeight: 'window:fit-height',
  quickAdd: 'app:quick-add',
  appSettings: 'app:settings',
  setOpenAtLogin: 'app:set-open-at-login',
  setQuickAddHotkey: 'app:set-quick-add-hotkey',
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
