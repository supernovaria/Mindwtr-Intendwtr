// App state: Mindwtr data (polled), today's pick and the skip counter (local).
//
// The pick, done list and skip counts live in localStorage, which both windows
// (triage and strip) share; a `storage` event keeps the other window in step.
// Mindwtr stays the source of truth for tasks: every check-off, tag and focus
// change is written there straight away, and the poll brings changes made in
// Mindwtr itself back in within a few seconds.
import { create } from 'zustand';
// Loaded on first use: it pulls in Mindwtr's whole repeat engine.
import type { HandCompletion } from '../backend/recurring';
const recurring = () => import('../backend/recurring');
import { ApiError, mindwtr, newIdempotencyKey, UnreachableError, updateTask, type VersionedTask } from '../backend/mindwtr';
import { focusTaskLimit, snapshot } from '../backend/transport';
import type { Area, Project, Task } from '../types';
import { activePick, calendarOrder, reinsert, restoreOrder, hasTodayTag, insertIntoPick, isoDate, isOpen, mayReconcile, mergeSubset, planningDay, plannedWrites, patchFor, reconcilePick, rollSkips, SKIP_PROMPT_THRESHOLD, skipCurrent, syncTarget, TODAY_TAG, withTodayTag } from './logic';
import { layoutNow } from '../backend/windows';
import { recordUndo, undoRecorder, withoutRecording } from './undo';
import { useReviews, type StepTaken, type TitledTask } from './review';
import { useIcks } from './ick';
import { useCalendar } from '../calendar/events';
import { sameTitle, type Place } from './places';

const POLL_MS = 4000;
const DAY_KEY = 'intendwtr.day';
const SKIPS_KEY = 'intendwtr.skips';
/** Set (to an expiry time) while either window writes the pick to Mindwtr. */
const WRITE_LOCK_KEY = 'intendwtr.writing';

