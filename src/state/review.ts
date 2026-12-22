// Review of the day (the diary). Everything here stays inside Intendwtr
// (localStorage, shared by both windows): the answers per day, and a record of
// each past day's list, kept when the day rolls over so yesterday can still be
// reviewed the next morning.
import { create } from 'zustand';
import { DAY_STARTS_AT_HOUR, planningDay } from './logic';

export type Enough = 'yes' | 'no' | 'off';
/** Where an unfinished task goes. `next` is the coming day: tomorrow in an evening review, today in a morning one. */
export type Choice = 'next' | 'list' | 'someday' | 'waiting' | 'done';

export interface TitledTask {
  id: string;
  title: string;
  /** Set when it was an ick task that got finished: what gets better now, or ''. */
  ick?: string;
  /** When it was finished (ISO). */
  at?: string;
}

/** A first step taken on an ick task: progress that day, though the task isn't done. */
export interface StepTaken extends TitledTask {
  step: string;
}

/** What was on a day's list, and what came of it. */
export interface DayRecord {
  date: string;
  done: TitledTask[];
  left: TitledTask[];
  steps: StepTaken[];
}

export interface Review {
  date: string;
  step: 1 | 2 | 3;
  /** Things done that weren't on the list. Only kept here, not in Mindwtr. */
  also: string[];
  choices: Record<string, Choice>;
  waitingOn: Record<string, string>;
  enough: Enough | null;
  note: string;
  /** One line shown at the top of the next day's triage. */
  forNext: string;
  /** "Not now": don't offer this day again. */
  dismissed?: boolean;
  closedAt?: string;
  /** What the day looked like when it was closed. */
  closed?: { done: TitledTask[]; steps: StepTaken[]; left: (TitledTask & { choice: Choice })[]; /** For the next day: task ids and the line. */ next: string[]; line: string };
  /** A closed day opened again; its changes count once it is closed again. */
  editing?: boolean;
}

export function emptyReview(date: string): Review {
  return { date, step: 1, also: [], choices: {}, waitingOn: {}, enough: null, note: '', forNext: '' };
}

const DAYS_KEY = 'intendwtr.days';
const REVIEWS_KEY = 'intendwtr.reviews';

function read<T>(key: string): Record<string, T> {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}') as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, T>) : {};
  } catch {
    return {};
  }
}

interface ReviewStore {
  days: Record<string, DayRecord>;
  reviews: Record<string, Review>;
  /** Keeps a finished day's list. The first record of a day wins: the other window may roll the same day. */
  keepDay: (record: DayRecord) => void;
  /** A task from a past day turned out to be done. */
  markDoneOn: (date: string, id: string, ick?: string) => void;
  update: (date: string, patch: Partial<Review>) => void;
}

export const useReviews = create<ReviewStore>((set, get) => {
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key === DAYS_KEY) set({ days: read(DAYS_KEY) });
      if (e.key === REVIEWS_KEY) set({ reviews: read(REVIEWS_KEY) });
    });
  }
  const saveDays = (days: Record<string, DayRecord>) => {
    localStorage.setItem(DAYS_KEY, JSON.stringify(days));
    set({ days });
  };
  return {
    days: read(DAYS_KEY),
    reviews: read(REVIEWS_KEY),
    keepDay(record) {
      const days = read<DayRecord>(DAYS_KEY);
      if (!days[record.date]) saveDays({ ...days, [record.date]: record });
    },
    markDoneOn(date, id, ick) {
      const days = read<DayRecord>(DAYS_KEY);
      const record = days[date];
      const task = record?.left.find((t) => t.id === id);
      if (!record || !task) return;
      saveDays({ ...days, [date]: { ...record, left: record.left.filter((t) => t.id !== id), done: [...record.done, ick === undefined ? task : { ...task, ick }] } });
    },
    update(date, patch) {
      const reviews = read<Review>(REVIEWS_KEY); // fresh: the other window writes here too
      const next = { ...reviews, [date]: { ...(reviews[date] ?? get().reviews[date] ?? emptyReview(date)), ...patch } };
      localStorage.setItem(REVIEWS_KEY, JSON.stringify(next));
      set({ reviews: next });
    },
  };
});

// ---- Rules ----

/** Minutes since the planning day began (04:00), so 00:30 counts as late in the same day. */
function minutesIntoDay(hours: number, minutes: number): number {
  return ((hours - DAY_STARTS_AT_HOUR + 24) % 24) * 60 + minutes;
}

export function pastTime(now: Date, time: string): boolean {
  const [h, m] = time.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return false;
  return minutesIntoDay(now.getHours(), now.getMinutes()) >= minutesIntoDay(h, m);
}

const settled = (r: Review | undefined) => Boolean(r?.closedAt || r?.dismissed);

/** How far back an unreviewed day is still offered (a long weekend, not a whole holiday). */
const OFFER_DAYS = 4;

/** The day to offer a review for, or null. Today once its time has come or everything is done; before that, the last day left open. */
export function reviewDue(input: {
  now: Date;
  on: boolean;
  time: string;
  day: { date: string; pick: string[]; done: string[] };
  days: Record<string, DayRecord>;
  reviews: Record<string, Review>;
}): string | null {
  const { now, on, time, day, days, reviews } = input;
  if (!on) return null;
  const today = planningDay(now);
  if (day.date === today && day.pick.length > 0 && !settled(reviews[today])) {
    if (day.pick.every((id) => day.done.includes(id)) || pastTime(now, time)) return today;
  }
  const last = Object.keys(days).filter((d) => d < today).sort().at(-1);
  if (!last || settled(reviews[last])) return null;
  const age = Math.round((Date.parse(today) - Date.parse(last)) / 86_400_000);
  return age <= OFFER_DAYS ? last : null;
}

/**
 * What a closed review hands to the day that follows it: tasks kept for it, and
 * the line to self. Only to the next day with a list, not to every one after.
 */
export function handedOver(reviews: Record<string, Review>, days: Record<string, DayRecord>, today: string): { from: string; ids: string[]; line: string } | null {
  const last = Object.values(reviews).filter((r) => r.closedAt && r.date < today).sort((a, b) => a.date.localeCompare(b.date)).at(-1);
  if (!last?.closed || Object.keys(days).some((d) => d > last.date && d < today)) return null;
  const { next: ids, line } = last.closed;
  return ids.length || line ? { from: last.date, ids, line } : null;
}
