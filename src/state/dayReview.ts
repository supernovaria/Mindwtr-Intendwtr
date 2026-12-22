// What a day's review shows, and what closing it does.
import type { Task } from '../types';
import { isOpen } from './logic';
import { useReviews, type Choice, type DayRecord, type Review, type StepTaken, type TitledTask } from './review';
import { doneTask, stepsOf, useStore, type DayState } from './store';

/** Choices that change the task in Mindwtr: once closed, the review can't take them back. */
export const SETTLED: ReadonlySet<Choice> = new Set<Choice>(['someday', 'waiting', 'done']);

export interface DaySoFar {
  done: TitledTask[];
  steps: StepTaken[];
  /** Still open, each to be given a place. */
  left: TitledTask[];
}

/** Moved away at an earlier close, and still there (not undone since, or changed in Mindwtr). */
export function isSettled(id: string, review: Review, tasks: Task[], isToday: boolean): boolean {
  const choice = review.closed?.left.find((t) => t.id === id)?.choice;
  if (!choice || !SETTLED.has(choice) || isToday) return false; // still on today's list: it was put back
  return tasks.find((t) => t.id === id)?.status === choice;
}

/** The day's list: today's as it stands, or the record of a past day without what was finished or deleted since. */
export function daySoFar(input: { date: string; day: DayState; record?: DayRecord; tasks: Task[]; online: boolean }): DaySoFar {
  const { date, day, record, tasks, online } = input;
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const named = (id: string): TitledTask => ({ id, title: byId.get(id)?.title ?? day.doneTitles?.[id] ?? 'Task' });
  if (day.date === date) {
    return {
      done: day.done.map((id) => doneTask(day, id, named(id).title)),
      steps: stepsOf(day),
      left: day.pick.filter((id) => !day.done.includes(id) && (byId.has(id) || !online)).map(named),
    };
  }
  const open = (t: TitledTask) => !online || Boolean(byId.get(t.id) && isOpen(byId.get(t.id)!));
  return { done: record?.done ?? [], steps: record?.steps ?? [], left: (record?.left ?? []).filter(open) };
}

/**
 * Closes the day: carries out the choices and keeps a summary. A choice
 * Mindwtr didn't take falls back to "list" (the problem itself shows as a notice).
 */
export async function closeDay(date: string, now: DaySoFar, review: Review): Promise<void> {
  const store = useStore.getState;
  const past = store().day.date !== date;
  const before = new Map((review.closed?.left ?? []).map((t) => [t.id, t.choice]));
  const left: (TitledTask & { choice: Choice })[] = [];
  const done = [...now.done];
  for (const task of now.left) {
    const was = before.get(task.id);
    const settled = isSettled(task.id, review, store().tasks, !past);
    let choice = settled ? was! : (review.choices[task.id] ?? 'list');
    if (!settled && (choice !== was || SETTLED.has(choice))) {
      if (choice === 'someday' && !(await store().moveToSomeday(task.id))) choice = 'list';
      if (choice === 'waiting' && !(await store().moveToWaiting(task.id, review.waitingOn[task.id] ?? ''))) choice = 'list';
      if (choice === 'done') {
        await store().complete(task.id, past ? date : undefined);
        if (store().tasks.some((t) => t.id === task.id && isOpen(t)) && !store().day.done.includes(task.id)) choice = 'list';
      }
      // A morning review: kept for "today" means it goes on today's list, without asking what's in the way.
      if (choice === 'next' && past && !store().day.pick.includes(task.id)) {
        store().togglePick(task.id);
        useStore.setState({ asking: null });
      }
    }
    if (choice === 'done') {
      if (!done.some((t) => t.id === task.id)) done.push(past ? (useReviews.getState().days[date]?.done.find((t) => t.id === task.id) ?? task) : doneTask(store().day, task.id, task.title));
    } else left.push({ ...task, choice });
  }
  // Moved elsewhere at an earlier close, so no longer on the list: still part of the day.
  for (const t of review.closed?.left ?? []) if (SETTLED.has(t.choice) && !left.some((x) => x.id === t.id)) left.push(t);
  if (!past) store().patchDay({ resumed: false });
  // Smaller tasks made here for the next day aren't on this day's list.
  const made = Object.keys(review.choices).filter((id) => review.choices[id] === 'next' && !left.some((t) => t.id === id) && !done.some((t) => t.id === id) && store().tasks.some((t) => t.id === id));
  const next = [...left.filter((t) => t.choice === 'next').map((t) => t.id), ...made];
  useReviews.getState().update(date, {
    closedAt: new Date().toISOString(),
    closed: { done, steps: now.steps, left, next, line: review.forNext.trim() },
    step: 1,
    editing: false,
  });
}
