// Reads a calendar's .ics feed (Google's "secret address in iCal format", or
// the same kind of link from another calendar) into the events of a few days.
//
// A feed holds years of events and this runs in the main process, so events
// that can't fall in the range are dropped before anything is worked out.
// Repeating events are expanded in the event's own time zone and each
// occurrence is then converted, so they stay right when clocks change. The
// repeat rules themselves are worked out by ical.js.
import ICAL from 'ical.js';
import type { GoogleEvent } from './bridge';

const DAY_MS = 86_400_000;
/** Enough for a rule with a COUNT, or a monthly one, that began decades ago. */
const MAX_STEPS = 20_000;

interface Prop {
  name: string;
  /** Name and parameters. */
  head: string;
  value: string;
}

/** The colon that ends the parameters; one inside a quoted parameter doesn't count. */
function readProp(line: string): Prop | null {
  const m = /^([^:;"]+)((?:;[^:;="]+=(?:"[^"]*"|[^":;])*)*):(.*)$/.exec(line);
  return m && { name: m[1].trim().toUpperCase(), head: m[1] + m[2], value: m[3].trim() };
}

const unfold = (text: string) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
const plain = (value: string) => value.replace(/\\([\\,;nN])/g, (_m, c: string) => (c === 'n' || c === 'N' ? ' ' : c)).trim();
const param = (p: Prop, name: string) => new RegExp(`;${name}=(?:"([^"]*)"|([^;]*))`, 'i').exec(p.head)?.slice(1).find((v) => v !== undefined);

// --- Times -----------------------------------------------------------------

/** A date and time as written on the clock, and the zone that clock is in. */
interface Moment {
  wall: ICAL.Time;
  /** 'UTC', a zone's name as the feed gives it, or null: whatever zone you're in. */
  zone: string | null;
}

type Zones = Map<string, ICAL.Timezone>;

const formats = new Map<string, Intl.DateTimeFormat | null>();
/** Null for names that aren't standard ones, like Outlook's "W. Europe Standard Time". */
function formatFor(zone: string): Intl.DateTimeFormat | null {
  let f = formats.get(zone);
  if (f === undefined) {
    try {
      f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    } catch {
      f = null;
    }
    formats.set(zone, f);
  }
  return f;
}

function toDate({ wall, zone }: Moment, zones: Zones): Date {
  const { year, month, day, hour, minute, second } = wall;
  const local = () => new Date(year, month - 1, day, hour, minute, second);
  if (wall.isDate || zone === null) return local();
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  if (zone === 'UTC') return new Date(asUtc);
  const format = formatFor(zone);
  if (format) {
    const offset = (at: number) => {
      const p = Object.fromEntries(format.formatToParts(at).map((x) => [x.type, Number(x.value)]));
      return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - at;
    };
    const guess = asUtc - offset(asUtc);
    return new Date(asUtc - offset(guess));
  }
  // Not a standard name: the feed describes the zone itself.
  const own = zones.get(zone);
  return own ? new Date(asUtc - own.utcOffset(wall) * 1000) : local();
}

function readMoment(value: string, zone: string | undefined): Moment | null {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/i.exec(value.trim());
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map((n) => Number(n ?? 0));
  const wall = new ICAL.Time({ year, month, day, hour, minute, second, isDate: m[4] === undefined }, ICAL.Timezone.localTimezone);
  return { wall, zone: m[7] ? 'UTC' : (zone ?? null) };
}

const moments = (props: Prop[], name: string) =>
  props.filter((p) => p.name === name).flatMap((p) => p.value.split(',').map((v) => readMoment(v, param(p, 'TZID')))).filter((m) => m !== null);

// --- Reading the feed --------------------------------------------------------

const dayNumber = (d: Date) => d.getFullYear() * 10_000 + (d.getMonth() + 1) * 100 + d.getDate();

/** The date in a value like 20261223T090000Z, as the number 20261223. */
const dateOf = (value: string | undefined) => {
  const m = value && /^(\d{8})/.exec(value);
  return m ? Number(m[1]) : null;
};

/** Someone besides the organiser is invited (rooms don't count). */
function hasGuests(props: Prop[]): boolean {
  const mail = (value: string) => value.toLowerCase().replace(/^mailto:/, '');
  const organizer = props.find((p) => p.name === 'ORGANIZER');
  return props.some((p) => p.name === 'ATTENDEE' && !/^(RESOURCE|ROOM)$/i.test(param(p, 'CUTYPE') ?? '') && !(organizer && mail(p.value) === mail(organizer.value)));
}

