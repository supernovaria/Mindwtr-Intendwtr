// How requests reach Mindwtr's Local API.
// - In the Tauri app: through the Rust command `mindwtr_request`, which finds
//   the port and bearer token in Mindwtr's config. The token never reaches the page,
//   and the Local API sends no CORS headers, so browser fetch would fail anyway.
// - In a browser tab (`npm run dev:web`): through Vite's /mindwtr proxy, which
//   adds the token (mock API by default).

export interface RawResponse {
  status: number;
  etag: string | null;
  body: unknown;
}

export interface RawRequest {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  headers?: Record<string, string>;
}

export interface ConnectionInfo {
  port: number;
  tokenFound: boolean;
  enabledInConfig: boolean | null;
  configDir: string | null;
}

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Thrown when the API can't be reached at all (Mindwtr closed, API off, no token). */
export class UnreachableError extends Error {}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

export async function request(req: RawRequest): Promise<RawResponse> {
  if (isTauri) {
    try {
      return await tauriInvoke<RawResponse>('mindwtr_request', {
        method: req.method,
        path: req.path,
        body: req.body ?? null,
        headers: req.headers ?? {},
      });
    } catch (error) {
      throw new UnreachableError(String(error));
    }
  }
  let response: Response;
  try {
    response = await fetch(`/mindwtr${req.path}`, {
      method: req.method,
      headers: {
        ...(req.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(req.headers ?? {}),
      },
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
    });
  } catch (error) {
    throw new UnreachableError(String(error));
  }
  if (response.status === 502 || response.status === 504) throw new UnreachableError(`proxy ${response.status}`);
  let body: unknown = null;
  if (response.status !== 304) {
    try {
      body = await response.json();
    } catch {
      body = null;
    }
  }
  const etag = response.headers.get('etag');
  return { status: response.status, etag: etag ? etag.replace(/^W\//, '').replace(/^"|"$/g, '') : null, body };
}

export async function connectionInfo(): Promise<ConnectionInfo | null> {
  if (!isTauri) return { port: 3457, tokenFound: true, enabledInConfig: true, configDir: null };
  try {
    return await tauriInvoke<ConnectionInfo>('mindwtr_connection');
  } catch {
    return null;
  }
}

/** Read-only copy of open tasks, projects and areas from Mindwtr's own store (Tauri only). */
export async function snapshot(): Promise<{ tasks: unknown[]; projects: unknown[]; areas: unknown[] } | null> {
  if (!isTauri) return null;
  try {
    return await tauriInvoke('mindwtr_snapshot');
  } catch {
    return null;
  }
}

/** Mindwtr's `settings.gtd.focusTaskLimit` (1–10, default 3), read-only. */
export async function focusTaskLimit(): Promise<number | null> {
  try {
    if (isTauri) return await tauriInvoke<number | null>('mindwtr_focus_limit');
    const res = await fetch('/mindwtr/__mock/settings');
    if (!res.ok) return null;
    const json = (await res.json()) as { focusTaskLimit?: number };
    return typeof json.focusTaskLimit === 'number' ? json.focusTaskLimit : null;
  } catch {
    return null;
  }
}
