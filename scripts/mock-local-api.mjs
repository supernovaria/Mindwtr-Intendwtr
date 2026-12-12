#!/usr/bin/env node
// Mock of Mindwtr's Local API (apps/desktop/src-tauri/src/local_api.rs) for
// developing Intendwtr without touching real data. In-memory, bearer auth.
//
//   node scripts/mock-local-api.mjs [--port 3457] [--token dev-token] [--focus-limit 5]
//
// Mirrors the parts of the real server Intendwtr uses (API v2):
//   GET  /health                      -> {ok, apiVersion, capabilities}
//   GET  /areas, /projects            -> {areas} / {projects}
//   GET  /tasks[?all=1]               -> {tasks, versions:{id:"sha256-…"}}, ETag "task-list-sha256-…";
//                                        If-None-Match with that tag -> 304
//   GET  /tasks/:id                   -> {version, task}, ETag
//   POST /tasks {title, props}        -> 201 {version, task}; Idempotency-Key replays the first result
//   PATCH /tasks/:id {…}              -> {version, task}; If-Match "<version>" -> 412 task_version_conflict when stale
//   POST /tasks/:id/complete          -> {version, task}; optional If-Match
//   POST /projects {title, props}     -> 201 {project}
// Focus: setting isFocusedToday=true is silently dropped when the focus limit
// is already reached (as Mindwtr does), and promotes inbox -> next.
// Extra, mock only: GET /__mock/settings -> {focusTaskLimit}.
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const PORT = Number(arg('port', process.env.MOCK_API_PORT ?? '3457'));
const TOKEN = arg('token', process.env.MOCK_API_TOKEN ?? 'dev-token');
const FOCUS_LIMIT = Number(arg('focus-limit', '5'));

const now = () => new Date().toISOString();
const iso = (offsetDays) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const t0 = now();
const areas = [
  { id: 'area-work', name: 'Work', color: '#2563eb', order: 0, createdAt: t0, updatedAt: t0 },
  { id: 'area-home', name: 'Home', color: '#16a34a', order: 1, createdAt: t0, updatedAt: t0 },
  { id: 'area-self', name: 'Self', color: '#9333ea', order: 2, createdAt: t0, updatedAt: t0 },
];
const projects = [
  { id: 'proj-conf', title: 'Conference prep', status: 'active', color: '#2563eb', order: 0, tagIds: [], areaId: 'area-work', createdAt: t0, updatedAt: t0 },
  { id: 'proj-website', title: 'Website relaunch', status: 'active', color: '#0891b2', order: 1, tagIds: [], areaId: 'area-work', createdAt: t0, updatedAt: t0 },
  { id: 'proj-garden', title: 'Garden', status: 'active', color: '#16a34a', order: 2, tagIds: [], areaId: 'area-home', createdAt: t0, updatedAt: t0 },
  { id: 'proj-move', title: 'Flat admin', status: 'active', color: '#ca8a04', order: 3, tagIds: [], areaId: 'area-home', createdAt: t0, updatedAt: t0 },
];
let n = 0;
const task = (title, extra = {}) => ({
  id: `task-${++n}`, title, status: 'next', tags: [], contexts: [], taskMode: 'task', rev: 1,
  createdAt: t0, updatedAt: t0, ...extra,
});
const tasks = [
  task('Send venue contract back', { projectId: 'proj-conf', dueDate: iso(0), tags: ['#today'] }),
  task('Book speaker hotel rooms', { projectId: 'proj-conf', dueDate: iso(0), timeEstimate: '30min', description: 'Block 12 rooms near the venue for 3 nights.\nAsk for the conference rate; the contact is in the shared sheet.', checklist: [{ id: 'c1', title: 'Get speaker list with arrival dates', isCompleted: true }, { id: 'c2', title: 'Request quotes from two hotels', isCompleted: false }, { id: 'c3', title: 'Confirm and send booking codes', isCompleted: false }] }),
  task('Pay electricity bill', { areaId: 'area-home', dueDate: iso(-1) }),
  task('Draft schedule v2', { projectId: 'proj-conf', dueDate: iso(2), contexts: ['@computer'] }),
  task('Review homepage copy', { projectId: 'proj-website', dueDate: iso(4) }),
  task('Renew passport', { areaId: 'area-self', dueDate: iso(6) }),
  task('Email catering about vegan options', { projectId: 'proj-conf', isFocusedToday: true, focusOrder: 0 }),
  task('Pick hero image', { projectId: 'proj-website' }),
  task('Fix broken footer links', { projectId: 'proj-website', contexts: ['@computer'] }),
  task('Order tomato seeds', { projectId: 'proj-garden' }),
  task('Fix the fence gate', { projectId: 'proj-garden', startTime: iso(5) }),
  task('Sort out tax receipts', { areaId: 'area-home', startTime: iso(-3) }),
  task('Plan workshop outline', { projectId: 'proj-conf', startTime: iso(0), dueDate: iso(9) }),
  task('Check if the landlord replied', { projectId: 'proj-move', status: 'waiting', reviewAt: iso(-1) }),
  task('Learn watercolour', { areaId: 'area-self', status: 'someday', reviewAt: iso(0) }),
  task('Call landlord about heating', { projectId: 'proj-move', contexts: ['@phone'] }),
  task('Cancel old gym membership', { areaId: 'area-self', tags: ['#today'] }),
  task('Read chapter 3', { areaId: 'area-self', status: 'someday' }),
  task('Idea: newsletter', { status: 'inbox' }),
  task('Old done task', { status: 'done', completedAt: t0 }),
];
const receipts = new Map();

