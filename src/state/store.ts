// App state: Mindwtr data (polled), today's pick and the skip counter (local).
//
// The pick, done list and skip counts live in localStorage, which both windows
// (triage and strip) share; a `storage` event keeps the other window in step.
// Mindwtr stays the source of truth for tasks: every check-off, tag and focus
// change is written there straight away, and the poll brings changes made in
// Mindwtr itself back in within a few seconds.
import { create } from 'zustand';
import { ApiError, mindwtr, newIdempotencyKey, UnreachableError, updateTask, type VersionedTask } from '../backend/mindwtr';
import { focusTaskLimit, snapshot } from '../backend/transport';
import type { Area, Project, Task } from '../types';
import { activePick, hasTodayTag, isoDate, isOpen, plannedWrites, patchFor, reconcilePick, rollSkips, skipCurrent, syncTarget, TODAY_TAG, mergeSubset } from './logic';

const POLL_MS = 4000;
const DAY_KEY = 'intendwtr.day';
const SKIPS_KEY = 'intendwtr.skips';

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
  /** Tasks skipped since the last check-off; skipping passes over them. */
  skipped?: string[];
  /** Picked tasks whose "First step?" prompt was answered with "I know it". */
  scoped?: string[];
  /** Time blocks: task id → calendar event id of the work block it is planned in. */
  blocks?: Record<string, string>;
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
  writeError: string | null;
  busy: boolean;
}

