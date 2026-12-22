// Today's calendar events. Google Calendar comes later (needs credentials.json);
// until then a stub provider serves a sample day so the layouts can be built
// and judged with realistic content. The interface is what the Google provider
// will implement: list today's events from the chosen calendars, and edit work
// blocks (move, rename, split). Edits to a repeating event touch only that
// occurrence: Google gives each occurrence its own id, which is what we edit.
import { create } from 'zustand';
import { undoRecorder } from '../state/undo';
import { useSettings } from '../state/settings';

export interface CalEvent {
  id: string;
  calendarId: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  color?: string;
  /** Only work blocks (your own timed events with no other guests, on a calendar you can write to) can be moved/renamed/split or hold tasks. */
  editable: boolean;
}

export interface CalendarProvider {
  readonly name: string;
  listToday(): Promise<CalEvent[]>;
  /** Another day's events (`YYYY-MM-DD`), for the review. */
  listDay(date: string): Promise<CalEvent[]>;
  update(id: string, change: { title?: string; start?: Date; end?: Date }): Promise<CalEvent>;
  /** Splits [start, end) at `at` into two events with the same title. */
  split(id: string, at: Date): Promise<[CalEvent, CalEvent]>;
  /** Time blocks: writes the block's task list into the event description (between markers). */
  setTaskList(id: string, lines: string[]): Promise<void>;
}

function at(h: number, m = 0): Date {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
}

export function createStubProvider(): CalendarProvider {
  let n = 0;
  const descriptions = new Map<string, string>(); // the sample day keeps written task lists in memory
  // Times relative to now, so there is always a past, a running and an upcoming work block to try things with.
  const h = new Date().getHours();
  let events: CalEvent[] = [
    { id: 'e1', calendarId: 'work', title: 'Work block', start: at(h - 3), end: at(h - 1), allDay: false, color: '#2563eb', editable: true },
    { id: 'e2', calendarId: 'meet', title: 'Team sync', start: at(h - 1), end: at(h - 1, 30), allDay: false, color: '#9333ea', editable: false },
    { id: 'e3', calendarId: 'work', title: 'Work block', start: at(h), end: at(h + 2), allDay: false, color: '#2563eb', editable: true },
    { id: 'e4', calendarId: 'meet', title: 'Call with venue', start: at(h + 2), end: at(h + 2, 30), allDay: false, color: '#9333ea', editable: false },
    { id: 'e5', calendarId: 'work', title: 'Work block', start: at(h + 3), end: at(h + 5), allDay: false, color: '#2563eb', editable: true },
  ];
  const find = (id: string) => {
    const e = events.find((x) => x.id === id);
    if (!e) throw new Error('Event not found');
    return e;
  };
  return {
    name: 'Sample day (Google Calendar not connected)',
    async listDay() {
      return this.listToday();
    },
    async listToday() {
      return events.map((e) => ({ ...e })).sort((a, b) => a.start.getTime() - b.start.getTime());
    },
    async update(id, change) {
      const e = { ...find(id), ...change };
      checkTimes(e.start, e.end);
      events = events.map((x) => (x.id === id ? e : x));
      return e;
    },
    async split(id, when) {
      const e = find(id);
      checkSplit(e.start, e.end, when);
      const first = { ...e, end: when };
      const second = { ...e, id: `${e.id}-s${++n}`, start: when };
      events = events.flatMap((x) => (x.id === id ? [first, second] : [x]));
      return [first, second];
    },
    async setTaskList(id, lines) {
      find(id);
      descriptions.set(id, lines.join('\n'));
    },
  };
}

import type { GoogleCalendarInfo, GoogleEvent, GoogleStatus } from '../../electron/bridge';
import { bridge } from '../backend/transport';
import { checkSplit, checkTimes } from '../shared/blockRules';

export type { GoogleCalendarInfo, GoogleStatus };

const CALENDARS_KEY = 'intendwtr.calendars';
/** Bumped after any calendar change, so the other window reloads at once. */
export const CALENDAR_CHANGED_KEY = 'intendwtr.calendar-changed';
function announce() {
  try {
    localStorage.setItem(CALENDAR_CHANGED_KEY, String(Date.now()));
  } catch {
    // only a hint for the other window
  }
}

