import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { feedEvents } from './calendarFeed';
import { CalendarLinks, cleanLink } from './calendarLinks';

const from = new Date(2026, 11, 23);
const to = new Date(2026, 11, 24);
const event = (...lines: string[]) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');
const feed = (...events: string[]) => ['BEGIN:VCALENDAR', 'X-WR-CALNAME:Work\\, mine', ...events, 'END:VCALENDAR'].join('\r\n');
const list = (...events: string[]) => feedEvents(feed(...events), 'c', from, to);

describe('feedEvents', () => {
  it('keeps the events of the day', () => {
    const got = list(
      event('UID:a', 'SUMMARY:Work block', 'DTSTART:20261223T090000', 'DTEND:20261223T110000'),
      event('UID:b', 'SUMMARY:Last year', 'DTSTART:20251223T090000', 'DTEND:20251223T110000'),
      event('UID:c', 'SUMMARY:Next week', 'DTSTART:20261230T090000', 'DTEND:20261230T110000'),
      event('UID:d', 'SUMMARY:Trip', 'DTSTART;VALUE=DATE:20261201', 'DTEND;VALUE=DATE:20270105'),
    );
    expect(got.map((e) => [e.title, e.allDay, e.ownBlock])).toEqual([['Trip', true, true], ['Work block', false, true]]);
    expect(new Date(got[1].start)).toEqual(new Date(2026, 11, 23, 9));
  });

  it('repeats, with a moved and a cancelled occurrence', () => {
    const series = event('UID:s', 'SUMMARY:Daily', 'DTSTART:20200101T090000', 'DTEND:20200101T093000', 'RRULE:FREQ=DAILY');
    expect(list(series)).toHaveLength(1);
    const moved = event('UID:s', 'RECURRENCE-ID:20261223T090000', 'SUMMARY:Daily', 'DTSTART:20261223T140000', 'DTEND:20261223T143000');
    expect(list(series, moved).map((e) => new Date(e.start).getHours())).toEqual([14]);
    // Moved to a day far away: today's is gone all the same.
    const away = event('UID:s', 'RECURRENCE-ID:20261223T090000', 'SUMMARY:Daily', 'DTSTART:20270201T140000', 'DTEND:20270201T143000');
    expect(list(series, away)).toEqual([]);
    expect(list(series, event('UID:s', 'RECURRENCE-ID:20261223T090000', 'STATUS:CANCELLED'))).toEqual([]);
    expect(list(event('UID:o', 'SUMMARY:Over', 'DTSTART:20200101T090000', 'DTEND:20200101T093000', 'RRULE:FREQ=DAILY;UNTIL=20210101T000000Z'))).toEqual([]);
  });

  it('reads time zones, folded lines and quoted parameters', () => {
    const [e] = list(event('UID:z', 'SUMMARY:A long ti', ' tle\\, folded', 'DTSTART;TZID="Europe/Berlin":20261223T120000', 'DTEND;TZID=Europe/Berlin:20261223T130000'));
    expect(e.title).toBe('A long title, folded');
    expect(e.start).toBe('2026-12-23T11:00:00.000Z');
  });

  it('tells your own blocks from meetings', () => {
    const at = ['DTSTART:20261223T090000', 'DTEND:20261223T100000', 'ORGANIZER;CN="Doe: Jo":mailto:jo@example.com'];
    const me = 'ATTENDEE;CN=Jo:MAILTO:Jo@example.com';
    const room = 'ATTENDEE;CUTYPE=RESOURCE;CN=Room:mailto:room@example.com';
    const guest = 'ATTENDEE;CUTYPE=INDIVIDUAL;CN="Lee: A":mailto:lee@example.com';
    expect(list(event('UID:a', 'SUMMARY:x', ...at, me, room))[0].ownBlock).toBe(true);
    expect(list(event('UID:a', 'SUMMARY:x', ...at, me, guest))[0].ownBlock).toBe(false);
  });

  it("isn't confused by email reminders, and shows untitled events", () => {
    const alarm = ['BEGIN:VALARM', 'ACTION:EMAIL', 'SUMMARY:Alarm notification', 'ATTENDEE:mailto:me@example.com', 'DURATION:PT5M', 'END:VALARM'];
    const got = list(
      event('UID:a', 'SUMMARY:Focus', 'DTSTART:20261223T090000', 'DTEND:20261223T100000', ...alarm),
      event('UID:b', 'DTSTART:20261223T110000', 'DTEND:20261223T120000'),
    );
    expect(got.map((e) => [e.title, e.ownBlock])).toEqual([['Focus', true], ['(no title)', true]]);
  });

  it('takes away a long occurrence that was moved', () => {
    const week = event('UID:w', 'SUMMARY:On call', 'DTSTART;VALUE=DATE:20261026', 'DTEND;VALUE=DATE:20261102', 'RRULE:FREQ=WEEKLY;INTERVAL=4');
    const moved = event('UID:w', 'SUMMARY:On call', 'RECURRENCE-ID;VALUE=DATE:20261221', 'DTSTART;VALUE=DATE:20270104', 'DTEND;VALUE=DATE:20270111');
    const on = (day: number, ...events: string[]) => feedEvents(feed(...events), 'c', new Date(2026, 11, day), new Date(2026, 11, day + 1)).length;
    expect([on(21, week), on(26, week), on(28, week)]).toEqual([1, 1, 0]);
    expect([on(21, week, moved), on(26, week, moved)]).toEqual([0, 0]);
  });

  it('repeats in the time zone it was made in', () => {
    const on = (day: string, ...events: string[]) => feedEvents(feed(...events), 'c', new Date(`${day}T00:00:00Z`), new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000)).map((e) => e.start.slice(0, 16));
    // Monday 16:00 in Los Angeles is Tuesday in UTC, an hour later in winter than in summer.
    const la = event('UID:l', 'SUMMARY:x', 'DTSTART;TZID=America/Los_Angeles:20260706T160000', 'DTEND;TZID=America/Los_Angeles:20260706T170000', 'RRULE:FREQ=WEEKLY;BYDAY=MO');
    expect(on('2026-12-22', la)).toEqual(['2026-12-22T00:00']);
    expect(on('2026-07-13', la)).toEqual(['2026-07-13T23:00']);
    // Between the European and the American clock change: moved, and cancelled with EXDATE.
    const ny = ['UID:n', 'SUMMARY:x', 'DTSTART;TZID=America/New_York:20260701T090000', 'DTEND;TZID=America/New_York:20260701T100000', 'RRULE:FREQ=WEEKLY'];
    const moved = event('UID:n', 'SUMMARY:x', 'RECURRENCE-ID;TZID=America/New_York:20261028T090000', 'DTSTART;TZID=America/New_York:20261028T110000', 'DTEND;TZID=America/New_York:20261028T120000');
    expect(on('2026-10-28', event(...ny))).toEqual(['2026-10-28T13:00']);
    expect(on('2026-10-28', event(...ny), moved)).toEqual(['2026-10-28T15:00']);
    expect(on('2026-10-28', event(...ny, 'EXDATE;TZID=America/New_York:20261028T090000'))).toEqual([]);
  });

  it("reads Outlook's own time zones from the feed", () => {
    const zone = (id: string) => [
      'BEGIN:VTIMEZONE', `TZID:${id}`,
      'BEGIN:STANDARD', 'DTSTART:16010101T020000', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=1SU;BYMONTH=11', 'END:STANDARD',
      'BEGIN:DAYLIGHT', 'DTSTART:16010101T020000', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=2SU;BYMONTH=3', 'END:DAYLIGHT',
      'END:VTIMEZONE',
    ].join('\r\n');
    const got = list(
      zone('Eastern Standard Time'), zone('(UTC-05:00) Eastern: US'),
      event('UID:a', 'SUMMARY:plain', 'DTSTART;TZID=Eastern Standard Time:20261223T090000', 'DTEND;TZID=Eastern Standard Time:20261223T093000'),
      event('UID:b', 'SUMMARY:quoted', 'DTSTART;TZID="(UTC-05:00) Eastern: US":20261223T100000', 'DTEND;TZID="(UTC-05:00) Eastern: US":20261223T103000'),
    );
    expect(got.map((e) => [e.title, e.start])).toEqual([['plain', '2026-12-23T14:00:00.000Z'], ['quoted', '2026-12-23T15:00:00.000Z']]);
  });

  it('follows repeat rules', () => {
    // 23 December 2026 is the fourth Wednesday of the month.
    const rule = (r: string, first = '20260601') => list(event('UID:r', 'SUMMARY:x', `DTSTART:${first}T090000`, `DTEND:${first}T100000`, `RRULE:${r}`)).length;
    expect(rule('FREQ=WEEKLY;COUNT=300;BYDAY=FR,MO,WE')).toBe(1);
    expect(rule('FREQ=WEEKLY;COUNT=10;BYDAY=FR,MO,WE')).toBe(0);
    expect(rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=WE', '20200101')).toBe(1);
    expect(rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=WE', '20200108')).toBe(0);
    expect(rule('FREQ=DAILY;INTERVAL=3', '20261220')).toBe(1);
    expect(rule('FREQ=DAILY;INTERVAL=3', '20261219')).toBe(0);
    expect(rule('FREQ=MONTHLY;BYDAY=WE;BYSETPOS=1')).toBe(0);
    expect(rule('FREQ=MONTHLY;BYDAY=WE;BYSETPOS=4')).toBe(1);
    expect(rule('FREQ=MONTHLY;BYDAY=4WE')).toBe(1);
    expect(rule('FREQ=YEARLY', '20101223')).toBe(1);
    expect(rule('FREQ=DAILY;UNTIL=20261223')).toBe(1);
    expect(rule('FREQ=DAILY;UNTIL=20261222')).toBe(0);
  });

  it('keeps the id when a block moves within the day', () => {
    const at = (h: string) => list(event('UID:a:1', 'SUMMARY:x', `DTSTART:20261223T${h}0000`, 'DTEND:20261223T200000'))[0].id;
    expect(at('09')).toBe(at('14'));
    expect(at('09')).toBe('a:1@20261223');
  });
});

describe('CalendarLinks', () => {
  const dir = mkdtempSync(join(tmpdir(), 'intendwtr-links-'));
  const path = join(dir, 'sub', 'calendar-links.bin');
  afterEach(() => rmSync(join(dir, 'sub'), { recursive: true, force: true }));
  const vault = { seal: (t: string) => Buffer.from(t).map((b) => b ^ 7) as Buffer, open: (d: Buffer) => Buffer.from(d.map((b) => b ^ 7)).toString() };
  const pages: Record<string, () => Response> = {
    'https://x.test/secret.ics': () => new Response(feed(event('UID:a', 'SUMMARY:Work block', 'DTSTART:20261223T090000', 'DTEND:20261223T110000'))),
    'https://x.test/page': () => new Response('<!doctype html>'),
    'https://x.test/gone.ics': () => new Response('', { status: 404 }),
  };
  const links = () => new CalendarLinks(path, vault, (async (url: string) => {
    const page = pages[url];
    if (!page) throw new TypeError(`fetch failed ${url}`);
    return page();
  }) as unknown as typeof fetch);

  it('connects a calendar, keeps the link sealed, and disconnects it', async () => {
    const added = await links().add(' webcal://x.test/secret.ics ');
    expect(added).toMatchObject({ name: 'Work, mine' });
    expect(JSON.stringify(links().list())).not.toContain('x.test');
    expect(readFileSync(path, 'latin1')).not.toContain('secret');
    await expect(links().add('https://x.test/secret.ics')).rejects.toThrow('already');
    expect((await links().events(from.toISOString(), to.toISOString())).events.map((e) => e.calendarId)).toEqual([added.id]);
    links().remove(added.id);
    expect(existsSync(path)).toBe(false);
  });

  it('says what is wrong with a link, without repeating it', async () => {
    await expect(links().add('hello')).rejects.toThrow('whole link');
    await expect(links().add('http://x.test/secret.ics')).rejects.toThrow('https://');
    await expect(links().add('https://x.test/page')).rejects.toThrow('Secret address');
    await expect(links().add('https://x.test/gone.ics')).rejects.toThrow('not the public address');
    await expect(links().add('https://nowhere.test/a.ics')).rejects.toThrow(/^Couldn't reach the calendar\. Check your internet connection, then try again\.$/);
    expect(links().list()).toEqual([]);
    expect(cleanLink('webcal://a.test/b.ics')).toBe('https://a.test/b.ics');
  });

  it('shows the other calendars when one fails', async () => {
    await links().add('https://x.test/secret.ics');
    pages['https://x.test/two.ics'] = () => new Response(feed());
    await links().add('https://x.test/two.ics');
    pages['https://x.test/two.ics'] = pages['https://x.test/gone.ics'];
    const { events, failed } = await links().events(from.toISOString(), to.toISOString());
    expect(events).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect(failed[0].why).not.toContain('x.test');
  });
});
