// Today's calendar events, from one of three providers:
//   - Google Calendar, signed in: lists the chosen calendars and edits work
//     blocks (move, rename, split). Edits to a repeating event touch only that
//     occurrence: Google gives each its own id, which is what we edit.
//   - private links: the same list, read only (electron/calendarLinks.ts).
//   - a sample day, in the browser dev build.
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
  /** A work block: your own timed event with no other guests. Which tasks it holds is kept in Intendwtr, so it needn't be editable. */
  takesTasks: boolean;
  /** A work block on a calendar Intendwtr can write to: it can be moved, renamed and split. */
  editable: boolean;
}

export interface CalendarProvider {
  readonly name: string;
  /** Can change the calendar. If not, the edit functions throw. */
  readonly writes: boolean;
  /** Calendars the last listToday couldn't load, while others did. */
  failed?: { id: string; why: string }[];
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
    { id: 'e1', calendarId: 'work', title: 'Work block', start: at(h - 3), end: at(h - 1), allDay: false, color: '#2563eb', editable: true, takesTasks: true },
    { id: 'e2', calendarId: 'meet', title: 'Team sync', start: at(h - 1), end: at(h - 1, 30), allDay: false, color: '#9333ea', editable: false, takesTasks: false },
    { id: 'e3', calendarId: 'work', title: 'Work block', start: at(h), end: at(h + 2), allDay: false, color: '#2563eb', editable: true, takesTasks: true },
    { id: 'e4', calendarId: 'meet', title: 'Call with venue', start: at(h + 2), end: at(h + 2, 30), allDay: false, color: '#9333ea', editable: false, takesTasks: false },
    { id: 'e5', calendarId: 'work', title: 'Work block', start: at(h + 3), end: at(h + 5), allDay: false, color: '#2563eb', editable: true, takesTasks: true },
  ];
  const find = (id: string) => {
    const e = events.find((x) => x.id === id);
    if (!e) throw new Error('Event not found');
    return e;
  };
  return {
    name: 'Sample day (no calendar connected)',
    writes: true,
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

import type { GoogleCalendarInfo, GoogleEvent, GoogleStatus, LinkedCalendar } from '../../electron/bridge';
import { bridge } from '../backend/transport';
import { checkSplit, checkTimes } from '../shared/blockRules';

export type { GoogleCalendarInfo, GoogleStatus, LinkedCalendar };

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

const date = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00`) : new Date(v));

function toEvent(raw: GoogleEvent, calendar: { color?: string; writable: boolean; mine: boolean } | undefined): CalEvent {
  // Work blocks only: your own events, not meetings with others, even on a calendar you can write to.
  const block = !raw.allDay && raw.ownBlock && Boolean(calendar?.mine);
  return {
    id: `${raw.calendarId}|${raw.id}`,
    calendarId: raw.calendarId,
    title: raw.title,
    start: date(raw.start),
    end: date(raw.end),
    allDay: raw.allDay,
    color: calendar?.color,
    takesTasks: block,
    editable: block && Boolean(calendar?.writable),
  };
}

const byStart = (a: CalEvent, b: CalEvent) => a.start.getTime() - b.start.getTime();

/** Midnight to midnight, for the day `day` falls on. */
function dayRange(day: Date): [string, string] {
  const from = new Date(day);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from);
  to.setDate(to.getDate() + 1);
  return [from.toISOString(), to.toISOString()];
}

/** Calendars connected by private link, through the main process. */
export function createLinkProvider(linked: LinkedCalendar[]): CalendarProvider {
  const byId = new Map(linked.map((c) => [c.id, { color: c.color, writable: false, mine: true }]));
  const list = async (day: Date) => {
    const { events, failed } = await bridge!.calendarLinks.events(...dayRange(day));
    return { events: events.map((e) => toEvent(e, byId.get(e.calendarId))).sort(byStart), failed };
  };
  const readOnly = async (): Promise<never> => {
    throw new Error('A calendar connected by private link can only be read. Change the event in your calendar.');
  };
  return {
    name: `Private link · ${linked.length} calendar${linked.length === 1 ? '' : 's'}`,
    writes: false,
    failed: [],
    async listToday() {
      const { events, failed } = await list(new Date());
      if (failed.length && failed.length === linked.length) throw new Error(failed.map((f) => f.why).join(' '));
      this.failed = failed;
      return events;
    },
    listDay: async (day) => (await list(new Date(`${day}T00:00:00`))).events,
    update: readOnly,
    split: readOnly,
    setTaskList: readOnly,
  };
}

/** Google Calendar through the main process. Ids are "calendarId|eventId". */
export function createGoogleProvider(calendars: GoogleCalendarInfo[], chosen: string[]): CalendarProvider {
  // One you can only read is someone else's: their blocks aren't yours.
  const byId = new Map(calendars.map((c) => [c.id, { ...c, mine: c.writable }]));
  const split = (id: string) => {
    const i = id.indexOf('|');
    return { calendarId: id.slice(0, i), eventId: id.slice(i + 1) };
  };
  const listFrom = async (day: Date): Promise<CalEvent[]> => {
    const raw = await gcal().events(chosen, ...dayRange(day));
    return raw.map((e) => toEvent(e, byId.get(e.calendarId))).sort(byStart);
  };
  return {
    name: `Google Calendar · ${chosen.length} calendar${chosen.length === 1 ? '' : 's'}`,
    writes: true,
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
  /** Null on desktop until a calendar is connected: the calendar is hidden then. The browser dev build uses a sample day. */
  provider: CalendarProvider | null;
  events: CalEvent[];
  error: string | null;
  google: GoogleStatus | null;
  calendars: GoogleCalendarInfo[];
  chosen: string[];
  /** Calendars connected by private link. Not used while signed in to Google. */
  linked: LinkedCalendar[];
  /** Connects a calendar by its private link. Throws with a message for the person if that fails. */
  addLink: (url: string) => Promise<LinkedCalendar>;
  removeLink: (id: string) => Promise<void>;
  clearLinks: () => Promise<void>;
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
  linked: [],
  async init() {
    if (!bridge) {
      await get().load(); // browser dev build: the sample day
      return;
    }
    try {
      const google = await gcal().status();
      set({ google });
      if (!google.signedIn) {
        const linked = await bridge.calendarLinks.list();
        set({ linked, calendars: [], provider: linked.length ? createLinkProvider(linked) : null, ...(linked.length ? {} : { events: [], error: null }) });
        await get().load();
        return;
      }
      if (get().linked.length) set({ linked: [], provider: null, events: [] }); // the sign-in took their place
      const calendars = await gcal().calendars();
      const chosen = (readChosen() ?? calendars.filter((c) => c.primary).map((c) => c.id)).filter((id) => calendars.some((c) => c.id === id));
      set({ calendars, chosen, linked: [], provider: createGoogleProvider(calendars, chosen) });
      await get().load();
    } catch (error) {
      set({ error: message(error) });
    }
  },
  async addLink(url) {
    try {
      const calendar = await bridge!.calendarLinks.add(url);
      await get().init();
      announce();
      return calendar;
    } catch (error) {
      throw new Error(message(error));
    }
  },
  async removeLink(id) {
    try {
      await bridge!.calendarLinks.remove(id);
      await get().init();
      announce();
    } catch (error) {
      set({ error: message(error) });
    }
  },
  async clearLinks() {
    await bridge!.calendarLinks.clear();
    await get().init();
    announce();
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
        await get().init(); // signed out now, if it was signed in; links stay until the sign-in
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
      const events = await provider.listToday();
      if (get().provider !== provider) return; // connected or disconnected meanwhile
      // A calendar that couldn't be reached keeps what it showed before, or its blocks would lose their tasks.
      const failed = provider.failed ?? [];
      const midnight = new Date().setHours(0, 0, 0, 0);
      const kept = failed.length ? get().events.filter((e) => e.end.getTime() > midnight && failed.some((f) => f.id === e.calendarId)) : [];
      set({ events: [...events, ...kept].sort(byStart), error: failed.length ? failed.map((f) => f.why).join(' ') : null, lastSynced: new Date() });
    } catch (error) {
      if (get().provider === provider) set({ error: message(error) });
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
