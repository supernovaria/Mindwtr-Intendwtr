// The store's async flows against an in-memory Mindwtr: two windows sharing
// the pick, offline then reconnect, version conflicts, the day reset and
// completing a repeating task.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RawRequest, RawResponse } from '../../electron/bridge';
import type { Task } from '../types';

// ---- A fake Mindwtr Local API ----

interface FakeTask extends Record<string, unknown> {
  id: string;
  title: string;
  status: string;
  tags: string[];
  rev: number;
}

const fake = {
  tasks: [] as FakeTask[],
  offline: false,
  requests: [] as string[],
  projects: [] as { id: string; title: string; status: string }[],
  seq: 0,
  reset(tasks: Partial<FakeTask>[]) {
    this.offline = false;
    this.requests = [];
    this.projects = [];
    this.tasks = tasks.map((t, i) => ({ id: `t${i + 1}`, title: `Task ${i + 1}`, status: 'next', tags: [], rev: 1, ...t }) as FakeTask);
  },
  get(id: string) {
    return this.tasks.find((t) => t.id === id);
  },
  /** Someone else (Mindwtr itself) edits a task: its version changes. */
  touch(id: string, change: Partial<FakeTask>) {
    const t = this.get(id)!;
    Object.assign(t, change, { rev: t.rev + 1 });
  },
};

class FakeUnreachable extends Error {}
const version = (t: FakeTask) => `v${t.rev}`;
const ok = (body: unknown, status = 200): RawResponse => ({ status, etag: null, body });
const open = (t: FakeTask) => t.status !== 'done' && t.status !== 'archived';

function handle(req: RawRequest): RawResponse {
  const [path] = req.path.split('?');
  const parts = path.split('/').filter(Boolean);
  fake.requests.push(`${req.method} ${path}`);
  if (req.method === 'GET' && path === '/tasks') {
    const list = fake.tasks.filter(open);
    return ok({ tasks: structuredClone(list), versions: Object.fromEntries(list.map((t) => [t.id, version(t)])) });
  }
  if (req.method === 'GET' && path === '/projects') return ok({ projects: fake.projects });
  if (req.method === 'GET' && path === '/areas') return ok({ areas: [] });
  if (req.method === 'POST' && path === '/projects') return ok({ project: { id: 'p-new', status: 'active', ...(req.body as object) } }, 201);
  if (req.method === 'DELETE' && parts[0] === 'projects') return ok({});
  if (req.method === 'POST' && path === '/tasks') {
    const { title, props } = req.body as { title: string; props: object };
    if (title === 'refuse me') return ok({ error: 'no' }, 400);
    const t = { id: `t-new-${++fake.seq}`, title, status: 'inbox', tags: [], rev: 1, ...props } as FakeTask;
    fake.tasks.push(t);
    return ok({ task: structuredClone(t), version: version(t) }, 201);
  }
  if (parts[0] === 'tasks' && parts[1]) {
    const t = fake.get(decodeURIComponent(parts[1]));
    if (!t) return ok({ error: 'Task not found' }, 404);
    const ifMatch = req.headers?.['If-Match']?.replace(/"/g, '');
    if (req.method !== 'GET' && ifMatch && ifMatch !== version(t)) return ok({ error: 'Task version does not match', code: 'task_version_conflict' }, 412);
    if (req.method === 'PATCH') Object.assign(t, req.body as object, { rev: t.rev + 1 });
    if (req.method === 'POST' && parts[2] === 'reopen' && t.status === 'done') Object.assign(t, { status: 'next', rev: t.rev + 1 });
    if (req.method === 'POST' && parts[2] === 'complete') {
      Object.assign(t, { status: 'done', isFocusedToday: false, rev: t.rev + 1 });
      // Like Mindwtr: the next instance of a repeating task copies its tags.
      if (t.recurrence) fake.tasks.push({ ...structuredClone(t), id: `t-next-${++fake.seq}`, status: 'next', rev: 1, isFocusedToday: false });
    }
    return ok({ task: structuredClone(t), version: version(t) });
  }
  return ok({ error: 'not handled' }, 400);
}

vi.mock('../backend/transport', () => ({
  bridge: undefined,
  isDesktop: false,
  UnreachableError: FakeUnreachable,
  request: async (req: RawRequest) => {
    if (fake.offline) throw new FakeUnreachable('Mindwtr is closed');
    return handle(req);
  },
  focusTaskLimit: async () => 3,
  snapshot: async () => null,
  connectionInfo: async () => null,
}));

// ---- Browser globals the store uses: shared localStorage, window events, location ----

const storage = new Map<string, string>();
function installGlobals(hash: string) {
  const g = globalThis as Record<string, unknown>;
  g.localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, String(v)),
    removeItem: (k: string) => void storage.delete(k),
  };
  g.location = { hash };
  g.window = { addEventListener: () => {}, removeEventListener: () => {} };
}

