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
  seq: 0,
  reset(tasks: Partial<FakeTask>[]) {
    this.offline = false;
    this.requests = [];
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
  if (req.method === 'GET' && path === '/projects') return ok({ projects: [] });
  if (req.method === 'GET' && path === '/areas') return ok({ areas: [] });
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

  it('ticking a checklist item keeps fields this app does not know', async () => {
    fake.touch('t1', { checklist: [{ id: 'c1', title: 'Outline', isCompleted: false, note: 'keep me' }] });
    const store = await openWindow();
    await store.getState().refresh(true);
    await store.getState().toggleChecklistItem('t1', 'c1');
    expect((fake.get('t1')?.checklist as Task['checklist'])?.[0]).toMatchObject({ id: 'c1', isCompleted: true, note: 'keep me' });
  });
});

describe('store: day reset', () => {
  it('a pick from two days ago is cleared, and each missed day counts as a skip', async () => {
    const twoDaysAgo = new Date(Date.now() - 4 * 3600_000 - 2 * 86_400_000);
    const date = `${twoDaysAgo.getFullYear()}-${String(twoDaysAgo.getMonth() + 1).padStart(2, '0')}-${String(twoDaysAgo.getDate()).padStart(2, '0')}`;
    storage.set('intendwtr.day', JSON.stringify({ date, pick: ['t1', 't2'], done: ['t2'], started: true }));
    const store = await openWindow();
    const stop = store.getState().start();
    await vi.waitFor(() => expect(store.getState().day.date).toBe(today()));
    stop();
    expect(pickOf(store)).toEqual([]);
    expect(store.getState().skips).toEqual({ t1: 2 });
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
