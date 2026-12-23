// Reads a calendar's .ics feed (Google's "secret address in iCal format", or
// the same kind of link from another calendar) into the events of a few days.
//
// Mindwtr's own parser does the hard part (repeating events, time zones,
// changed and cancelled occurrences). It gets a trimmed copy of the feed:
//   - only events that can fall in the range, because a feed holds years of them
//     and this runs in the main process
//   - without parts inside events: an email reminder has a SUMMARY and an
//     ATTENDEE of its own, which would end up on the event
//   - events with other guests marked, and untitled events given a title (the
//     parser drops them)
import { parseIcs } from '../vendor/mindwtr-core/src/ics';
import type { GoogleEvent } from './bridge';

const GUESTS = 'intendwtr-guests';
const DAY_MS = 86_400_000;

interface Prop {
  name: string;
  /** Name and parameters. */
  head: string;
  value: string;
}

/** The colon that ends the parameters; one inside a quoted parameter doesn't count. */
function readProp(line: string): Prop | null {
  const m = /^([^:;"]+)((?:;[^:;="]+=(?:"[^"]*"|[^":;])*)*):(.*)$/.exec(line);
  return m && { name: m[1].trim().toUpperCase(), head: m[1] + m[2], value: m[3] };
}

const unfold = (text: string) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');

const dayNumber = (d: Date) => d.getFullYear() * 10_000 + (d.getMonth() + 1) * 100 + d.getDate();

/** The date in a value like 20261223T090000Z, as the number 20261223. */
const dateOf = (value: string | undefined) => {
  const m = value && /^(\d{8})/.exec(value.trim());
  return m ? Number(m[1]) : null;
};

/** Someone besides the organiser is invited (rooms don't count). */
function hasGuests(props: Prop[]): boolean {
  const mail = (value: string) => value.trim().toLowerCase().replace(/^mailto:/, '');
  const organizer = props.find((p) => p.name === 'ORGANIZER');
  return props.some((p) => p.name === 'ATTENDEE' && !/;CUTYPE="?(RESOURCE|ROOM)/i.test(p.head) && !(organizer && mail(p.value) === mail(organizer.value)));
}

/** `first` and `last`: days as numbers, already with some slack for time zones. */
function canFallIn(props: Prop[], first: number, last: number): boolean {
  const get = (name: string) => props.find((p) => p.name === name)?.value;
  const start = dateOf(get('DTSTART'));
  // A changed occurrence also takes away the original one, on the day that was.
  const original = dateOf(get('RECURRENCE-ID'));
  if (original !== null && original >= first && original <= last) return true;
  if (start === null) return false;
  if (start > last) return false;
  const rule = original === null ? get('RRULE') : undefined;
  if (rule) {
    const until = dateOf(/(?:^|;)UNTIL=([^;]+)/i.exec(rule)?.[1]);
    // A long event can still be running after its last start.
    return until === null || until >= first || Boolean(get('DURATION')) || (dateOf(get('DTEND')) ?? start) > start;
  }
  return start >= first || Boolean(get('DURATION')) || (dateOf(get('DTEND')) ?? start) >= first;
}

function trimFeed(text: string, from: Date, to: Date): { feed: string; name: string | null; color: string | null } {
  const first = dayNumber(new Date(from.getTime() - 2 * DAY_MS));
  const last = dayNumber(new Date(to.getTime() + 2 * DAY_MS));
  const out = ['BEGIN:VCALENDAR'];
  let name: string | null = null;
  let color: string | null = null;
  const stack: string[] = [];
  let props: Prop[] = [];
  for (const raw of unfold(text)) {
    const line = raw.trimEnd();
    const edge = /^(BEGIN|END):\s*(\S+)$/i.exec(line);
    if (edge) {
      const part = edge[2].toUpperCase();
      if (edge[1].toUpperCase() === 'BEGIN') {
        stack.push(part);
        if (part === 'VEVENT') props = [];
        continue;
      }
      if (part === 'VEVENT' && canFallIn(props, first, last)) {
        const keep = props.filter((p) => ['UID', 'DTSTART', 'DTEND', 'DURATION', 'RRULE', 'EXDATE', 'RECURRENCE-ID', 'STATUS'].includes(p.name)).map((p) => `${p.head.replace(/"/g, '')}:${p.value}`);
        const title = props.find((p) => p.name === 'SUMMARY')?.value.trim();
        out.push('BEGIN:VEVENT', ...keep, `SUMMARY:${title || '(no title)'}`, ...(hasGuests(props) ? [`LOCATION:${GUESTS}`] : []), 'END:VEVENT');
      }
      if (stack[stack.length - 1] === part) stack.pop();
      continue;
    }
    const inside = stack[stack.length - 1];
    if (inside !== 'VEVENT' && inside !== 'VCALENDAR') continue;
    const prop = readProp(line);
    if (!prop) continue;
    if (inside === 'VEVENT') props.push(prop);
    else if (prop.name === 'X-WR-CALNAME') name = prop.value.replace(/\\([,;\\])/g, '$1').trim() || null;
    else if (prop.name === 'X-APPLE-CALENDAR-COLOR') color = /^#[0-9a-f]{6}/i.exec(prop.value.trim())?.[0] ?? null;
  }
  out.push('END:VCALENDAR');
  return { feed: out.join('\n'), name, color };
}

export const isFeed = (text: string) => /^\uFEFF?\s*BEGIN:VCALENDAR/i.test(text);

/** The calendar's own name and colour, if the feed gives them. */
export function describeFeed(text: string): { name: string | null; color: string | null } {
  const { name, color } = trimFeed(text, new Date(0), new Date(0));
  return { name, color };
}

/** Events between `from` and `to`, in the same form as Google's. */
export function feedEvents(text: string, calendarId: string, from: Date, to: Date): GoogleEvent[] {
  const { feed } = trimFeed(text, from, to);
  const taken = new Set<string>();
  return parseIcs(feed, { sourceId: 'x', rangeStart: from, rangeEnd: to, maxOccurrencesPerEvent: 20_000 }).map((e) => {
    const start = new Date(e.start);
    // "x:<uid>:<start>": the uid with the day instead, so a block that moves
    // within its day keeps its tasks.
    const uid = e.id.slice(2, -(e.start.length + 1));
    let id = `${uid}@${dayNumber(start)}`;
    if (taken.has(id)) id = `${uid}@${e.start}`;
    taken.add(id);
    return { id, calendarId, title: e.title, start: e.start, end: e.end, allDay: e.allDay, recurring: false, ownBlock: e.location !== GUESTS };
  });
}
