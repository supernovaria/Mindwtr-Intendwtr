// Today's calendar events. Google Calendar comes later (needs credentials.json);
// until then a stub provider serves a sample day so the layouts can be built
// and judged with realistic content. The interface is what the Google provider
// will implement: list today's events from the chosen calendars, and edit work
// blocks (move, rename, split). Edits to a repeating event touch only that
// occurrence: Google gives each occurrence its own id, which is what we edit.
import { create } from 'zustand';

export interface CalEvent {
  id: string;
  calendarId: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  color?: string;
  /** Only work blocks (events on an editable calendar) can be moved/renamed/split. */
  editable: boolean;
}

export interface CalendarProvider {
  readonly name: string;
  listToday(): Promise<CalEvent[]>;
  update(id: string, change: { title?: string; start?: Date; end?: Date }): Promise<CalEvent>;
  /** Splits [start, end) at `at` into two events with the same title. */
  split(id: string, at: Date): Promise<[CalEvent, CalEvent]>;
}

function at(h: number, m = 0): Date {
  const d = new Date();
  d.setHours(h, m, 0, 0);
  return d;
}

export function createStubProvider(): CalendarProvider {
  let n = 0;
  let events: CalEvent[] = [
    { id: 'e1', calendarId: 'work', title: 'Work block', start: at(9), end: at(11), allDay: false, color: '#2563eb', editable: true },
    { id: 'e2', calendarId: 'meet', title: 'Team sync', start: at(11, 30), end: at(12), allDay: false, color: '#9333ea', editable: false },
    { id: 'e3', calendarId: 'work', title: 'Work block', start: at(13), end: at(15, 30), allDay: false, color: '#2563eb', editable: true },
    { id: 'e4', calendarId: 'meet', title: 'Call with venue', start: at(16), end: at(16, 30), allDay: false, color: '#9333ea', editable: false },
  ];
  const find = (id: string) => {
    const e = events.find((x) => x.id === id);
    if (!e) throw new Error('Event not found');
    return e;
  };
  return {
    name: 'Sample day (Google Calendar not connected)',
    async listToday() {
      return events.map((e) => ({ ...e })).sort((a, b) => a.start.getTime() - b.start.getTime());
    },
    async update(id, change) {
      const e = { ...find(id), ...change };
      if (e.end <= e.start) throw new Error('End must be after start');
      events = events.map((x) => (x.id === id ? e : x));
      return e;
    },
    async split(id, when) {
      const e = find(id);
      if (when <= e.start || when >= e.end) throw new Error('Split time must be inside the block');
      const first = { ...e, end: when };
      const second = { ...e, id: `${e.id}-s${++n}`, start: when };
      events = events.flatMap((x) => (x.id === id ? [first, second] : [x]));
      return [first, second];
    },
  };
}

interface CalendarState {
  provider: CalendarProvider;
  events: CalEvent[];
  error: string | null;
  load: () => Promise<void>;
  update: (id: string, change: { title?: string; start?: Date; end?: Date }) => Promise<void>;
  split: (id: string, at: Date) => Promise<void>;
}

export const useCalendar = create<CalendarState>((set, get) => ({
  provider: createStubProvider(),
  events: [],
  error: null,
  async load() {
    try {
      set({ events: await get().provider.listToday(), error: null });
    } catch (error) {
      set({ error: String(error) });
    }
  },
  async update(id, change) {
    try {
      await get().provider.update(id, change);
      await get().load();
    } catch (error) {
      set({ error: String(error) });
    }
  },
  async split(id, when) {
    try {
      await get().provider.split(id, when);
      await get().load();
    } catch (error) {
      set({ error: String(error) });
    }
  },
}));

export function formatTime(d: Date): string {
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}

/** The event running now, and the ones still to come today. */
export function nowAndNext(events: CalEvent[], now = new Date()): { current: CalEvent | null; upcoming: CalEvent[] } {
  const timed = events.filter((e) => !e.allDay);
  return {
    current: timed.find((e) => e.start <= now && e.end > now) ?? null,
    upcoming: timed.filter((e) => e.start > now),
  };
}