/** `first` and `last`: days as numbers, already with some slack for time zones. */
function canFallIn(props: Prop[], first: number, last: number): boolean {
  const get = (name: string) => props.find((p) => p.name === name)?.value;
  const start = dateOf(get('DTSTART'));
  // A changed occurrence also takes away the original one, on the day that was.
  const original = dateOf(get('RECURRENCE-ID'));
  if (original !== null && original >= first && original <= last) return true;
  if (start === null || start > last) return false;
  const lasts = Boolean(get('DURATION')) || (dateOf(get('DTEND')) ?? start) > start;
  if (get('RDATE')) return true;
  const rule = original === null ? get('RRULE') : undefined;
  if (rule) {
    const until = dateOf(/(?:^|;)UNTIL=([^;]+)/i.exec(rule)?.[1]);
    return until === null || until >= first || lasts;
  }
  return start >= first || Boolean(get('DURATION')) || (dateOf(get('DTEND')) ?? start) >= first;
}

interface Feed {
  name: string | null;
  color: string | null;
  zones: Zones;
  events: Prop[][];
}

function readFeed(text: string, wanted: (props: Prop[]) => boolean): Feed {
  const feed: Feed = { name: null, color: null, zones: new Map(), events: [] };
  const stack: string[] = [];
  let props: Prop[] = [];
  let zone: string[] | null = null;
  for (const raw of unfold(text)) {
    const line = raw.trimEnd();
    const edge = /^(BEGIN|END):\s*(\S+)$/i.exec(line);
    const part = edge?.[2].toUpperCase();
    const begins = edge?.[1].toUpperCase() === 'BEGIN';
    if (begins && part === 'VTIMEZONE') zone = [];
    zone?.push(line);
    if (edge && part) {
      if (begins) {
        stack.push(part);
        if (part === 'VEVENT') props = [];
        continue;
      }
      if (part === 'VEVENT' && wanted(props)) feed.events.push(props);
      if (part === 'VTIMEZONE' && zone) {
        try {
          const found = new ICAL.Timezone(new ICAL.Component(ICAL.parse(zone.join('\r\n')) as unknown[]));
          feed.zones.set(found.tzid, found);
        } catch {
          // Times in this zone are read as local ones.
        }
        zone = null;
      }
      if (stack[stack.length - 1] === part) stack.pop();
      continue;
    }
    // Only what is directly in the event: a reminder has a title and guests of its own.
    const inside = stack[stack.length - 1];
    if (inside !== 'VEVENT' && inside !== 'VCALENDAR') continue;
    const prop = readProp(line);
    if (!prop) continue;
    if (inside === 'VEVENT') props.push(prop);
    else if (prop.name === 'X-WR-CALNAME') feed.name = plain(prop.value) || null;
    else if (prop.name === 'X-APPLE-CALENDAR-COLOR') feed.color = /^#[0-9a-f]{6}/i.exec(prop.value)?.[0] ?? null;
  }
  return feed;
}

export const isFeed = (text: string) => /^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text);

/** The calendar's own name and colour, if the feed gives them. */
export function describeFeed(text: string): { name: string | null; color: string | null } {
  const { name, color } = readFeed(text, () => false);
  return { name, color };
}

// --- Events ------------------------------------------------------------------

interface Parsed {
  uid: string;
  title: string;
  start: Moment;
  startsAt: Date;
  /** How long it lasts: whole days for all-day events (days aren't always 24 hours). */
  ms: number;
  days: number;
  own: boolean;
  cancelled: boolean;
  /** Set on a changed occurrence: when the original would have been. */
  original: number | null;
  props: Prop[];
}

function parseEvent(props: Prop[], zones: Zones): Parsed | null {
  const get = (name: string) => props.find((p) => p.name === name)?.value;
  const original = moments(props, 'RECURRENCE-ID')[0];
  const start = moments(props, 'DTSTART')[0] ?? original;
  const uid = get('UID');
  if (!uid || !start) return null;
  const startsAt = toDate(start, zones);
  const end = moments(props, 'DTEND')[0];
  const duration = get('DURATION');
  let ms = 0;
  if (end) ms = toDate(end, zones).getTime() - startsAt.getTime();
  else if (duration) ms = ICAL.Duration.fromString(duration).toSeconds() * 1000;
  else if (start.wall.isDate) ms = DAY_MS;
  ms = Math.max(0, ms);
  return {
    uid,
    title: plain(get('SUMMARY') ?? '') || '(no title)',
    start,
    startsAt,
    ms,
    days: Math.max(1, Math.round(ms / DAY_MS)),
    own: !hasGuests(props),
    cancelled: get('STATUS')?.toUpperCase() === 'CANCELLED',
    original: original ? toDate(original, zones).getTime() : null,
    props,
  };
}

