// Rules for editing calendar work blocks, shared by the sample calendar and the
// Google path in the main process (no imports, so both builds can use it).

/** Throws unless the block ends after it starts. */
export function checkTimes(start: Date, end: Date): void {
  if (!(end.getTime() > start.getTime())) throw new Error('End must be after start');
}

/** Throws unless the split time is strictly inside the block. */
export function checkSplit(start: Date, end: Date, at: Date): void {
  checkTimes(start, end);
  if (!(at.getTime() > start.getTime() && at.getTime() < end.getTime())) throw new Error('Split time must be inside the block');
}

export interface EventPeople {
  organizer?: { self?: boolean };
  attendees?: { self?: boolean; resource?: boolean }[];
}

/**
 * A work block is an event you made for yourself: you organise it and nobody
 * else is invited (rooms don't count). Meetings, even on a calendar you can
 * write to, are left alone.
 */
export function isOwnBlock(event: EventPeople): boolean {
  if (event.organizer && event.organizer.self !== true) return false;
  return (event.attendees ?? []).every((a) => a.self === true || a.resource === true);
}
