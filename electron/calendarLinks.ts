// Calendars connected by their private link: read only, no Google project
// needed. The links are kept encrypted in the app's userData folder
// (calendar-links.bin), like the Google sign-in, because whoever has a link can
// read that calendar. They never go back to the page.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { GoogleEvent, LinkedCalendar } from './bridge';
import { describeFeed, feedEvents, isFeed } from './calendarFeed';

interface Saved extends LinkedCalendar {
  url: string;
}

/** Encrypts for this user account (Electron safeStorage); `seal` throws where that isn't safe. */
export interface Vault {
  seal: (text: string) => Buffer;
  open: (data: Buffer) => string;
}

const MAX_BYTES = 20 * 1024 * 1024;
const COLORS = ['#2563eb', '#16a34a', '#9333ea', '#ea580c', '#0891b2', '#db2777'];

const WRONG_LINK = "That link doesn't lead to a calendar file. In Google Calendar, copy the one under “Secret address in iCal format”; it ends in .ics.";
const DEAD_LINK = "That link doesn't work (any more). In Google Calendar, copy the one under “Secret address in iCal format”, not the public address.";

/** The https address of a pasted link (webcal: is the same thing under another name). */
export function cleanLink(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim().replace(/^webcals?:/i, 'https:'));
  } catch {
    throw new Error('Paste the whole link; it starts with https:// and usually ends in .ics.');
  }
  if (url.protocol !== 'https:') throw new Error('The link has to start with https://.');
  return url.toString();
}

export class CalendarLinks {
  constructor(
    private readonly path: string,
    private readonly vault: Vault,
    private readonly get: typeof fetch = fetch,
  ) {}

  private read(): Saved[] {
    if (!existsSync(this.path)) return [];
    try {
      return JSON.parse(this.vault.open(readFileSync(this.path))) as Saved[];
    } catch {
      throw new Error("Couldn't read the saved calendar links. Forget them in Settings, then paste them again.");
    }
  }

  private write(saved: Saved[]) {
    if (!saved.length) return rmSync(this.path, { force: true });
    const data = this.vault.seal(JSON.stringify(saved));
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, data);
  }

  list(): LinkedCalendar[] {
    return this.read().map(({ id, name, color }) => ({ id, name, color }));
  }

  /** Errors never contain the link. */
  private async download(url: string): Promise<string> {
    let res: Response;
    let text: string;
    try {
      res = await this.get(url, { signal: AbortSignal.timeout(20_000), headers: { Accept: 'text/calendar' } });
      if (Number(res.headers.get('content-length')) > MAX_BYTES) throw new RangeError();
      text = await res.text();
      if (text.length > MAX_BYTES) throw new RangeError();
    } catch (error) {
      throw new Error(error instanceof RangeError ? 'That calendar is too big to load.' : "Couldn't reach the calendar. Check your internet connection, then try again.");
    }
    if ([401, 403, 404, 410].includes(res.status)) throw new Error(DEAD_LINK);
    if (!res.ok) throw new Error(`The calendar's server had a problem (${res.status}). Try again later.`);
    if (!isFeed(text)) throw new Error(WRONG_LINK);
    return text;
  }

  /** Checks the link by loading it once, then keeps it. */
  async add(input: string): Promise<LinkedCalendar> {
    const url = cleanLink(input);
    if (this.read().some((c) => c.url === url)) throw new Error('That calendar is already connected.');
    const feed = describeFeed(await this.download(url));
    const saved = this.read(); // again: the download took a moment
    if (saved.some((c) => c.url === url)) throw new Error('That calendar is already connected.');
    const color = feed.color ?? COLORS.find((c) => !saved.some((s) => s.color === c)) ?? COLORS[0];
    const calendar: LinkedCalendar = { id: randomUUID(), name: feed.name ?? 'Calendar', color };
    this.write([...saved, { ...calendar, url }]);
    return calendar;
  }

  remove(id: string): void {
    this.write(this.read().filter((c) => c.id !== id));
  }

  clear(): void {
    rmSync(this.path, { force: true });
  }

  /** One calendar that fails doesn't hide the others: it is named in `failed`. */
  async events(from: string, to: string): Promise<{ events: GoogleEvent[]; failed: { id: string; why: string }[] }> {
    const events: GoogleEvent[] = [];
    const failed: { id: string; why: string }[] = [];
    await Promise.all(
      this.read().map(async (c) => {
        try {
          events.push(...feedEvents(await this.download(c.url), c.id, new Date(from), new Date(to)));
        } catch (error) {
          failed.push({ id: c.id, why: `${c.name}: ${error instanceof Error ? error.message : String(error)}` });
        }
      }),
    );
    return { events, failed };
  }
}
