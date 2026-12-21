// Typed client for Mindwtr's Local API v2 (Mindwtr's apps/desktop/src-tauri/src/local_api.rs).
//
// Concurrency rules followed here:
// - Every task in a list or single response carries a version ("sha256-…").
//   Edits send it back as If-Match; a stale version answers 412
//   `task_version_conflict`, and nothing is written.
// - Creates send an Idempotency-Key, so a retried create never makes a duplicate.
// - The task list has an ETag; polling with If-None-Match answers 304 when nothing changed.
import type { Area, Project, Task } from '../types';
import { request, UnreachableError, type RawResponse } from './transport';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
  get isConflict(): boolean {
    return this.status === 412 || this.code === 'task_version_conflict';
  }
}

export { UnreachableError };

export interface VersionedTask {
  task: Task;
  version: string;
}

export interface TaskList {
  tasks: Task[];
  versions: Record<string, string>;
  etag: string | null;
}

function check(res: RawResponse): unknown {
  if (res.status >= 200 && res.status < 300) return res.body;
  const body = (res.body ?? {}) as { error?: string; code?: string };
  if (res.status === 401) throw new ApiError('Mindwtr rejected the API token.', 401);
  if (res.status === 403 && /read-only/i.test(body.error ?? '')) {
    throw new ApiError("Mindwtr's Local API is read-only. Allow writes in Mindwtr → Settings → Advanced.", 403);
  }
  throw new ApiError(`Mindwtr: ${body.error ?? `HTTP ${res.status}`}`, res.status, body.code);
}

function versioned(body: unknown): VersionedTask {
  const b = body as { task?: Task; version?: string };
  if (!b?.task?.id || typeof b.version !== 'string') throw new ApiError('Mindwtr returned no task.', 500);
  return { task: b.task, version: b.version };
}

const ifMatch = (version: string | undefined): Record<string, string> =>
  version ? { 'If-Match': `"${version}"` } : {};

export function newIdempotencyKey(): string {
  return `intendwtr-${crypto.randomUUID()}`;
}

export const mindwtr = {
  async health(): Promise<{ ok: boolean; apiVersion?: number }> {
    return check(await request({ method: 'GET', path: '/health' })) as { ok: boolean; apiVersion?: number };
  },

  /** Open tasks (done/archived excluded). Returns null when unchanged since `etag`. */
  async listTasks(etag?: string | null): Promise<TaskList | null> {
    const res = await request({
      method: 'GET',
      path: '/tasks',
      headers: etag ? { 'If-None-Match': `"${etag}"` } : {},
    });
    if (res.status === 304) return null;
    const body = check(res) as { tasks?: Task[]; versions?: Record<string, string> };
    return { tasks: (body.tasks ?? []).filter((t) => !t.deletedAt), versions: body.versions ?? {}, etag: res.etag };
  },

  async listProjects(): Promise<Project[]> {
    const body = check(await request({ method: 'GET', path: '/projects' })) as { projects?: Project[] };
    return (body.projects ?? []).filter((p) => !p.deletedAt);
  },

  async listAreas(): Promise<Area[]> {
    const body = check(await request({ method: 'GET', path: '/areas' })) as { areas?: Area[] };
    const areas = (body.areas ?? []).filter((a) => !a.deletedAt);
    areas.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name));
    return areas;
  },

  async getTask(id: string): Promise<VersionedTask> {
    return versioned(check(await request({ method: 'GET', path: `/tasks/${encodeURIComponent(id)}` })));
  },

  /** PATCH with If-Match. Throws ApiError with isConflict on a stale version. */
  async patchTask(id: string, patch: Record<string, unknown>, version?: string): Promise<VersionedTask> {
    return versioned(
      check(
        await request({
          method: 'PATCH',
          path: `/tasks/${encodeURIComponent(id)}`,
          body: patch,
          headers: ifMatch(version),
        }),
      ),
    );
  },

  async completeTask(id: string, version?: string): Promise<VersionedTask> {
    return versioned(
      check(
        await request({
          method: 'POST',
          path: `/tasks/${encodeURIComponent(id)}/complete`,
          headers: ifMatch(version),
        }),
      ),
    );
  },

  /** Undo a check-off: the task is open again (status `next`). */
  async reopenTask(id: string, version?: string): Promise<VersionedTask> {
    return versioned(
      check(
        await request({
          method: 'POST',
          path: `/tasks/${encodeURIComponent(id)}/reopen`,
          headers: ifMatch(version),
        }),
      ),
    );
  },

  async createTask(title: string, props: Record<string, unknown>, idempotencyKey: string): Promise<VersionedTask> {
    return versioned(
      check(
        await request({
          method: 'POST',
          path: '/tasks',
          body: { title, props },
          headers: { 'Idempotency-Key': idempotencyKey },
        }),
      ),
    );
  },

  async createProject(title: string, areaId?: string): Promise<Project> {
    const body = check(
      await request({ method: 'POST', path: '/projects', body: { title, props: areaId ? { areaId } : {} } }),
    ) as { project?: Project };
    if (!body.project?.id) throw new ApiError('Mindwtr returned no project id.', 500);
    return body.project;
  },
  /** Soft delete (Mindwtr can restore it). Used only to undo a repeat's next copy this app just created. */
  async deleteTask(id: string): Promise<void> {
    check(await request({ method: 'DELETE', path: `/tasks/${encodeURIComponent(id)}` }));
  },

  /** Soft delete (Mindwtr can restore it). Used only to undo a project this app just created. */
  async deleteProject(id: string): Promise<void> {
    check(await request({ method: 'DELETE', path: `/projects/${encodeURIComponent(id)}` }));
  },
};

export type MindwtrClient = typeof mindwtr;

/**
 * Read-modify-write one task: compute the patch from the freshest copy, send it
 * with If-Match, and on a version conflict re-read and try again. `makePatch`
 * returns null when nothing needs changing.
 */
export async function updateTask(
  client: Pick<MindwtrClient, 'getTask' | 'patchTask'>,
  id: string,
  makePatch: (task: Task) => Record<string, unknown> | null,
  known?: VersionedTask,
  attempts = 3,
): Promise<VersionedTask> {
  let current = known ?? (await client.getTask(id));
  for (let i = 0; ; i += 1) {
    const patch = makePatch(current.task);
    if (!patch) return current;
    try {
      return await client.patchTask(id, patch, current.version);
    } catch (error) {
      if (!(error instanceof ApiError) || !error.isConflict || i + 1 >= attempts) throw error;
      current = await client.getTask(id);
    }
  }
}
