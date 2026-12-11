// How requests reach Mindwtr's Local API.
// - In the desktop app: through the Electron main process (window.intendwtr),
//   which finds the port and bearer token in Mindwtr's config. The token never
//   reaches the page, and the Local API sends no CORS headers anyway.
// - In a browser tab (`npm run dev:web`): through Vite's /mindwtr proxy, which
//   adds the token (mock API by default).
import type { ConnectionInfo, IntendwtrBridge, RawRequest, RawResponse, Snapshot } from '../../electron/bridge';

export type { ConnectionInfo, RawRequest, RawResponse };

export const bridge: IntendwtrBridge | undefined = (globalThis as { intendwtr?: IntendwtrBridge }).intendwtr;
export const isDesktop = Boolean(bridge);

/** Thrown when the API can't be reached at all (Mindwtr closed, API off, no token). */
export class UnreachableError extends Error {}

export async function request(req: RawRequest): Promise<RawResponse> {
  if (bridge) {
    try {
      return await bridge.request(req);
    } catch (error) {
      throw new UnreachableError(String(error).replace(/^Error: Error invoking remote method '[^']+': (Error: )?/, ''));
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
  if (!bridge) return { port: 3457, tokenFound: true, enabledInConfig: true, configDir: null };
  try {
    return await bridge.connection();
  } catch {
    return null;
  }
}

/** Read-only copy of open tasks, projects and areas from Mindwtr's data.json mirror (desktop only). */
export async function snapshot(): Promise<Snapshot | null> {
  if (!bridge) return null;
  try {
    return await bridge.snapshot();
  } catch {
    return null;
  }
}

/** Mindwtr's `settings.gtd.focusTaskLimit` (1–10, default 3), read-only. */
export async function focusTaskLimit(): Promise<number | null> {
  try {
    if (bridge) return await bridge.focusLimit();
    const res = await fetch('/mindwtr/__mock/settings');
    if (!res.ok) return null;
    const json = (await res.json()) as { focusTaskLimit?: number };
    return typeof json.focusTaskLimit === 'number' ? json.focusTaskLimit : null;
  } catch {
    return null;
  }
}