/** A fresh store module, as in a newly opened window ('' = triage, '#strip' = strip). */
async function openWindow(hash = '') {
  installGlobals(hash);
  vi.resetModules();
  const mod = await import('./store');
  return mod.useStore;
}

const today = () => {
  const d = new Date(Date.now() - 4 * 3600_000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const tagged = (id: string) => (fake.get(id)?.tags ?? []).includes('#today');
const pickOf = (store: Awaited<ReturnType<typeof openWindow>>) => store.getState().day.pick;

beforeEach(() => {
  storage.clear();
  fake.reset([{ title: 'Write report' }, { title: 'Call bank' }, { title: 'Water plants', recurrence: { rule: 'daily' } }]);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('store: starting the day', () => {
  it('tags and stars the pick in Mindwtr', async () => {
    const store = await openWindow();
    await store.getState().refresh(true);
    store.getState().setPick(['t1', 't2']);
    expect(await store.getState().startDay()).toBe(true);
    expect(tagged('t1') && tagged('t2')).toBe(true);
    expect(fake.get('t1')?.isFocusedToday).toBe(true);
    expect(store.getState().day.unsynced).toBe(false);
  });
});

describe('store: repeating tasks', () => {
  it("completing one doesn't put its next instance back into today's pick", async () => {
    const store = await openWindow();
    await store.getState().refresh(true);
    store.getState().setPick(['t1', 't3']);
    await store.getState().startDay();
    await store.getState().complete('t3');
    await store.getState().refresh(true);
    const next = fake.tasks.find((t) => t.id.startsWith('t-next'));
    expect(next).toBeDefined();
    expect(next!.tags).not.toContain('#today');
    expect(pickOf(store)).not.toContain(next!.id);
    expect(store.getState().day.done).toContain('t3');
  });
});

describe('store: moving to someday', () => {
  it('removes the today tag so the poll does not re-add it', async () => {
    const store = await openWindow();
    await store.getState().refresh(true);
    store.getState().setPick(['t1', 't2']);
    await store.getState().startDay();
    await store.getState().moveToSomeday('t2');
    expect(fake.get('t2')?.status).toBe('someday');
    expect(tagged('t2')).toBe(false);
    await store.getState().refresh(true);
    expect(pickOf(store)).toEqual(['t1']);
  });
});

describe('store: two windows', () => {
  it('only the triage window rebuilds the pick from tags', async () => {
    const triage = await openWindow();
    await triage.getState().refresh(true);
    triage.getState().setPick(['t1']);
    await triage.getState().startDay();

    // Tag a task in Mindwtr itself; the strip must not rewrite the shared pick.
    fake.touch('t2', { tags: ['#today'] });
    const strip = await openWindow('#strip');
    await strip.getState().refresh(true);
    expect(pickOf(strip)).toEqual(['t1']);
    expect(JSON.parse(storage.get('intendwtr.day')!).pick).toEqual(['t1']);
  });

  it("the owner waits while the other window's writes are running", async () => {
    const triage = await openWindow();
    await triage.getState().refresh(true);
    triage.getState().setPick(['t1']);
    await triage.getState().startDay();
    fake.touch('t2', { tags: ['#today'] });
    storage.set('intendwtr.writing', String(Date.now() + 30_000)); // another window is writing
    await triage.getState().refresh(true);
    expect(pickOf(triage)).toEqual(['t1']);
    storage.delete('intendwtr.writing');
    await triage.getState().refresh(true);
    expect(pickOf(triage)).toEqual(['t1', 't2']);
  });
});

describe('store: offline, then reconnect', () => {
  it('keeps pick changes made while Mindwtr was closed and writes them when it is back', async () => {
    const store = await openWindow();
    await store.getState().refresh(true);
    store.getState().setPick(['t1', 't2']);
    await store.getState().startDay();

    fake.offline = true;
    await store.getState().refresh(true);
    expect(store.getState().connection).toBe('offline');
    await store.getState().removeFromPick('t2');
    expect(pickOf(store)).toEqual(['t1']);
    expect(store.getState().day.unsynced).toBe(true);
    expect(tagged('t2')).toBe(true); // Mindwtr hasn't heard yet

    fake.offline = false;
    await store.getState().refresh(true); // stale tags must not undo the change
    expect(pickOf(store)).toEqual(['t1']);
    await vi.waitFor(() => expect(store.getState().day.unsynced).toBe(false));
    expect(tagged('t2')).toBe(false);
    expect(fake.get('t2')?.isFocusedToday).toBe(false);
    await store.getState().refresh(true);
    expect(pickOf(store)).toEqual(['t1']);
  });
});

describe('store: version conflicts', () => {
  it('a rename retries on a stale version and keeps the other change', async () => {
    const store = await openWindow();
    await store.getState().refresh(true);
    fake.touch('t1', { description: 'edited in Mindwtr meanwhile' }); // our copy is now stale
    await store.getState().renameTask('t1', 'Write the report');
    expect(fake.get('t1')?.title).toBe('Write the report');
    expect(fake.get('t1')?.description).toBe('edited in Mindwtr meanwhile');
    expect(fake.requests.filter((r) => r === 'PATCH /tasks/t1')).toHaveLength(2); // 412, then OK
    expect(store.getState().errors).toEqual([]);
  });

  it('moves a task to an area, a project, a new project, and back with undo', async () => {
    const store = await openWindow();
    const { undoLast } = await import('./undo');
    fake.touch('t1', { projectId: 'p1', sectionId: 's1', order: 2 });
    await store.getState().refresh(true);
    expect(await store.getState().moveToPlace('t1', { areaId: 'a1' })).toBe('a:a1');
    expect(fake.get('t1')).toMatchObject({ projectId: null, sectionId: null, areaId: 'a1' });
    await undoLast();
    expect(fake.get('t1')).toMatchObject({ projectId: 'p1', sectionId: 's1', areaId: null, order: 2 });
    fake.touch('t1', { description: 'edited meanwhile' }); // our copy is now stale
    expect(await store.getState().moveToPlace('t1', { newProject: 'Balcony' })).toBe('p:p-new');
    expect(fake.get('t1')).toMatchObject({ projectId: 'p-new', sectionId: null, description: 'edited meanwhile' });
    await undoLast();
    expect(fake.get('t1')).toMatchObject({ projectId: 'p1', sectionId: 's1' });
    expect(fake.requests).toContain('DELETE /projects/p-new');
    expect(store.getState().projects).toEqual([]);
    expect(store.getState().errors).toEqual([]);
  });

  it('renames and assigns in one change, and one undo takes it all back', async () => {
    const store = await openWindow();
    const { undoLast } = await import('./undo');
    fake.touch('t1', { title: 'Call', tags: ['#a'], contexts: [], areaId: 'a1' });
    await store.getState().refresh(true);
    fake.touch('t1', { tags: ['#a', '#added-in-mindwtr'] });
    await store.getState().editTask('t1', { title: 'Call Sam', tags: ['#A', '#b'], contexts: ['@phone'], place: { projectId: 'p1' } });
    expect(fake.get('t1')).toMatchObject({ title: 'Call Sam', tags: ['#a', '#added-in-mindwtr', '#b'], contexts: ['@phone'], projectId: 'p1', areaId: null });
    await undoLast();
    expect(fake.get('t1')).toMatchObject({ title: 'Call', tags: ['#a', '#added-in-mindwtr'], contexts: [], projectId: null, areaId: 'a1' });
    expect(store.getState().errors).toEqual([]);
  });

  it('stays in its section when told the project it is in', async () => {
    const store = await openWindow();
    fake.touch('t1', { projectId: 'p1', sectionId: 's1' });
    await store.getState().refresh(true);
    await store.getState().editTask('t1', { title: 'New name', place: { projectId: 'p1' } });
    expect(fake.get('t1')).toMatchObject({ title: 'New name', projectId: 'p1', sectionId: 's1' });
  });

  it('uses a project made elsewhere a moment ago instead of making a second one', async () => {
    const store = await openWindow();
    await store.getState().refresh(true);
    fake.projects = [{ id: 'p-there', title: 'Balcony', status: 'active' }];
    expect(await store.getState().moveToPlace('t1', { newProject: 'balcony' })).toBe('p:p-there');
    expect(fake.requests).not.toContain('POST /projects');
  });

  it('puts it back when Mindwtr cannot be reached', async () => {
    const store = await openWindow();
    await store.getState().refresh(true);
    fake.offline = true;
    expect(await store.getState().moveToPlace('t1', { areaId: 'a1' })).toBeNull();
    expect(store.getState().tasks.find((t) => t.id === 't1')?.areaId).toBeUndefined();
    expect(store.getState().errors).toHaveLength(1);
  });

  it('ticking a checklist item keeps fields this app does not know', async () => {
    fake.touch('t1', { checklist: [{ id: 'c1', title: 'Outline', isCompleted: false, note: 'keep me' }] });
    const store = await openWindow();
    await store.getState().refresh(true);
    await store.getState().toggleChecklistItem('t1', 'c1');
    expect((fake.get('t1')?.checklist as Task['checklist'])?.[0]).toMatchObject({ id: 'c1', isCompleted: true, note: 'keep me' });
  });
});

describe('store: day reset', () => {
  it('a pick from two days ago is cleared, counts as one miss, and is kept for the review', async () => {
    const twoDaysAgo = new Date(Date.now() - 4 * 3600_000 - 2 * 86_400_000);
    const date = `${twoDaysAgo.getFullYear()}-${String(twoDaysAgo.getMonth() + 1).padStart(2, '0')}-${String(twoDaysAgo.getDate()).padStart(2, '0')}`;
    storage.set('intendwtr.day', JSON.stringify({ date, pick: ['t1', 't2'], done: ['t2'], started: true }));
    const store = await openWindow();
    const stop = store.getState().start();
    await vi.waitFor(() => expect(store.getState().day.date).toBe(today()));
    stop();
    expect(pickOf(store)).toEqual([]);
    expect(store.getState().skips).toEqual({ t1: 1 });
    const days = JSON.parse(storage.get('intendwtr.days')!);
    expect(days[date].left).toEqual([{ id: 't1', title: 'Write report' }]);
    expect(days[date].done.map((t: { id: string }) => t.id)).toEqual(['t2']);
  });

  it("today's pick survives the poll", async () => {
    storage.set('intendwtr.day', JSON.stringify({ date: today(), pick: ['t1'], done: [], started: false }));
    const store = await openWindow();
    const stop = store.getState().start();
    await vi.waitFor(() => expect(store.getState().connection).toBe('online'));
    stop();
    expect(pickOf(store)).toEqual(['t1']);
  });
});

describe('store: unchecking a task', () => {
  it('reopens it in Mindwtr and puts it back in the pick where it was', async () => {
    const store = await openWindow();
    await store.getState().refresh(true);
    store.getState().setPick(['t1', 't2']);
    await store.getState().startDay();
    await store.getState().complete('t1');
    await store.getState().refresh(true);
    expect(store.getState().day.done).toEqual(['t1']);
    await store.getState().reopen('t1');
    expect(fake.get('t1')?.status).toBe('next');
    expect(tagged('t1')).toBe(true);
    await store.getState().refresh(true);
    expect(store.getState().day.done).toEqual([]);
    expect(pickOf(store)).toEqual(['t1', 't2']);
  });
});

describe("store: what's in the way", () => {
  const ready = async (skips: Record<string, number>) => {
    storage.set('intendwtr.skips', JSON.stringify(skips));
    const store = await openWindow();
    await store.getState().refresh(true);
    return store;
  };

  it('asks after three misses, with the task already added, and is quiet once answered', async () => {
    const store = await ready({ t1: 3, t2: 2 });
    store.getState().togglePick('t2');
    expect(store.getState().asking).toBeNull();
    store.getState().togglePick('t1');
    expect(store.getState().asking).toBe('t1');
    expect(pickOf(store)).toEqual(['t2', 't1']);
    store.getState().stopAsking();
    store.getState().togglePick('t1');
    store.getState().togglePick('t1');
    expect(store.getState().asking).toBeNull();
  });

  it('waiting takes it off today and keeps its notes', async () => {
    fake.touch('t1', { description: 'Old notes', tags: ['#today', 'x'] });
    const store = await ready({ t1: 3 });
    store.getState().setPick(['t1', 't2']);
    expect(await store.getState().moveToWaiting('t1', 'the landlord')).toBe(true);
    expect(fake.get('t1')).toMatchObject({ status: 'waiting', description: 'Old notes\n\nWaiting on: the landlord', tags: ['x'] });
    expect(pickOf(store)).toEqual(['t2']);
    const { undoLast } = await import('./undo');
    await undoLast();
    expect(fake.get('t1')).toMatchObject({ status: 'next', description: 'Old notes' });
    expect(pickOf(store)).toEqual(['t1', 't2']);
  });

  it('breaking down makes real tasks in the same project and leaves the original alone', async () => {
    fake.touch('t1', { projectId: 'p1', tags: ['#today', 'x'] });
    const store = await ready({});
    const made = await store.getState().breakDown('t1', ['One', 'Two', 'refuse me', 'Never']);
    expect(made.map((t) => t.title)).toEqual(['One', 'Two']);
    expect(fake.get(made[0].id)).toMatchObject({ projectId: 'p1', status: 'next', tags: ['x'] });
    expect(fake.get('t1')?.status).toBe('next');
    expect(store.getState().errors).toHaveLength(1);
  });

  it('a task done on an earlier day is completed without joining today', async () => {
    const store = await ready({});
    storage.set('intendwtr.days', JSON.stringify({ '2026-01-01': { date: '2026-01-01', done: [], steps: [], left: [{ id: 't1', title: 'Write report' }] } }));
    await store.getState().complete('t1', '2026-01-01');
    expect(fake.get('t1')?.status).toBe('done');
    expect(store.getState().day.done).toEqual([]);
    expect(JSON.parse(storage.get('intendwtr.days')!)['2026-01-01']).toMatchObject({ left: [], done: [{ id: 't1' }] });
  });
});

describe('closing the day', () => {
  const DATE = '2026-12-21';
  const setup = async (dayDate: string) => {
    fake.reset([{ title: 'A' }, { title: 'B' }, { title: 'C' }]);
    const store = await openWindow();
    const review = await import('./review');
    const { closeDay, daySoFar } = await import('./dayReview');
    await store.getState().refresh(true);
    store.setState({ day: { date: dayDate, pick: dayDate === DATE ? ['t1', 't2', 't3'] : [], done: [], started: false }, skips: { t1: 5 } });
    const now = () => daySoFar({ date: DATE, day: store.getState().day, record: review.useReviews.getState().days[DATE], tasks: store.getState().tasks, online: true });
    const close = () => closeDay(DATE, now(), review.useReviews.getState().reviews[DATE]);
    return { store, reviews: review.useReviews, now, close };
  };

  it('in the evening: carries out the choices once, also when closed again', async () => {
    const { store, reviews, close } = await setup(DATE);
    reviews.getState().update(DATE, { choices: { t1: 'next', t2: 'someday', t3: 'waiting' }, waitingOn: { t3: 'Sam' } });
    await close();
    expect(fake.get('t2')!.status).toBe('someday');
    expect(fake.get('t3')).toMatchObject({ status: 'waiting', description: 'Waiting on: Sam' });
    expect(store.getState().day.pick).toEqual(['t1']); // still today's: tomorrow it is offered, and today counts as a miss
    fake.requests.length = 0;
    await close();
    expect(fake.requests.filter((r) => r.startsWith('PATCH'))).toEqual([]);
    expect(reviews.getState().reviews[DATE].closed!.left.map((t) => [t.id, t.choice])).toEqual([['t1', 'next'], ['t2', 'someday'], ['t3', 'waiting']]);
  });

  it('a choice taken back with undo can be given another place', async () => {
    const { store, reviews, close } = await setup(DATE);
    reviews.getState().update(DATE, { choices: { t2: 'someday' } });
    await close();
    const { undoLast } = await import('./undo');
    await undoLast();
    expect(pickOf(store)).toContain('t2');
    reviews.getState().update(DATE, { choices: { t2: 'next' }, editing: true });
    await close();
    expect(fake.get('t2')!.status).toBe('next');
    expect(reviews.getState().reviews[DATE]).toMatchObject({ editing: false, closed: { next: ['t2'] } });
  });

  it('a finished ick is marked for the review, also one saved by an older version', async () => {
    storage.set('intendwtr.ick', JSON.stringify({ t1: { screen: 'doing', cleaned: 0.7, feel: 'gross', better: 'It is gone', step: 'Gloves', minutes: 5, reward: '' } }));
    const { store, now } = await setup(DATE);
    const { useIcks } = await import('./ick');
    expect(useIcks.getState().icks.t1).toMatchObject({ feels: ['gross'], then: [], help: [] });
    await store.getState().complete('t1');
    await store.getState().complete('t2');
    expect(now().done).toMatchObject([{ id: 't1', ick: 'It is gone', at: expect.any(String) }, { id: 't2', at: expect.any(String) }]);
    expect(now().done[1].ick).toBeUndefined();
    // Taking it back brings the answers back too, though they were cleared.
    useIcks.getState().clear('t1');
    const { undoLast } = await import('./undo');
    await undoLast();
    await undoLast();
    expect(useIcks.getState().icks.t1).toMatchObject({ step: 'Gloves' });
    fake.offline = true;
    expect(await store.getState().complete('t1')).toBe(false);
  });

  it('the next morning: kept tasks go on today without a question, done ones count for yesterday', async () => {
    const { store, reviews, close, now } = await setup('2026-12-22');
    reviews.getState().keepDay({ date: DATE, done: [], left: [{ id: 't1', title: 'A' }, { id: 't2', title: 'B' }, { id: 'gone', title: 'Deleted' }], steps: [] });
    expect(now().left.map((t) => t.id)).toEqual(['t1', 't2']);
    reviews.getState().update(DATE, { choices: { t1: 'next', t2: 'done' } });
    await close();
    expect(store.getState().day).toMatchObject({ pick: ['t1'], done: [] });
    expect(store.getState().asking).toBeNull();
    expect(fake.get('t2')!.status).toBe('done');
    expect(reviews.getState().reviews[DATE].closed!.done.map((t) => t.title)).toEqual(['B']);
  });

  it('a choice Mindwtr did not take goes back to the list', async () => {
    const { reviews, close } = await setup(DATE);
    reviews.getState().update(DATE, { choices: { t2: 'someday' } });
    fake.offline = true;
    await close();
    expect(reviews.getState().reviews[DATE].closed!.left.find((t) => t.id === 't2')!.choice).toBe('list');
  });
});

describe('store: work blocks', () => {
  const hour = 3600_000;
  const event = (id: string, inHours: number) => ({ id, calendarId: 'c', title: id, start: new Date(Date.now() + inHours * hour), end: new Date(Date.now() + (inHours + 1) * hour), allDay: false, takesTasks: true, editable: true });
  /** Three tasks in today, two blocks: 'one', then 'two'. */
  async function planned() {
    const store = await openWindow();
    const { useCalendar } = await import('../calendar/events');
    const { undoLast } = await import('./undo');
    const { followCalendar } = await import('../calendar/order');
    useCalendar.setState({ events: [event('one', 1), event('two', 3)] });
    await store.getState().refresh(true);
    store.getState().setPick(['t1', 't2', 't3']);
    return { store, s: store.getState(), undoLast, followCalendar, useCalendar };
  }

  it('sorts the list by the calendar, and undo puts it back', async () => {
    const { store, s, undoLast } = await planned();
    s.assignBlock('t1', 'one');
    s.assignBlock('t3', 'one');
    expect(pickOf(store)).toEqual(['t1', 't2', 't3']);
    s.assignBlock('t2', 'two');
    expect(pickOf(store)).toEqual(['t1', 't3', 't2']);
    await undoLast();
    expect(pickOf(store)).toEqual(['t1', 't2', 't3']);
    expect(store.getState().day.blocks).toEqual({ t1: 'one', t3: 'one' });
  });

  it('undo of planning a task leaves later changes of the order alone', async () => {
    const { store, s, undoLast } = await planned();
    s.assignBlock('t3', 'one');
    const { withoutRecording } = await import('./undo');
    await withoutRecording(() => s.reorder(['t2', 't1', 't3'])); // as from the other window
    await undoLast();
    expect(pickOf(store)).toEqual(['t2', 't1', 't3']);
    expect(store.getState().day.blocks).toEqual({});
  });

  it('puts a task that is taken out and added again back in its place', async () => {
    const { store, s } = await planned();
    s.assignBlock('t1', 'one');
    s.assignBlock('t2', 'two');
    s.togglePick('t1');
    s.togglePick('t1');
    expect(pickOf(store)).toEqual(['t1', 't3', 't2']);
    await s.reorder(['t2', 't3', 't1']); // "Do now"
    s.planInBlock('t2', 'two'); // the same block again
    expect(pickOf(store)).toEqual(['t1', 't3', 't2']);
  });

  it('undo restores the order when a task with a block is added again', async () => {
    const { store, s, undoLast } = await planned();
    s.assignBlock('t1', 'one');
    s.assignBlock('t2', 'two');
    s.togglePick('t1');
    expect(pickOf(store)).toEqual(['t2', 't3']);
    s.togglePick('t1');
    expect(pickOf(store)).toEqual(['t1', 't3', 't2']);
    await undoLast();
    expect(pickOf(store)).toEqual(['t2', 't3']);
    s.togglePick('t1', ['t2', 't1', 't3']);
    expect(pickOf(store)).toEqual(['t1', 't2', 't3']);
    await undoLast();
    expect(pickOf(store)).toEqual(['t2', 't3']);
  });

  it('undo of a block change never sorts, and still works when a task joined since', async () => {
    const { store, s, undoLast } = await planned();
    s.assignBlock('t1', 'one');
    s.assignBlock('t2', 'two');
    await s.reorder(['t2', 't1', 't3']); // "Do now"
    s.assignBlock('t2', null);
    await undoLast();
    expect(pickOf(store)).toEqual(['t2', 't1', 't3']);
    expect(store.getState().day.blocks).toEqual({ t1: 'one', t2: 'two' });

    s.setPick(['t2', 't1']);
    s.assignBlock('t1', null);
    s.assignBlock('t1', 'one');
    expect(pickOf(store)).toEqual(['t1', 't2']);
    const { withoutRecording } = await import('./undo');
    withoutRecording(() => s.togglePick('t3')); // as from the other window
    await undoLast();
    expect(pickOf(store)).toEqual(['t2', 't1', 't3']);
  });

  it('follows a block that moved, also while closed, but not other events', async () => {
    const { store, s, followCalendar } = await planned();
    s.assignBlock('t1', 'one');
    s.assignBlock('t2', 'two');
    followCalendar([event('one', 1), event('two', 3), event('lunch', 2)]);
    await s.reorder(['t2', 't1', 't3']); // "Do now"
    followCalendar([event('one', 1), event('two', 3), event('lunch', 4)].map((e) => (e.id === 'lunch' ? e : { ...e, start: new Date(JSON.parse(storage.get('intendwtr.blockStarts')!)[e.id]) })));
    expect(pickOf(store)).toEqual(['t2', 't1', 't3']);
    followCalendar([]);
    followCalendar([event('one', 5), event('two', 6)]);
    expect(pickOf(store)).toEqual(['t1', 't2', 't3']);
  });
});
