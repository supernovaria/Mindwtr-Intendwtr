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

/** A calendar connected by its private link. The link itself stays in the main process. */
export interface LinkedCalendar {
  id: string;
  name: string;
  color?: string;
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

export type StripMode = 'floating' | 'taskbar';

export interface StripPlacement {
  mode: StripMode;
  /** Height of the Windows taskbar: the bar's height when closed. */
  taskbarHeight: number;
}

export interface AppSettings {
  /** Start with Windows (or the Mac, or the Linux session). */
  openAtLogin: boolean;
  /** What this system calls it. */
  openAtLoginLabel: string;
  /** Why it can't be switched on here (e.g. a dev run, which won't be running at login), or null. */
  openAtLoginBlocked: { note: string; hint: string } | null;
}

/** One line of a right-click menu. */
export type MenuEntry = { id: string; label: string; enabled?: boolean } | { type: 'separator' };

export interface IntendwtrBridge {
  /** Which window this page is in. */
  window: WindowName;
  platform: NodeJS.Platform;
  request: (req: RawRequest) => Promise<RawResponse>;
  connection: () => Promise<ConnectionInfo>;
  focusLimit: () => Promise<number | null>;
  snapshot: () => Promise<Snapshot | null>;
  switchTo: (to: WindowName) => Promise<void>;
  /** Strip: make the window exactly this tall (CSS px), within the screen. */
  fitHeight: (height: number) => void;
  /**
   * Strip: move the window with the mouse ourselves, instead of a CSS drag region,
   * so Windows doesn't offer to snap or tile it at screen edges.
   */
  dragWindow: (phase: 'start' | 'move' | 'end') => void;
  /** Triage: shrink to a narrow calendar-only window (right edge kept), or back to its full size. */
  compactTriage: (on: boolean) => void;
  /** Strip: float, or sit as a bar on the taskbar. Returns where it is now. */
  placeStrip: (mode: StripMode) => Promise<StripPlacement>;
  /** Shows a native right-click menu at the mouse. Resolves with the chosen id, or null. */
  showMenu: (entries: MenuEntry[]) => Promise<string | null>;
  /** Native yes/no question over this window. True for the first (OK) button. */
  confirm: (q: { message: string; detail?: string; ok: string; cancel: string }) => Promise<boolean>;
  /** Opens the task in the Mindwtr app (mindwtr://open?task=…). False if the system couldn't open it. */
  openInMindwtr: (taskId: string) => Promise<boolean>;
  /** Puts text on the clipboard (from the main process: works while the window isn't focused). */
  copyText: (text: string) => Promise<void>;
  /** Opens an http(s) or mailto link in the default browser or mail app. False if refused. */
  openLink: (url: string) => Promise<boolean>;
  app: {
    settings: () => Promise<AppSettings>;
    setOpenAtLogin: (on: boolean) => Promise<AppSettings>;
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
  /** Calendars connected by private link: read only. */
  calendarLinks: {
    list: () => Promise<LinkedCalendar[]>;
    /** Loads the link once to check it, then keeps it. */
    add: (url: string) => Promise<LinkedCalendar>;
    remove: (id: string) => Promise<void>;
    clear: () => Promise<void>;
    /** `failed`: the calendars that couldn't be loaded, and why. */
    events: (from: string, to: string) => Promise<{ events: GoogleEvent[]; failed: { id: string; why: string }[] }>;
  };
}

export const IPC = {
  request: 'mindwtr:request',
  connection: 'mindwtr:connection',
  focusLimit: 'mindwtr:focus-limit',
  snapshot: 'mindwtr:snapshot',
  switchTo: 'window:switch-to',
  fitHeight: 'window:fit-height',
  compactTriage: 'window:compact-triage',
  dragWindow: 'window:drag',
  placeStrip: 'window:place-strip',
  showMenu: 'window:show-menu',
  confirm: 'window:confirm',
  openInMindwtr: 'mindwtr:open-task',
  copyText: 'app:copy-text',
  openLink: 'app:open-link',
  appSettings: 'app:settings',
  setOpenAtLogin: 'app:set-open-at-login',
  gcalStatus: 'gcal:status',
  gcalSignIn: 'gcal:sign-in',
  gcalSignOut: 'gcal:sign-out',
  gcalImportCredentials: 'gcal:import-credentials',
  gcalCalendars: 'gcal:calendars',
  gcalEvents: 'gcal:events',
  gcalUpdate: 'gcal:update',
  gcalSplit: 'gcal:split',
  gcalSetTaskList: 'gcal:set-task-list',
  linksList: 'calendar-links:list',
  linksAdd: 'calendar-links:add',
  linksRemove: 'calendar-links:remove',
  linksClear: 'calendar-links:clear',
  linksEvents: 'calendar-links:events',
} as const;