interface Actions {
  start: () => () => void;
  refresh: (full?: boolean) => Promise<void>;
  setPick: (pick: string[]) => void;
  togglePick: (id: string) => void;
  /** Finish morning triage: reset the `today` tag to the pick and set focus. */
  startDay: () => Promise<void>;
  complete: (id: string) => Promise<void>;
  /** Moves the current task down one. `within`: the list the strip shows (e.g. the running block's tasks); defaults to all of today. */
  skip: (id: string, within?: string[]) => Promise<void>;
  reorder: (pick: string[]) => Promise<void>;
  removeFromPick: (id: string) => Promise<void>;
  quickAdd: (title: string, props: Record<string, unknown>, newProject?: { title: string; areaId?: string }) => Promise<Task>;
  keepSkipped: (id: string) => void;
  /** Ticks or unticks one checklist item (Mindwtr's subtasks) of a task. */
  toggleChecklistItem: (taskId: string, itemId: string) => Promise<void>;
  moveToSomeday: (id: string) => Promise<void>;
  /** Renames a task in Mindwtr (If-Match, re-read and retried on conflict). */
  renameTask: (id: string, title: string) => Promise<void>;
  /** Scoping check: appends steps to a task's checklist (Mindwtr's subtasks). */
  addSteps: (id: string, titles: string[]) => Promise<void>;
  /** Scoping check: "I know the first step" — stop asking for this task today. */
  knowFirstStep: (id: string) => void;
  /** Time blocks: plans a picked task in a work block (an event id), or takes it out (null). */
  assignBlock: (taskId: string, eventId: string | null) => void;
  clearWriteError: () => void;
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
  return { date: today(), pick: [], done: [], started: false };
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

export const useStore = create<Store>((set, get) => {
  const saveDay = (day: DayState) => {
    localStorage.setItem(DAY_KEY, JSON.stringify(day));
    set({ day });
  };
  const saveSkips = (skips: Record<string, number>) => {
    localStorage.setItem(SKIPS_KEY, JSON.stringify(skips));
    set({ skips });
  };

  /** A new calendar day: count yesterday's unfinished picks, start empty. */
  const rollDayIfNeeded = () => {
    const { day, tasks, connection } = get();
    if (day.date === today()) return;
    if (connection !== 'online') return; // need open tasks to count skips correctly
    const open = new Set(tasks.filter(isOpen).map((t) => t.id));
    saveSkips(rollSkips(get().skips, day.pick, day.done, open));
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
    return serial(async () => {
      const { day, focusLimit } = get();
      const target = syncTarget(day.pick, day.done, focusLimit, resetOthers, removed);
      const pickIds = new Set(day.pick);
      // Fresh list first, so we compare against what Mindwtr has right now.
      await get().refresh(true);
      const order = plannedWrites(get().tasks, target, day.pick);
      const problems: string[] = [];
      for (const id of order) {
        try {
          const result = await updateTask(mindwtr, id, (task) => patchFor(task, target, pickIds), known(id));
          applyVersioned(result);
          if (target.focused.has(id) && !result.task.isFocusedToday && isOpen(result.task)) {
            problems.push(`"${result.task.title}" couldn't be focused in Mindwtr (focus limit, or not available yet).`);
          }
        } catch (error) {
          problems.push(message(error));
        }
      }
      set({ writeError: problems.length ? problems.join(' ') : null });
    }).finally(() => {
      syncing -= 1;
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
    writeError: null,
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
          if (day.started && day.date === today() && syncing === 0) {
            const tagged = list.tasks.filter((t) => hasTodayTag(t) && isOpen(t)).map((t) => t.id);
            const pick = reconcilePick(day.pick, day.done, tagged);
            if (pick.join() !== day.pick.join()) {
              saveDay({ ...day, pick });
              day = get().day;
            }
          }
          const open = new Set(list.tasks.map((t) => t.id));
          const finished = day.pick.filter((id) => !open.has(id) && !day.done.includes(id));
          if (finished.length) {
            const titles = { ...(day.doneTitles ?? {}) };
            for (const id of finished) titles[id] ??= before.find((t) => t.id === id)?.title ?? '';
            saveDay({ ...day, done: [...day.done, ...finished], doneTitles: titles });
          }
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

    togglePick(id) {
      const { day } = get();
      const removing = day.pick.includes(id);
      saveDay({ ...day, pick: removing ? day.pick.filter((x) => x !== id) : [...day.pick, id] });
      if (day.started) void syncToMindwtr(false, removing ? [id] : []);
    },

    async startDay() {
      set({ busy: true });
      try {
        saveDay({ ...get().day, started: true });
        await syncToMindwtr(true);
      } finally {
        set({ busy: false });
      }
    },

    async complete(id) {
      const title = get().tasks.find((t) => t.id === id)?.title ?? '';
      const { day } = get();
      saveDay({
        ...day,
        done: day.done.includes(id) ? day.done : [...day.done, id],
        doneTitles: { ...(day.doneTitles ?? {}), [id]: title },
        skipped: [],
      });
      const { [id]: _cleared, ...rest } = get().skips;
      saveSkips(rest);
      try {
        await serial(async () => {
          const current = known(id) ?? (await mindwtr.getTask(id));
          let result: VersionedTask;
          try {
            result = await mindwtr.completeTask(id, current.version);
          } catch (error) {
            if (!(error instanceof ApiError && error.isConflict)) throw error;
            const fresh = await mindwtr.getTask(id);
            if (!isOpen(fresh.task)) return; // already done elsewhere
            result = await mindwtr.completeTask(id, fresh.version);
          }
          applyVersioned(result);
        });
        await syncToMindwtr(false);
      } catch (error) {
        // Undo locally so the task isn't lost from view.
        const d = get().day;
        saveDay({ ...d, done: d.done.filter((x) => x !== id) });
        set({ writeError: `Couldn't complete "${title}": ${message(error)}` });
      }
    },

    async skip(id, within) {
      const { day } = get();
      const active = activePick(day.pick, day.done);
      const visible = within ?? active;
      if (visible.length < 2 || visible[0] !== id) return;
      const next = skipCurrent(visible, day.skipped ?? []);
      const doneSet = new Set(day.done);
      const reordered = mergeSubset(active, next.active);
      saveDay({ ...day, pick: [...reordered, ...day.pick.filter((x) => doneSet.has(x))], skipped: next.skipped });
      await syncToMindwtr(false);
    },

    async reorder(pick) {
      saveDay({ ...get().day, pick });
      if (get().day.started) await syncToMindwtr(false);
    },

    async removeFromPick(id) {
      const { day } = get();
      saveDay({ ...day, pick: day.pick.filter((x) => x !== id) });
      if (day.started) await syncToMindwtr(false, [id]);
    },

    async quickAdd(title, props, newProject) {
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
      const created = await serial(async () => {
        try {
          return await mindwtr.createTask(title, finalProps, key);
        } catch (error) {
          if (error instanceof UnreachableError) return mindwtr.createTask(title, finalProps, key); // same key: no duplicate
          throw error;
        }
      });
      applyVersioned(created);
      const { day } = get();
      saveDay({ ...day, pick: [...day.pick, created.task.id] });
      if (get().day.started) await syncToMindwtr(false);
      return created.task;
    },

    async toggleChecklistItem(taskId, itemId) {
      try {
        const result = await serial(() =>
          updateTask(
            mindwtr,
            taskId,
            (task) => {
              const list = task.checklist ?? [];
              if (!list.some((item) => item.id === itemId)) return null;
              return {
                checklist: list.map((item) =>
                  item.id === itemId ? { id: item.id, title: item.title, isCompleted: !item.isCompleted } : { id: item.id, title: item.title, isCompleted: item.isCompleted },
                ),
              };
            },
            known(taskId),
          ),
        );
        applyVersioned(result);
      } catch (error) {
        set({ writeError: message(error) });
      }
    },

    keepSkipped(id) {
      saveSkips({ ...get().skips, [id]: 0 });
    },

    async addSteps(id, titles) {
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
                ...(task.checklist ?? []).map((item) => ({ id: item.id, title: item.title, isCompleted: item.isCompleted })),
                ...added.filter((item) => !(task.checklist ?? []).some((x) => x.id === item.id)),
              ],
            }),
            known(id),
          ),
        );
        applyVersioned(result);
      } catch (error) {
        set({ writeError: message(error) });
      }
    },

    assignBlock(taskId, eventId) {
      const { day } = get();
      const { [taskId]: _old, ...rest } = day.blocks ?? {};
      saveDay({ ...day, blocks: eventId ? { ...rest, [taskId]: eventId } : rest });
    },

    knowFirstStep(id) {
      const { day } = get();
      if (!(day.scoped ?? []).includes(id)) saveDay({ ...day, scoped: [...(day.scoped ?? []), id] });
    },

    async renameTask(id, title) {
      const next = title.trim();
      const before = get().tasks.find((t) => t.id === id)?.title;
      if (!next || next === before) return;
      const base = known(id); // before the optimistic change below, so the write isn't skipped
      set({ tasks: get().tasks.map((t) => (t.id === id ? { ...t, title: next } : t)) });
      try {
        const result = await serial(() => updateTask(mindwtr, id, (task) => (task.title === next ? null : { title: next }), base));
        applyVersioned(result);
      } catch (error) {
        set({ writeError: message(error), tasks: get().tasks.map((t) => (t.id === id && before !== undefined ? { ...t, title: before } : t)) });
      }
    },

    async moveToSomeday(id) {
      try {
        const result = await serial(() =>
          updateTask(mindwtr, id, (task) => (task.status === 'someday' ? null : { status: 'someday', isFocusedToday: false }), known(id)),
        );
        applyVersioned(result);
        const { [id]: _cleared, ...rest } = get().skips;
        saveSkips(rest);
        const { day } = get();
        if (day.pick.includes(id)) saveDay({ ...day, pick: day.pick.filter((x) => x !== id) });
      } catch (error) {
        set({ writeError: message(error) });
      }
    },

    clearWriteError() {
      set({ writeError: null });
    },
  };
});