const canonical = (v) => (Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : v && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`
  : JSON.stringify(v));
const digest = (v) => createHash('sha256').update(canonical(v)).digest('hex');
const version = (t) => `sha256-${digest(t)}`;
const taskResponse = (t) => ({ version: version(t), task: t });

const ALLOWED_PROPS = new Set([
  'status', 'priority', 'tags', 'contexts', 'dueDate', 'startTime', 'reviewAt', 'projectId', 'areaId',
  'sectionId', 'description', 'assignedTo', 'energyLevel', 'timeEstimate', 'isFocusedToday', 'focusOrder',
  'checklist', 'recurrence', 'location', 'taskMode', 'reminderPolicy', 'order', 'orderNum', 'title',
]);
const STATUSES = new Set(['inbox', 'next', 'waiting', 'someday', 'reference', 'done', 'archived']);
const focusedCount = () => tasks.filter((t) => t.isFocusedToday && !t.deletedAt && t.status !== 'done' && t.status !== 'archived').length;

function applyPatch(t, patch) {
  for (const key of Object.keys(patch)) {
    if (!ALLOWED_PROPS.has(key)) throw new Error(`Unsupported task field: ${key}`);
  }
  if (patch.status && !STATUSES.has(patch.status)) throw new Error(`Invalid status: ${patch.status}`);
  const next = { ...t };
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete next[k];
    else next[k] = v;
  }
  if (patch.isFocusedToday === true && !t.isFocusedToday) {
    if (focusedCount() >= FOCUS_LIMIT) next.isFocusedToday = false;
    else if (next.status === 'inbox') next.status = 'next';
  }
  if (patch.status === 'done' && t.status !== 'done') {
    next.completedAt = now();
    next.isFocusedToday = false;
  }
  next.rev = (t.rev ?? 0) + 1;
  next.updatedAt = now();
  return next;
}

function createTask(body) {
  const unsupported = Object.keys(body).filter((k) => !['input', 'title', 'props'].includes(k));
  if (unsupported.length) throw new Error(`Unsupported task creation fields: ${unsupported.join(', ')}`);
  const title = String(body.title ?? '').trim() || String(body.input ?? '').trim();
  if (!title) throw new Error('Task title is required');
  const props = body.props ?? {};
  if ('title' in props) throw new Error('Unsupported task props: title');
  if (props.projectId && !projects.some((p) => p.id === props.projectId)) throw new Error('Project not found');
  const stamp = now();
  let t = { tags: [], contexts: [], taskMode: 'task', id: randomUUID(), title, rev: 0, createdAt: stamp, updatedAt: stamp, status: props.startTime ? 'next' : 'inbox' };
  t = applyPatch(t, props);
  tasks.push(t);
  return t;
}

function send(res, status, body, headers = {}) {
  if (status === 304) {
    res.writeHead(304, { ...headers, Connection: 'close' });
    return res.end();
  }
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text), Connection: 'close', ...headers });
  res.end(text);
}
const etagOf = (v) => ({ ETag: `"${v}"` });
const ifMatchOk = (req, t) => {
  const header = req.headers['if-match'];
  if (!header) return true;
  if (header.trim() === '*') return true;
  return [...header.matchAll(/"([^"]+)"/g)].map((m) => m[1]).includes(version(t));
};

const server = createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const method = req.method ?? 'GET';
    const raw = Buffer.concat(chunks).toString('utf8');
    const log = (status, extra = '') => {
      if (!(method === 'GET' && status === 304)) console.log(`${new Date().toLocaleTimeString()} ${method} ${url.pathname}${url.search} -> ${status}${extra}`);
    };
    const auth = (req.headers.authorization ?? '').trim().split(/\s+/);
    if (!(auth.length === 2 && auth[0].toLowerCase() === 'bearer' && auth[1] === TOKEN)) {
      log(401);
      return send(res, 401, { error: 'Unauthorized' });
    }
    const parts = url.pathname.replace(/^\/v1\//, '/').split('/').filter(Boolean);
    const body = () => (raw ? JSON.parse(raw) : {});
    try {
      if (method === 'GET' && url.pathname === '/health') {
        return send(res, 200, { ok: true, apiVersion: 2, capabilities: { taskListVersions: true, conditionalTaskPatch: true, idempotentTaskCreate: true, conditionalTaskActions: true, conditionalTaskListGet: true } });
      }
      if (method === 'GET' && url.pathname === '/__mock/settings') return send(res, 200, { focusTaskLimit: FOCUS_LIMIT });
      if (method === 'GET' && parts[0] === 'areas' && parts.length === 1) return send(res, 200, { areas: areas.filter((a) => !a.deletedAt) });
      if (method === 'GET' && parts[0] === 'projects' && parts.length === 1) return send(res, 200, { projects });
      if (method === 'GET' && parts[0] === 'tasks' && parts.length === 1) {
        const all = url.searchParams.get('all') === '1';
        const list = tasks.filter((t) => !t.deletedAt && (all || (t.status !== 'done' && t.status !== 'archived')));
        const out = { tasks: list, versions: Object.fromEntries(list.map((t) => [t.id, version(t)])) };
        const tag = `task-list-sha256-${digest({ all, out })}`;
        const inm = req.headers['if-none-match'];
        if (inm && inm.includes(tag)) return log(304), send(res, 304, null, etagOf(tag));
        log(200);
        return send(res, 200, out, etagOf(tag));
      }
      if (parts[0] === 'tasks' && parts.length >= 2) {
        const idx = tasks.findIndex((t) => t.id === parts[1]);
        const current = tasks[idx];
        if (method === 'GET' && parts.length === 2) {
          if (!current) return log(404), send(res, 404, { error: 'Task not found' });
          return log(200), send(res, 200, taskResponse(current), etagOf(version(current)));
        }
        if (method === 'PATCH' && parts.length === 2) {
          if (!current) return log(404), send(res, 404, { error: 'Task not found' });
          if (!ifMatchOk(req, current)) return log(412), send(res, 412, { error: 'Task version does not match', code: 'task_version_conflict' });
          const patch = body();
          tasks[idx] = applyPatch(current, patch);
          log(200, `  ${JSON.stringify(patch)}`);
          return send(res, 200, taskResponse(tasks[idx]), etagOf(version(tasks[idx])));
        }
        if (method === 'POST' && parts.length === 3 && parts[2] === 'reopen') {
          if (!current) return log(404), send(res, 404, { error: 'Task not found' });
          if (!ifMatchOk(req, current)) return log(412), send(res, 412, { error: 'Task version does not match', code: 'task_version_conflict' });
          if (current.status === 'done') {
            tasks[idx] = applyPatch(current, { status: 'next' });
            delete tasks[idx].completedAt;
          }
          log(200);
          return send(res, 200, taskResponse(tasks[idx]), etagOf(version(tasks[idx])));
        }
        if (method === 'POST' && parts.length === 3 && parts[2] === 'complete') {
          if (!current) return log(404), send(res, 404, { error: 'Task not found' });
          if (!ifMatchOk(req, current)) return log(412), send(res, 412, { error: 'Task version does not match', code: 'task_version_conflict' });
          tasks[idx] = applyPatch(current, { status: 'done' });
          log(200);
          return send(res, 200, taskResponse(tasks[idx]), etagOf(version(tasks[idx])));
        }
      }
      if (method === 'POST' && url.pathname === '/tasks') {
        const b = body();
        const key = req.headers['idempotency-key'];
        if (key && receipts.has(key)) {
          const prior = receipts.get(key);
          if (prior.fingerprint !== digest(b)) return log(409), send(res, 409, { error: 'Idempotency token was already used with a different request', code: 'idempotency_conflict' });
          const t = tasks.find((x) => x.id === prior.id);
          return log(200, ' (replay)'), send(res, 201, taskResponse(t));
        }
        const t = createTask(b);
        if (key) receipts.set(key, { id: t.id, fingerprint: digest(b) });
        log(201, `  ${raw}`);
        return send(res, 201, taskResponse(t), etagOf(version(t)));
      }
      if (method === 'DELETE' && parts[0] === 'projects' && parts.length === 2) {
        const i = projects.findIndex((p) => p.id === parts[1]);
        if (i < 0) return send(res, 404, { error: 'Project not found' });
        projects.splice(i, 1);
        return send(res, 200, { ok: true });
      }
      if (method === 'POST' && url.pathname === '/projects') {
        const b = body();
        const title = typeof b.title === 'string' ? b.title.trim() : '';
        if (!title) return log(400), send(res, 400, { error: 'Project title is required' });
        const stamp = now();
        const project = { id: randomUUID(), title, status: 'active', color: '#6B7280', order: projects.length, tagIds: [], ...(b.props?.areaId ? { areaId: b.props.areaId } : {}), createdAt: stamp, updatedAt: stamp };
        projects.push(project);
        log(201);
        return send(res, 201, { project });
      }
      log(404);
      return send(res, 404, { error: 'Not found' });
    } catch (error) {
      const message = String(error.message ?? error);
      const status = /not found/i.test(message) ? 404 : 400;
      log(status, `  ${message}`);
      return send(res, status, { error: message });
    }
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock Mindwtr Local API on http://127.0.0.1:${PORT} (token: ${TOKEN}, focus limit ${FOCUS_LIMIT})`);
});