/** Every start of a repeating event that can matter for the range. */
function* starts(e: Parsed, zones: Zones, from: Date, to: Date): Generator<Date> {
  for (const extra of moments(e.props, 'RDATE')) yield toDate(extra, zones);
  const text = e.original === null ? e.props.find((p) => p.name === 'RRULE')?.value : undefined;
  if (!text) return yield e.startsAt;
  const rule = ICAL.Recur.fromString(text.replace(/(?:^|;)UNTIL=[^;]*/i, '').replace(/^;/, ''));
  // The end of the rule, compared as a moment in time: it is usually written in UTC.
  const until = readMoment(/(?:^|;)UNTIL=([^;]+)/i.exec(text)?.[1] ?? '', e.start.zone ?? undefined);
  if (until?.wall.isDate && !e.start.wall.isDate) {
    until.wall.isDate = false;
    until.wall.hour = 23;
    until.wall.minute = 59;
    until.wall.second = 59;
  }
  const last = until ? toDate(until, zones).getTime() : Infinity;
  const wall = e.start.wall.clone();
  // A daily or weekly event from years ago: skip ahead by whole rounds.
  const round = { DAILY: 1, WEEKLY: 7 }[rule.freq as string];
  if (round && !rule.count) {
    const size = round * (rule.interval || 1);
    const behind = Math.floor((from.getTime() - e.ms - e.startsAt.getTime()) / DAY_MS) - 2 * size - 2;
    if (behind > 0) wall.adjust(Math.floor(behind / size) * size, 0, 0, 0);
  }
  // Only days near the range are worth converting (two days of slack for time zones).
  const near = dayNumber(new Date(from.getTime() - e.ms - 2 * DAY_MS));
  const past = dayNumber(new Date(to.getTime() + 2 * DAY_MS));
  const each = rule.iterator(wall);
  for (let i = 0; i < MAX_STEPS; i++) {
    const next = each.next();
    if (!next) return;
    const day = next.year * 10_000 + next.month * 100 + next.day;
    if (day < near) continue;
    if (day > past) return;
    const at = toDate({ wall: next, zone: e.start.zone }, zones);
    if (at.getTime() > last || at >= to) return;
    yield at;
  }
}

/** Events between `from` and `to`, in the same form as Google's. */
export function feedEvents(text: string, calendarId: string, from: Date, to: Date): GoogleEvent[] {
  const first = dayNumber(new Date(from.getTime() - 2 * DAY_MS));
  const last = dayNumber(new Date(to.getTime() + 2 * DAY_MS));
  const feed = readFeed(text, (props) => canFallIn(props, first, last));
  const parsed = feed.events.flatMap((props) => {
    try {
      return parseEvent(props, feed.zones) ?? [];
    } catch {
      return []; // one unreadable event mustn't hide the day
    }
  });
  // Occurrences that were changed, moved or cancelled no longer happen at their original time.
  const replaced = new Set(parsed.filter((e) => e.original !== null).map((e) => `${e.uid} ${e.original}`));

  const found: { e: Parsed; start: Date; end: Date }[] = [];
  for (const e of parsed) {
    if (e.cancelled) continue;
    const gone = new Set(moments(e.props, 'EXDATE').map((m) => toDate(m, feed.zones).getTime()));
    const seen = new Set<number>();
    try {
      for (const start of starts(e, feed.zones, from, to)) {
        const at = start.getTime();
        if (seen.has(at) || gone.has(at) || (e.original === null && replaced.has(`${e.uid} ${at}`))) continue;
        seen.add(at);
        const end = new Date(at + e.ms);
        if (e.start.wall.isDate) {
          end.setTime(at);
          end.setDate(end.getDate() + e.days);
        }
        if (start < to && (end > from || (e.ms === 0 && start >= from))) found.push({ e, start, end });
      }
    } catch {
      // a repeat rule that can't be read: leave out this event only
    }
  }

  const taken = new Set<string>();
  return found
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .map(({ e, start, end }) => {
      // The uid with the day: a block that moves within its day keeps its tasks.
      let id = `${e.uid}@${dayNumber(start)}`;
      if (taken.has(id)) id = `${e.uid}@${start.toISOString()}`;
      taken.add(id);
      return { id, calendarId, title: e.title, start: start.toISOString(), end: end.toISOString(), allDay: e.start.wall.isDate, recurring: false, ownBlock: e.own };
    });
}