function newItemId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `step-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export interface DayState {
  date: string;
  /** Ordered task ids picked for today, done ones included. */
  pick: string[];
  /** Ids checked off today (kept so the strip can show progress). */
  done: string[];
  /** Set once morning triage was finished today. */
  started: boolean;
  /** Titles of done tasks: Mindwtr's open-task list no longer has them. */
  doneTitles?: Record<string, string>;
  /** When each was checked off (ISO), and which of them were ick tasks (with what gets better now). For the review. */
  doneAt?: Record<string, string>;
  icks?: Record<string, string>;
  /** Tasks skipped since the last check-off; skipping passes over them. */
  skipped?: string[];
  /** Picked tasks whose "First step?" prompt was answered with "I know it". */
  scoped?: string[];
  /** Time blocks: task id → calendar event id of the work block it is planned in. */
  blocks?: Record<string, string>;
  /** Pick changes not yet written to Mindwtr (e.g. made while it was closed); replayed when it's back. */
  unsynced?: boolean;
  /** Tasks taken out of the pick whose `today` tag still has to be removed in Mindwtr. */
  removedPending?: string[];
  /** First steps taken on ick tasks today: shown in the review, and not a miss. */
  steps?: Record<string, { title: string; steps: string[] }>;
  /** The day was closed in the review, and then picked up again. */
  resumed?: boolean;
  /** The line from the last review was read and put away. */
  lineSeen?: boolean;
  /** Repeating tasks completed by hand (see backend/recurring.ts): what Undo needs. */
  handDone?: Record<string, HandCompletion>;
}

/** A task as the review shows it once it's done. */
export function doneTask(day: DayState, id: string, title: string): TitledTask {
  const at = day.doneAt?.[id];
  const ick = day.icks?.[id];
  return { id, title, ...(at && { at }), ...(ick !== undefined && { ick }) };
}

/** What finishing these tasks adds to the day besides `done`. */
function finishing(day: DayState, ids: string[]): Pick<DayState, 'doneAt' | 'icks'> {
  const doneAt = { ...day.doneAt };
  const icks = { ...day.icks };
  for (const id of ids) {
    doneAt[id] = new Date().toISOString();
    const ick = ickBeaten(day, id);
    if (ick !== undefined) icks[id] = ick;
  }
  return { doneAt, icks };
}
/** For a task that had an ick worked on: what gets better once it's done, or ''. */
function ickBeaten(day: DayState, id: string): string | undefined {
  const ick = useIcks.getState().icks[id];
  return ick?.begun || ick?.step.trim() || day.steps?.[id] ? (ick?.better.trim() || day.icks?.[id] || '') : undefined;
}

/** First steps taken that day, one entry each. */
export function stepsOf(day: DayState): StepTaken[] {
  return Object.entries(day.steps ?? {}).flatMap(([id, s]) => s.steps.map((step) => ({ id, title: s.title, step })));
}

export interface AppError {
  id: number;
  text: string;
}

/** readonly: Mindwtr isn't running; tasks come from its database, read-only, and nothing can be written. */
export type Connection = 'connecting' | 'online' | 'readonly' | 'offline';

interface State {
  connection: Connection;
  connectionError: string | null;
  tasks: Task[];
  versions: Record<string, string>;
  etag: string | null;
  projects: Project[];
  areas: Area[];
  focusLimit: number;
  day: DayState;
  skips: Record<string, number>;
  /** Last write problem, shown as a dismissable banner. */
  /** Write problems, newest last; each stays until dismissed. */
  errors: AppError[];
  dismissError: (id: number) => void;
  /** Show a problem from outside the store (e.g. Mindwtr wouldn't open). */
  reportError: (text: string) => void;
  busy: boolean;
}

interface Actions {
  start: () => () => void;
  refresh: (full?: boolean) => Promise<void>;
  setPick: (pick: string[]) => void;
  /** Into today (at the end, or as in `order`: the whole list with it), or out of it. */
  togglePick: (id: string, order?: string[]) => void;
  /** Finish morning triage: reset the `today` tag to the pick and set focus. */
  /** True when Mindwtr got every change. */
  startDay: () => Promise<boolean>;
  /** `pastDay`: it was done on an earlier day (a morning review), so it doesn't join today's done list. */
  complete: (id: string, pastDay?: string) => Promise<boolean>;
  /** Moves the current task down one. `within`: the list the strip shows (e.g. the running block's tasks); defaults to all of today. */
  skip: (id: string, within?: string[]) => Promise<void>;
  reorder: (pick: string[]) => Promise<void>;
  removeFromPick: (id: string) => Promise<void>;
  /** `position`: 1-based place in today's pick (among tasks not done); past the end or omitted, it goes last. */
  quickAdd: (title: string, props: Record<string, unknown>, newProject?: { title: string; areaId?: string }, position?: number) => Promise<Task>;
  /** Asks "What's in the way?" about a task just added to today (triage only). */
  asking: string | null;
  stopAsking: () => void;
  /** Starts the miss count over: asked and answered, or a first step was taken. */
  clearMisses: (id: string) => void;
  /** The first step of an ick task was taken today. */
  tookStep: (id: string, step: string) => void;
  patchDay: (patch: Partial<Pick<DayState, 'resumed' | 'lineSeen'>>) => void;
  /** Takes it off today and marks it waiting in Mindwtr; `on` goes into its notes. */
  moveToWaiting: (id: string, on: string) => Promise<boolean>;
  /** Off today; starts on that day and time in Mindwtr. */
  planFor: (id: string, when: string) => Promise<boolean>;
  /** Makes smaller tasks next to a big one (same project). Returns those made; stops at the first that fails. */
  breakDown: (id: string, titles: string[]) => Promise<Task[]>;
  /** Ticks or unticks one checklist item (Mindwtr's subtasks) of a task. */
  toggleChecklistItem: (taskId: string, itemId: string) => Promise<void>;
  moveToSomeday: (id: string) => Promise<boolean>;
  /** Undo a check-off from today: open again in Mindwtr, back in the pick where it was. */
  reopen: (id: string) => Promise<void>;
  /** Renames a task in Mindwtr (If-Match, re-read and retried on conflict). */
  renameTask: (id: string, title: string) => Promise<void>;
  /** Puts a task in a project or area (or neither) in Mindwtr. Returns where it went (`p:id` / `a:id`), null when it didn't or has no place now. */
  moveToPlace: (id: string, place: Place) => Promise<string | null>;
  /** One change (and one undo) to a task: new title, added contexts and tags, and where it belongs. Returns like moveToPlace. */
  editTask: (id: string, change: { title?: string; contexts?: string[]; tags?: string[]; place?: Place }) => Promise<string | null>;
  /** Scoping check: appends steps to a task's checklist (Mindwtr's subtasks). */
  addSteps: (id: string, titles: string[]) => Promise<void>;
  /** Scoping check: "I know the first step" — stop asking for this task today. */
  knowFirstStep: (id: string) => void;
  /** Time blocks: plans a picked task in a work block (an event id), or takes it out (null). The list then follows the blocks' order. */
  assignBlock: (taskId: string, eventId: string | null) => void;
  /** Puts a task in a work block, picking it for today first if it isn't yet. */
  planInBlock: (taskId: string, eventId: string) => void;
}

export type Store = State & Actions;

function today(): string {
  return isoDate(new Date());
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function emptyDay(): DayState {
  return { date: planningDay(), pick: [], done: [], started: false };
}

function loadDay(): DayState {
  const day = readJson<DayState | null>(DAY_KEY, null);
  return day && Array.isArray(day.pick) ? day : emptyDay();
}

function message(error: unknown): string {
  if (error instanceof ApiError || error instanceof UnreachableError) return error.message;
  return String(error);
}

// While our own writes are pending, the poll must not "correct" the pick from
// tags that haven't been written yet.
let syncing = 0;

// One write at a time, in order, across all actions of this window.
let writeChain: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = writeChain.then(fn, fn);
  writeChain = run.catch(() => undefined);
  return run;
}

let errorSeq = 0;
/** Tasks being reopened: the poll mustn't count them as done again meanwhile. */
const reopening = new Set<string>();
let lastReplay = 0;
const REPLAY_EVERY_MS = 60_000;

function writeLockActive(): boolean {
  return Number(localStorage.getItem(WRITE_LOCK_KEY) ?? 0) > Date.now();
}

/** The triage window (or tab) owns rebuilding the pick from tags; the strip only follows, via storage events. */
function ownsPick(): boolean {
  return layoutNow() === 'triage';
}

export const useStore = create<Store>((set, get) => {
  const saveDay = (day: DayState) => {
    localStorage.setItem(DAY_KEY, JSON.stringify(day));
    set({ day });
  };
  const titleOf = (id: string) => get().tasks.find((t) => t.id === id)?.title ?? get().day.doneTitles?.[id] ?? 'task';
  // Undo of list changes: touch only the ids the change was about, so newer
  // changes (from the other window, or tags set in Mindwtr) stay as they are.
  /** Undo a pick: take `id` out of today again. */
  const unpick = async (id: string) => {
    const { day } = get();
    if (!day.pick.includes(id)) return;
    saveDay({ ...day, pick: day.pick.filter((x) => x !== id) });
    if (day.started) await syncToMindwtr(false, [id]);
  };
  /** Undo a removal: `id` back in today where it was in `before`. */
  const repick = async (id: string, before: string[]) => {
    const { day } = get();
    saveDay({ ...day, pick: reinsert(day.pick, id, before) });
    if (day.started) await syncToMindwtr(false);
  };
  /** Undo a reorder: the old order for the tasks still in today. */
  const reorderBack = async (before: string[], skipped?: string[]) => {
    const { day } = get();
    saveDay({ ...day, pick: restoreOrder(day.pick, before), ...(skipped ? { skipped } : {}) });
    if (day.started) await syncToMindwtr(false);
  };
  /** Today's list in the calendar's order: what is planned later can't be done first. */
  const byCalendar = (pick: string[], blocks: Record<string, string>) => calendarOrder(pick, get().day.done, blocks, useCalendar.getState().events, new Date());
  /** Undo helper: the order from before a change, unless tasks were moved again since (`after` is what the change made of it). */
  const undoOrder = async (before: string[], after: string[]) => {
    const { pick } = get().day;
    const same = after.filter((x) => pick.includes(x)).join() === pick.filter((x) => after.includes(x)).join();
    if (same && before.join() !== after.join()) await reorderBack(before);
  };
  /** Undo helper: the task's block as it was, without sorting the list. */
  const setBlock = (id: string, eventId: string | null) => {
    const { day } = get();
    const { [id]: _old, ...rest } = day.blocks ?? {};
    saveDay({ ...day, blocks: eventId ? { ...rest, [id]: eventId } : rest });
  };
  /** Takes a task off today and changes it in Mindwtr (someday, waiting, another day). True when it went through. */
  const shelve = async (id: string, where: string, change: (task: Task) => Record<string, unknown>): Promise<boolean> => {
    const record = undoRecorder();
    const pickBefore = get().day.pick;
    let prior: Task | undefined;
    try {
      const result = await serial(() =>
        updateTask(
          mindwtr,
          id,
          (task) => {
            prior = task;
            return { ...change(task), isFocusedToday: false, tags: withTodayTag(task.tags, false) };
          },
          known(id),
        ),
      );
      applyVersioned(result);
      get().clearMisses(id);
      const { day } = get();
      if (day.pick.includes(id)) saveDay({ ...day, pick: day.pick.filter((x) => x !== id) });
      const was = prior;
      if (was) {
        const back = Object.fromEntries(
          Object.keys({ ...change(was), tags: 1, isFocusedToday: 1 }).map((k) => [k, (was as unknown as Record<string, unknown>)[k] ?? (k === 'tags' ? [] : k === 'isFocusedToday' ? false : null)]),
        );
        record(`Moved “${was.title}” ${where}`, async () => {
          applyVersioned(await serial(() => updateTask(mindwtr, id, () => back)));
          if (pickBefore.includes(id)) await repick(id, pickBefore);
        });
      }
      return true;
    } catch (error) {
      addError(message(error));
      return false;
    }
  };
  const addError = (text: string) => {
    const errors = get().errors;
    if (errors.some((e) => e.text === text)) return;
    set({ errors: [...errors, { id: ++errorSeq, text }].slice(-6) });
  };
  /** A pick change that Mindwtr must hear about; cleared once a sync gets through. */
  const markUnsynced = (removed: string[] = []) => {
    const day = get().day;
    if (!day.started) return;
    saveDay({ ...day, unsynced: true, removedPending: [...new Set([...(day.removedPending ?? []), ...removed])] });
  };
  const saveSkips = (skips: Record<string, number>) => {
    localStorage.setItem(SKIPS_KEY, JSON.stringify(skips));
    set({ skips });
  };

  /** A new calendar day: count yesterday's unfinished picks, start empty. */
  const rollDayIfNeeded = () => {
    const { day, tasks, connection } = get();
    const now = planningDay();
    if (day.date === now) return;
    if (connection !== 'online') return; // need open tasks to count skips correctly
    const open = new Set(tasks.filter(isOpen).map((t) => t.id));
    saveSkips(rollSkips(get().skips, day.pick, day.done, open, Object.keys(day.steps ?? {})));
    const named = (ids: string[]) => ids.map((id) => ({ id, title: titleOf(id) }));
    const steps = stepsOf(day);
    if (day.pick.length || steps.length) {
      useReviews.getState().keepDay({
        date: day.date,
        done: named(day.done).map((t) => doneTask(day, t.id, t.title)),
        left: named(day.pick.filter((id) => !day.done.includes(id) && open.has(id))),
        steps,
      });
    }
    saveDay(emptyDay());
  };

  const applyVersioned = ({ task, version }: VersionedTask) => {
    const { tasks, versions } = get();
    const open = isOpen(task);
    const exists = tasks.some((t) => t.id === task.id);
    const next = open
      ? exists
        ? tasks.map((t) => (t.id === task.id ? task : t))
        : [...tasks, task]
      : tasks.filter((t) => t.id !== task.id);
    set({ tasks: next, versions: { ...versions, [task.id]: version }, etag: null });
  };

  const known = (id: string): VersionedTask | undefined => {
    const { tasks, versions } = get();
    const task = tasks.find((t) => t.id === id);
    const version = versions[id];
    return task && version ? { task, version } : undefined;
  };

  /** Bring Mindwtr's `today` tag and focus flags in line with the pick. */
  const syncToMindwtr = (resetOthers: boolean, removed: string[] = []) => {
    syncing += 1;
    markUnsynced(removed);
    return serial(async () => {
      localStorage.setItem(WRITE_LOCK_KEY, String(Date.now() + 60_000));
      const { day, focusLimit } = get();
      const pending = [...new Set([...removed, ...(day.removedPending ?? [])])];
      const target = syncTarget(day.pick, day.done, focusLimit, resetOthers, pending);
      const pickIds = new Set(day.pick);
      // Fresh list first, so we compare against what Mindwtr has right now.
      await get().refresh(true);
      const order = plannedWrites(get().tasks, target, day.pick);
      if (get().connection !== 'online') return; // stays unsynced; replayed when Mindwtr is back
      let failed = false;
      for (const id of order) {
        try {
          const result = await updateTask(mindwtr, id, (task) => patchFor(task, target, pickIds), known(id));
          // A star Mindwtr didn't take (its focus limit is full) is fine: no notice.
          applyVersioned(result);
        } catch (error) {
          // A star Mindwtr won't take (focus limit) must not hold up the rest:
          // write the same change without the star, quietly. The star is only a
          // convenience for Mindwtr's own Focus view; checking off works without it.
          // Only for a plain refusal (4xx, not a version clash): anything else stays a failure and is retried.
          const starOnly = target.focused.has(id) && error instanceof ApiError && error.status >= 400 && error.status < 500 && !error.isConflict;
          const retried = starOnly
            ? await updateTask(mindwtr, id, (task) => {
                const patch = patchFor(task, target, pickIds);
                if (!patch) return null;
                const { isFocusedToday: _star, ...rest } = patch;
                return Object.keys(rest).length ? rest : null;
              }).then(
                (result) => {
                  applyVersioned(result);
                  return true;
                },
                () => false,
              )
            : false;
          if (!retried) {
            failed = true;
            addError(message(error));
          }
        }
      }
      // Done only if nothing changed in the meantime; otherwise the next sync covers it.
      const latest = get().day;
      if (!failed && latest.pick.join() === day.pick.join()) {
        saveDay({ ...latest, unsynced: false, removedPending: (latest.removedPending ?? []).filter((id) => !pending.includes(id)) });
      }
    }).finally(() => {
      syncing -= 1;
      if (syncing === 0) localStorage.removeItem(WRITE_LOCK_KEY);
    });
  };

  return {
    connection: 'connecting',
    connectionError: null,
    tasks: [],
    versions: {},
    etag: null,
    projects: [],
    areas: [],
    focusLimit: 3,
    day: loadDay(),
    skips: readJson<Record<string, number>>(SKIPS_KEY, {}),
    errors: [],
    dismissError(id) {
      set({ errors: get().errors.filter((e) => e.id !== id) });
    },
    reportError: (text) => addError(text),
    busy: false,

    start() {
      let stopped = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let ticks = 0;
      const loop = async () => {
        if (stopped) return;
        await get().refresh(ticks % 15 === 0); // projects/areas/limit every ~minute
        ticks += 1;
        rollDayIfNeeded();
        timer = setTimeout(loop, POLL_MS);
      };
      void loop();
      const onStorage = (event: StorageEvent) => {
        if (event.key === DAY_KEY) set({ day: loadDay() });
        if (event.key === SKIPS_KEY) set({ skips: readJson(SKIPS_KEY, {}) });
      };
      const onFocus = () => void get().refresh();
      window.addEventListener('storage', onStorage);
      window.addEventListener('focus', onFocus);
      return () => {
        stopped = true;
        clearTimeout(timer);
        window.removeEventListener('storage', onStorage);
        window.removeEventListener('focus', onFocus);
      };
    },

    async refresh(full = false) {
      try {
        const etag = full ? null : get().etag;
        const list = await mindwtr.listTasks(etag);
        const before = get().tasks;
        const wasOnline = get().connection === 'online';
        const updates: Partial<State> = { connection: 'online', connectionError: null };
        if (list) Object.assign(updates, { tasks: list.tasks, versions: list.versions, etag: list.etag });
        if (full || get().projects.length === 0) {
          const [projects, areas, limit] = await Promise.all([mindwtr.listProjects(), mindwtr.listAreas(), focusTaskLimit()]);
          Object.assign(updates, { projects, areas, ...(limit ? { focusLimit: limit } : {}) });
        }
        set(updates);
        // Tasks completed in Mindwtr itself count as done here too, and once
        // the day has started the list follows the `today` tag.
        if (list) {
          let { day } = get();
          const reconcile = mayReconcile({
            owner: ownsPick(),
            started: day.started,
            sameDay: day.date === planningDay(),
            unsynced: Boolean(day.unsynced),
            writing: syncing > 0 || writeLockActive(),
          });
          if (reconcile) {
            const tagged = list.tasks.filter((t) => hasTodayTag(t) && isOpen(t)).map((t) => t.id);
            const pick = reconcilePick(day.pick, day.done, tagged);
            if (pick.join() !== day.pick.join()) {
              saveDay({ ...day, pick });
              day = get().day;
            }
          }
          const open = new Set(list.tasks.map((t) => t.id));
          const finished = day.pick.filter((id) => !open.has(id) && !day.done.includes(id) && !reopening.has(id));
          if (finished.length) {
            const titles = { ...(day.doneTitles ?? {}) };
            for (const id of finished) titles[id] ??= before.find((t) => t.id === id)?.title ?? '';
            saveDay({ ...day, done: [...day.done, ...finished], doneTitles: titles, ...finishing(day, finished) });
          }
        }
        // Back online with pick changes Mindwtr hasn't seen: write them now (one window does it).
        const now = get().day;
        const due = !wasOnline || Date.now() - lastReplay > REPLAY_EVERY_MS; // a failed write is retried every minute
        if (due && now.started && now.unsynced && ownsPick() && syncing === 0 && !writeLockActive()) {
          lastReplay = Date.now();
          void syncToMindwtr(false);
        }
      } catch (error) {
        const snap = error instanceof UnreachableError ? await snapshot() : null;
        if (snap) {
          const limit = await focusTaskLimit();
          set({
            connection: 'readonly',
            connectionError: message(error),
            tasks: snap.tasks as Task[],
            projects: snap.projects as Project[],
            areas: (snap.areas as Area[]).sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
            versions: {},
            etag: null,
            ...(limit ? { focusLimit: limit } : {}),
          });
        } else {
          set({ connection: 'offline', connectionError: message(error) });
        }
      }
    },

    setPick(pick) {
      saveDay({ ...get().day, pick });
    },

    togglePick(id, order) {
      const { day } = get();
      const removing = day.pick.includes(id);
      // Added again while its block is still planned: straight to its place in the calendar's order.
      const added = order ?? [...day.pick, id];
      const pick = removing ? day.pick.filter((x) => x !== id) : day.blocks?.[id] ? byCalendar(added, day.blocks) : added;
      recordUndo(`${removing ? 'Took out of' : 'Picked for'} today: “${titleOf(id)}”`, async () => {
        if (removing) return repick(id, day.pick);
        await undoOrder(day.pick, pick.filter((x) => x !== id));
        await unpick(id);
      });
      saveDay({ ...day, pick });
      // On today a few times without getting done: ask what's in the way. It is already
      // added, so ignoring the question costs nothing.
      if (!removing && (get().skips[id] ?? 0) >= SKIP_PROMPT_THRESHOLD && ownsPick()) set({ asking: id });
      // (syncToMindwtr marks the day unsynced until the write gets through)
      if (day.started) void syncToMindwtr(false, removing ? [id] : []);
    },

    async startDay() {
      set({ busy: true });
      try {
        saveDay({ ...get().day, started: true });
        await syncToMindwtr(true);
        return !get().day.unsynced;
      } finally {
        set({ busy: false });
      }
    },

    async complete(id, pastDay) {
      const record = undoRecorder();
      const title = get().tasks.find((t) => t.id === id)?.title ?? '';
      const { day } = get();
      const listed = !pastDay || day.pick.includes(id);
      const ick = ickBeaten(day, id);
      const answers = useIcks.getState().icks[id];
      if (listed) saveDay({
        ...day,
        ...finishing(day, [id]),
        done: day.done.includes(id) ? day.done : [...day.done, id],
        doneTitles: { ...(day.doneTitles ?? {}), [id]: title },
        skipped: [],
      });
      const { [id]: _cleared, ...rest } = get().skips;
      saveSkips(rest);
      let untagged = false;
      try {
        await serial(async () => {
          let current = known(id) ?? (await mindwtr.getTask(id));
          // Mindwtr copies tags onto the next instance of a repeating task; take
          // `today` off first, so tomorrow's copy doesn't land back in today's pick.
          if (current.task.recurrence && hasTodayTag(current.task)) {
            current = await updateTask(mindwtr, id, (task) => (hasTodayTag(task) ? { tags: withTodayTag(task.tags, false) } : null), current);
            untagged = true;
          }
          let result: VersionedTask;
          try {
            try {
              result = await mindwtr.completeTask(id, current.version);
            } catch (error) {
              if (!(error instanceof ApiError && error.isConflict)) throw error;
              current = await mindwtr.getTask(id);
              if (!isOpen(current.task)) return; // already done elsewhere
              result = await mindwtr.completeTask(id, current.version);
            }
          } catch (error) {
            // A repeat rule Mindwtr's Local API can't step (e.g. weekly on chosen days): do it ourselves.
            if (!(error instanceof ApiError && error.code === 'recurrence_requires_app')) throw error;
            const { completeByHand } = await recurring();
            const hand = await completeByHand(mindwtr, await mindwtr.getTask(id));
            result = hand.done;
            const d = get().day;
            saveDay({ ...d, handDone: { ...(d.handDone ?? {}), [id]: hand.undo } });
          }
          applyVersioned(result);
        });
        if (pastDay) useReviews.getState().markDoneOn(pastDay, id, ick);
        if (listed) record(`Done: “${title}”`, () => {
          if (answers) useIcks.getState().save(id, answers); // cleared once it was done
          return get().reopen(id);
        });
        await syncToMindwtr(false);
        return true;
      } catch (error) {
        // Undo locally so the task isn't lost from view, and put back the `today`
        // tag taken off above, or the next poll would drop it from the pick.
        const d = get().day;
        saveDay({ ...d, done: d.done.filter((x) => x !== id) });
        addError(`Couldn't complete "${title}": ${message(error)}`);
        if (untagged) await serial(() => updateTask(mindwtr, id, (task) => (isOpen(task) && !hasTodayTag(task) ? { tags: withTodayTag(task.tags, true) } : null)))
          .then(applyVersioned, () => undefined);
        return false;
      }
    },

    async skip(id, within) {
      const { day } = get();
      const active = activePick(day.pick, day.done);
      const visible = within ?? active;
      if (visible.length < 2 || visible[0] !== id) return;
      const next = skipCurrent(visible, day.skipped ?? []);
      recordUndo(`Skipped “${titleOf(id)}”`, () => reorderBack(day.pick, day.skipped ?? []));
      const doneSet = new Set(day.done);
      const reordered = mergeSubset(active, next.active);
      saveDay({ ...day, pick: [...reordered, ...day.pick.filter((x) => doneSet.has(x))], skipped: next.skipped });
      await syncToMindwtr(false);
    },

    async reorder(pick) {
      const before = get().day.pick;
      if (before.join() !== pick.join()) recordUndo('Changed the order', () => reorderBack(before));
      saveDay({ ...get().day, pick });
      if (get().day.started) await syncToMindwtr(false);
    },

    async removeFromPick(id) {
      const { day } = get();
      recordUndo(`Took out of today: “${titleOf(id)}”`, () => repick(id, day.pick));
      saveDay({ ...day, pick: day.pick.filter((x) => x !== id) });
      if (day.started) await syncToMindwtr(false, [id]);
    },

    async quickAdd(title, props, newProject, position) {
      const record = undoRecorder();
      const finalProps: Record<string, unknown> = { ...props };
      if (newProject && !finalProps.projectId) {
        const project = await mindwtr.createProject(newProject.title, newProject.areaId);
        finalProps.projectId = project.id;
        delete finalProps.areaId;
        set({ projects: [...get().projects, project] });
      }
      finalProps.startTime ??= today();
      const tags = Array.isArray(finalProps.tags) ? (finalProps.tags as string[]) : [];
      if (!tags.some((t) => t.toLowerCase() === TODAY_TAG)) finalProps.tags = [...tags, TODAY_TAG];
      if (!finalProps.status || finalProps.status === 'inbox') finalProps.status = 'next';
      const key = newIdempotencyKey();
      let created: VersionedTask;
      try {
        created = await serial(async () => {
          try {
            return await mindwtr.createTask(title, finalProps, key);
          } catch (error) {
            if (error instanceof UnreachableError) return mindwtr.createTask(title, finalProps, key); // same key: no duplicate
            throw error;
          }
        });
      } catch (error) {
        // Don't leave an empty project behind that was made just for this task.
        if (newProject && finalProps.projectId && finalProps.projectId !== props.projectId) {
          const projectId = String(finalProps.projectId);
          await mindwtr.deleteProject(projectId).then(
            () => set({ projects: get().projects.filter((p) => p.id !== projectId) }),
            () => undefined,
          );
        }
        throw error;
      }
      applyVersioned(created);
      const { day } = get();
      saveDay({ ...day, pick: insertIntoPick(day.pick, day.done, created.task.id, position) });
      record(`Added “${created.task.title}”`, async () => {
        // Mindwtr keeps deleted tasks in its trash, so this can be restored there.
        const d = get().day;
        saveDay({ ...d, pick: d.pick.filter((x) => x !== created.task.id) });
        await serial(() => mindwtr.deleteTask(created.task.id));
        set({ tasks: get().tasks.filter((t) => t.id !== created.task.id) });
      });
      if (get().day.started) await syncToMindwtr(false);
      return created.task;
    },

    async toggleChecklistItem(taskId, itemId) {
      const record = undoRecorder();
      let was: boolean | undefined;
      try {
        const result = await serial(() =>
          updateTask(
            mindwtr,
            taskId,
            (task) => {
              const list = task.checklist ?? [];
              if (!list.some((item) => item.id === itemId)) return null;
              return {
                // Keep every field Mindwtr has on an item, not only the ones this app knows.
                checklist: list.map((item) => {
                  if (item.id !== itemId) return item;
                  was = Boolean(item.isCompleted);
                  return { ...item, isCompleted: !item.isCompleted };
                }),
              };
            },
            known(taskId),
          ),
        );
        applyVersioned(result);
        const back = was;
        if (back !== undefined) {
          record(`${back ? 'Unticked' : 'Ticked'} a step of “${titleOf(taskId)}”`, async () => {
            applyVersioned(await serial(() => updateTask(mindwtr, taskId, (task) => {
              const list = task.checklist ?? [];
              const item = list.find((x) => x.id === itemId);
              return !item || Boolean(item.isCompleted) === back ? null : { checklist: list.map((x) => (x.id === itemId ? { ...x, isCompleted: back } : x)) };
            })));
          });
        }
      } catch (error) {
        addError(message(error));
      }
    },

    asking: null,
    stopAsking() {
      const id = get().asking;
      if (id) get().clearMisses(id);
      set({ asking: null });
    },
    clearMisses(id) {
      const { [id]: _gone, ...rest } = get().skips;
      saveSkips(rest);
    },
    tookStep(id, step) {
      const { day } = get();
      saveDay({ ...day, steps: { ...(day.steps ?? {}), [id]: { title: titleOf(id), steps: [...(day.steps?.[id]?.steps ?? []), step] } } });
      get().clearMisses(id);
    },
    patchDay(patch) {
      saveDay({ ...get().day, ...patch });
    },

    async addSteps(id, titles) {
      const record = undoRecorder();
      const clean = titles.map((t) => t.trim()).filter(Boolean);
      if (!clean.length) return;
      const added = clean.map((title) => ({ id: newItemId(), title, isCompleted: false }));
      try {
        const result = await serial(() =>
          updateTask(
            mindwtr,
            id,
            (task) => ({
              checklist: [
                ...(task.checklist ?? []), // unchanged, with any fields this app doesn't know
                ...added.filter((item) => !(task.checklist ?? []).some((x) => x.id === item.id)),
              ],
            }),
            known(id),
          ),
        );
        applyVersioned(result);
        const ids = new Set(added.map((a) => a.id));
        record(`Added steps to “${titleOf(id)}”`, async () => {
          applyVersioned(await serial(() => updateTask(mindwtr, id, (task) => {
            const list = task.checklist ?? [];
            return list.some((item) => ids.has(item.id)) ? { checklist: list.filter((item) => !ids.has(item.id)) } : null;
          })));
        });
      } catch (error) {
        addError(message(error));
      }
    },

    assignBlock(taskId, eventId) {
      const { day } = get();
      const before = day.blocks?.[taskId] ?? null;
      const { [taskId]: _old, ...rest } = day.blocks ?? {};
      const blocks = eventId ? { ...rest, [taskId]: eventId } : rest;
      const pick = eventId ? byCalendar(day.pick, blocks) : day.pick;
      if (before === eventId && pick.join() === day.pick.join()) return;
      recordUndo(eventId ? `Planned “${titleOf(taskId)}” in a block` : `Took “${titleOf(taskId)}” out of its block`, () => {
        setBlock(taskId, before);
        return undoOrder(day.pick, pick);
      });
      saveDay({ ...day, blocks, pick });
      if (day.started && pick.join() !== day.pick.join()) void syncToMindwtr(false);
    },

    planInBlock(taskId, eventId) {
      const { day } = get();
      const blockBefore = day.blocks?.[taskId] ?? null;
      const picked = !day.pick.includes(taskId);
      const record = undoRecorder();
      withoutRecording(() => {
        if (picked) get().togglePick(taskId);
        get().assignBlock(taskId, eventId);
      });
      const after = get().day.pick;
      if (!picked && blockBefore === eventId && after.join() === day.pick.join()) return;
      record(`Planned “${titleOf(taskId)}” in a block`, async () => {
        setBlock(taskId, blockBefore);
        await undoOrder(day.pick, picked ? after.filter((x) => x !== taskId) : after);
        if (picked) await unpick(taskId);
      });
    },

    knowFirstStep(id) {
      const { day } = get();
      if (!(day.scoped ?? []).includes(id)) saveDay({ ...day, scoped: [...(day.scoped ?? []), id] });
    },

    renameTask: async (id, title) => void (await get().editTask(id, { title })),

    moveToPlace: (id, place) => get().editTask(id, { place }),

    async editTask(id, { title, contexts = [], tags = [], place: wanted }) {
      const record = undoRecorder();
      const before = get().tasks.find((t) => t.id === id);
      if (!before) return null;
      const base = known(id); // before the optimistic change below, so the write isn't skipped
      // Where it is already: nothing to move (a move would drop its section).
      const there = wanted && ('projectId' in wanted ? wanted.projectId === before.projectId : 'areaId' in wanted && !('newProject' in wanted) && !before.projectId && wanted.areaId === before.areaId);
      const place = there ? undefined : wanted;
      type Where = Pick<Task, 'projectId' | 'sectionId' | 'areaId'>;
      const show = (patch: Partial<Task>) => set({ tasks: get().tasks.map((t) => (t.id === id ? { ...t, ...patch } : t)) });
      const fields = (w: Where) => ({ projectId: w.projectId ?? null, sectionId: w.sectionId ?? null, areaId: w.areaId ?? null });
      const was: Where = { projectId: before.projectId, sectionId: before.sectionId, areaId: before.areaId };
      const newTitle = title?.trim() && title.trim() !== before.title ? title.trim() : undefined;
      const missing = (list: string[], have: string[] | undefined) => list.filter((x) => !(have ?? []).some((h) => h.toLowerCase() === x.toLowerCase()));
      const newContexts = missing(contexts, before.contexts);
      const newTags = missing(tags, before.tags);
      if (!newTitle && !newContexts.length && !newTags.length && !place) return null;
      // Added to what the task has by then, so nothing set elsewhere meanwhile is lost.
      const labels = (t: Task): Partial<Task> => ({
        ...(newTitle ? { title: newTitle } : {}),
        ...(newContexts.length ? { contexts: [...(t.contexts ?? []), ...missing(newContexts, t.contexts)] } : {}),
        ...(newTags.length ? { tags: [...(t.tags ?? []), ...missing(newTags, t.tags)] } : {}),
      });
      let shown: Where | undefined;
      const showPlace = (to: Where) => show((shown = { projectId: undefined, sectionId: undefined, areaId: undefined, ...to }));
      let made: Project | undefined;
      const dropMade = async () => {
        const project = made;
        if (!project || get().tasks.some((t) => t.projectId === project.id)) return;
        await mindwtr.deleteProject(project.id);
        set({ projects: get().projects.filter((p) => p.id !== project.id) });
      };
      show(labels(before));
      if (place && !('newProject' in place)) showPlace('projectId' in place ? { projectId: place.projectId } : 'areaId' in place ? { areaId: place.areaId } : {});
      try {
        await serial(async () => {
          if (place && 'newProject' in place) {
            // It may have been made in Mindwtr or the other window a moment ago.
            const projects = await mindwtr.listProjects();
            const same = sameTitle(projects, place.newProject);
            made = same ? undefined : await mindwtr.createProject(place.newProject, place.areaId);
            set({ projects: made ? [...projects, made] : projects });
            const to = (same ?? made)!.id;
            if (to !== before.projectId) showPlace({ projectId: to });
          }
          const to = shown;
          applyVersioned(await updateTask(mindwtr, id, (t) => ({ ...labels(t), ...(to ? fields(to) : {}) }), base));
        });
        const what = place && !newTitle && !newContexts.length && !newTags.length ? 'Moved' : newTitle && !place && !newContexts.length && !newTags.length ? 'Renamed' : 'Changed';
        record(`${what} “${before.title}”`, async () => {
          try {
            const without = (list: string[] | undefined, gone: string[]) => (list ?? []).filter((x) => !gone.includes(x));
            applyVersioned(
              await serial(() =>
                updateTask(mindwtr, id, (t) => ({
                  ...(newTitle ? { title: before.title } : {}),
                  ...(newContexts.length ? { contexts: without(t.contexts, newContexts) } : {}),
                  ...(newTags.length ? { tags: without(t.tags, newTags) } : {}),
                  // Moving between projects puts a task last; this also restores its place in the project.
                  ...(shown ? { ...fields(was), ...(was.projectId ? { order: before.order ?? before.orderNum ?? null } : {}) } : {}),
                })),
              ),
            );
            await dropMade();
          } catch (error) {
            addError(message(error));
          }
        });
        return shown?.projectId ? `p:${shown.projectId}` : shown?.areaId ? `a:${shown.areaId}` : null;
      } catch (error) {
        addError(message(error));
        const now = get().tasks.find((t) => t.id === id);
        show({
          ...(newTitle && now?.title === newTitle ? { title: before.title } : {}),
          ...(newContexts.length ? { contexts: before.contexts } : {}),
          ...(newTags.length ? { tags: before.tags } : {}),
          // Unless it was moved again meanwhile.
          ...(now && shown && now.projectId === shown.projectId && now.areaId === shown.areaId ? was : {}),
        });
        await dropMade().catch(() => undefined); // no empty project left behind
        return null;
      }
    },

    async reopen(id) {
      const record = undoRecorder();
      const { day } = get();
      if (!day.done.includes(id)) return;
      reopening.add(id);
      saveDay({ ...day, done: day.done.filter((x) => x !== id) });
      try {
        await serial(async () => {
          const hand = get().day.handDone?.[id];
          if (hand) {
            const { reopenByHand } = await recurring();
            applyVersioned(await reopenByHand(mindwtr, id, hand));
            const { [id]: _gone, ...others } = get().day.handDone ?? {};
            saveDay({ ...get().day, handDone: others });
            return;
          }
          let current = await mindwtr.getTask(id);
          if (current.task.status === 'done') {
            try {
              current = await mindwtr.reopenTask(id, current.version);
            } catch (error) {
              if (!(error instanceof ApiError && error.isConflict)) throw error;
              const fresh = await mindwtr.getTask(id);
              current = fresh.task.status === 'done' ? await mindwtr.reopenTask(id, fresh.version) : fresh;
            }
          }
          applyVersioned(current);
        });
        record(`Unchecked “${titleOf(id)}”`, () => get().complete(id));
        await syncToMindwtr(false); // today tag and star back
      } catch (error) {
        const d = get().day;
        if (!d.done.includes(id)) saveDay({ ...d, done: [...d.done, id] });
        addError(`Couldn't reopen "${get().day.doneTitles?.[id] ?? 'task'}": ${message(error)}`);
      } finally {
        reopening.delete(id);
      }
    },

    moveToSomeday: (id) => shelve(id, 'to Someday', () => ({ status: 'someday' })),

    moveToWaiting: (id, on) =>
      shelve(id, 'to Waiting', (task) => {
        const line = on.trim() ? `Waiting on: ${on.trim()}` : '';
        return { status: 'waiting', ...(line ? { description: [task.description?.trim(), line].filter(Boolean).join('\n\n') } : {}) };
      }),

    planFor: (id, when) => shelve(id, 'to another day', (task) => ({ startTime: when, ...(task.status === 'inbox' ? { status: 'next' } : {}) })),

    async breakDown(id, titles) {
      const record = undoRecorder();
      const made: Task[] = [];
      try {
        const { task } = known(id) ?? (await mindwtr.getTask(id));
        const props: Record<string, unknown> = {
          status: 'next',
          tags: withTodayTag(task.tags, false),
          contexts: task.contexts ?? [],
          ...(task.projectId ? { projectId: task.projectId } : task.areaId ? { areaId: task.areaId } : {}),
          ...(task.projectId && task.sectionId ? { sectionId: task.sectionId } : {}),
        };
        for (const title of titles) {
          const key = newIdempotencyKey();
          const created = await serial(() =>
            mindwtr.createTask(title, props, key).catch((error: unknown) => {
              if (error instanceof UnreachableError) return mindwtr.createTask(title, props, key); // same key: no duplicate
              throw error;
            }),
          );
          applyVersioned(created);
          made.push(created.task);
        }
      } catch (error) {
        addError(message(error));
      }
      if (made.length) {
        record(`Broke down “${titleOf(id)}”`, async () => {
          for (const t of made) {
            await unpick(t.id);
            await serial(() => mindwtr.deleteTask(t.id)); // into Mindwtr's trash
            set({ tasks: get().tasks.filter((x) => x.id !== t.id) });
          }
        });
      }
      return made;
    },
  };
});