function message(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

function gcal() {
  if (!bridge) throw new Error('Google Calendar works in the desktop app only');
  return bridge.gcal;
}

/** Google Calendar through the main process. Ids are "calendarId|eventId". */
export function createGoogleProvider(calendars: GoogleCalendarInfo[], chosen: string[]): CalendarProvider {
  const byId = new Map(calendars.map((c) => [c.id, c]));
  const split = (id: string) => {
    const i = id.indexOf('|');
    return { calendarId: id.slice(0, i), eventId: id.slice(i + 1) };
  };
  const toEvent = (raw: GoogleEvent): CalEvent => {
    const cal = byId.get(raw.calendarId);
    const date = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`) : new Date(v));
    return {
      id: `${raw.calendarId}|${raw.id}`,
      calendarId: raw.calendarId,
      title: raw.title,
      start: date(raw.start),
      end: date(raw.end),
      allDay: raw.allDay,
      color: cal?.color,
      // Work blocks only: your own events, not meetings with others, even on a calendar you can write to.
      editable: Boolean(cal?.writable) && !raw.allDay && raw.ownBlock,
    };
  };
  const listFrom = async (day: Date): Promise<CalEvent[]> => {
    const from = new Date(day);
    from.setHours(0, 0, 0, 0);
    const to = new Date(from);
    to.setDate(to.getDate() + 1);
    const raw = await gcal().events(chosen, from.toISOString(), to.toISOString());
    return raw.map(toEvent).sort((a, b) => a.start.getTime() - b.start.getTime());
  };
  return {
    name: `Google Calendar · ${chosen.length} calendar${chosen.length === 1 ? '' : 's'}`,
    listToday: () => listFrom(new Date()),
    listDay: (date) => listFrom(new Date(`${date}T00:00:00`)),
    async update(id, change) {
      const { calendarId, eventId } = split(id);
      await gcal().update(calendarId, eventId, { title: change.title, start: change.start?.toISOString(), end: change.end?.toISOString() });
      return { id } as CalEvent; // the caller reloads the list
    },
    async split(id, at) {
      const { calendarId, eventId } = split(id);
      await gcal().split(calendarId, eventId, at.toISOString());
      return [] as unknown as [CalEvent, CalEvent]; // the caller reloads the list
    },
    async setTaskList(id, lines) {
      const { calendarId, eventId } = split(id);
      await gcal().setTaskList(calendarId, eventId, lines);
    },
  };
}

interface CalendarState {
  /** Null on desktop until Google Calendar is connected: the calendar is hidden then. The browser dev build uses a sample day. */
  provider: CalendarProvider | null;
  events: CalEvent[];
  error: string | null;
  google: GoogleStatus | null;
  calendars: GoogleCalendarInfo[];
  chosen: string[];
  /** Looks for credentials/sign-in and picks the provider. */
  init: () => Promise<void>;
  signIn: () => Promise<void>;
  /** Picks the downloaded OAuth client file (desktop only). */
  importCredentials: () => Promise<void>;
  signOut: () => Promise<void>;
  setChosen: (ids: string[]) => Promise<void>;
  load: () => Promise<void>;
  /** When today's events last came in fine. */
  lastSynced: Date | null;
  syncing: boolean;
  update: (id: string, change: { title?: string; start?: Date; end?: Date }) => Promise<void>;
  split: (id: string, at: Date) => Promise<void>;
}

function readChosen(): string[] | null {
  try {
    const raw = localStorage.getItem(CALENDARS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : null;
  } catch {
    return null;
  }
}

export const useCalendar = create<CalendarState>((set, get) => ({
  provider: bridge ? null : createStubProvider(),
  events: [],
  error: null,
  google: null,
  lastSynced: null,
  syncing: false,
  calendars: [],
  chosen: readChosen() ?? [],
  async init() {
    if (!bridge) {
      await get().load(); // browser dev build: the sample day
      return;
    }
    try {
      const google = await gcal().status();
      set({ google });
      if (!google.signedIn) {
        set({ provider: null, events: [], calendars: [] });
        return;
      }
      const calendars = await gcal().calendars();
      const chosen = (readChosen() ?? calendars.filter((c) => c.primary).map((c) => c.id)).filter((id) => calendars.some((c) => c.id === id));
      set({ calendars, chosen, provider: createGoogleProvider(calendars, chosen) });
      await get().load();
    } catch (error) {
      set({ error: message(error) });
    }
  },
  async signIn() {
    try {
      set({ error: null });
      await gcal().signIn();
      await get().init();
      announce();
    } catch (error) {
      set({ error: message(error) });
    }
  },
  async importCredentials() {
    try {
      set({ error: null });
      const google = await gcal().importCredentials();
      if (google) {
        set({ google, provider: null, calendars: [], events: [] });
        announce();
      }
    } catch (error) {
      set({ error: message(error) });
    }
  },
  async signOut() {
    await gcal().signOut();
    set({ provider: null, events: [], calendars: [], google: get().google && { ...get().google!, signedIn: false } });
    announce();
  },
  async setChosen(ids) {
    localStorage.setItem(CALENDARS_KEY, JSON.stringify(ids));
    set({ chosen: ids, provider: createGoogleProvider(get().calendars, ids) });
    await get().load();
  },
  async load() {
    const provider = get().provider;
    if (!provider) return;
    set({ syncing: true });
    try {
      set({ events: await provider.listToday(), error: null, lastSynced: new Date() });
    } catch (error) {
      set({ error: message(error) });
    } finally {
      set({ syncing: false });
    }
  },
  async update(id, change) {
    const record = undoRecorder();
    const before = get().events.find((e) => e.id === id);
    try {
      await get().provider?.update(id, change);
      if (before) record(`Changed “${before.title}”`, () => get().update(id, { title: before.title, start: before.start, end: before.end }));
      await get().load();
      announce();
    } catch (error) {
      set({ error: message(error) });
    }
  },
  async split(id, when) {
    try {
      await get().provider?.split(id, when);
      await get().load();
      announce();
    } catch (error) {
      set({ error: message(error) });
    }
  },
}));

/** A clock time, in the format chosen in Settings (24-hour or AM/PM). */
export function formatTime(d: Date): string {
  const twelve = useSettings.getState().clock === '12h';
  return d.toLocaleTimeString(undefined, { hour: twelve ? 'numeric' : '2-digit', minute: '2-digit', hour12: twelve });
}

/** The event running now, and the ones still to come today. */
export function nowAndNext(events: CalEvent[], now = new Date()): { current: CalEvent | null; upcoming: CalEvent[] } {
  const timed = events.filter((e) => !e.allDay);
  return {
    current: timed.find((e) => e.start <= now && e.end > now) ?? null,
    upcoming: timed.filter((e) => e.start > now),
  };
}
