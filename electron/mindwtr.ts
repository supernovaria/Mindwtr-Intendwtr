// Access to Mindwtr's Local API from the main process (port + bearer token from
// Mindwtr's own config), plus read-only lookups in its data folder.
//
// Mindwtr (apps/desktop/src-tauri/src/local_api.rs, read_local_api_config) keeps, as TOML strings:
//   config.toml   local_api_enabled = "true" | "false", local_api_port = "3456"
//   secrets.toml  local_api_token = "<hex>" (older configs: in config.toml)
// Where that config is, per system and per kind of install: see candidateDirs.
// Files are re-read on every request, so turning the API on or rotating the
// token in Mindwtr works without restarting.
//
// Nothing here writes Mindwtr's files. Writes go through the Local API.
import { hostEnv } from './flatpak';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, posix, win32 } from 'node:path';
import type { ConnectionInfo, RawRequest, RawResponse, Snapshot } from './bridge';

export const DEFAULT_PORT = 3456;
const TIMEOUT_MS = 8000;

interface Resolved {
  port: number;
  token: string | null;
  enabledInConfig: boolean | null;
  configDir: string | null;
  /** Null when INTENDWTR_API_PORT/TOKEN point at another server (the mock). */
  dataDir: string | null;
}

export interface MindwtrDirs {
  config: string;
  data: string;
}

/**
 * The folders Mindwtr may keep its config and data in, likeliest first
 * (Mindwtr: storage.rs `standard_dirs`, storage_layout.rs).
 *
 * - Windows: Store build %LOCALAPPDATA%\Packages\DongdaLi.Mindwtr_*\LocalCache\Roaming\mindwtr,
 *   other builds %APPDATA%\mindwtr.
 * - macOS: ~/Library/Application Support/mindwtr; App Store build the same inside its container.
 * - Linux: $XDG_CONFIG_HOME/mindwtr and $XDG_DATA_HOME/mindwtr; snap and Flatpak have their own.
 *
 * On Windows and macOS config and data share one folder, so Mindwtr keeps them
 * in `config` and `data` inside it. Before Mindwtr 1.3.2 the files lay directly
 * in that folder. On Linux the two are separate folders and nothing moved.
 */
export function candidateDirs(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = hostEnv(), home: string = homedir()): MindwtrDirs[] {
  if (platform === 'win32' || platform === 'darwin') {
    const path = platform === 'win32' ? win32 : posix;
    const roots: string[] = [];
    if (platform === 'darwin') {
      const support = ['Library', 'Application Support', 'mindwtr'];
      roots.push(path.join(home, ...support));
      roots.push(path.join(home, 'Library', 'Containers', 'tech.dongdongbh.mindwtr', 'Data', ...support));
    } else {
      if (env.LOCALAPPDATA) {
        const packages = path.join(env.LOCALAPPDATA, 'Packages');
        try {
          for (const name of readdirSync(packages).sort()) {
            if (/^DongdaLi\.Mindwtr_/i.test(name)) roots.push(path.join(packages, name, 'LocalCache', 'Roaming', 'mindwtr'));
          }
        } catch {
          // no Packages dir
        }
      }
      if (env.APPDATA) roots.push(path.join(env.APPDATA, 'mindwtr'));
    }
    return [
      ...roots.map((root) => ({ config: path.join(root, 'config'), data: path.join(root, 'data') })),
      ...roots.map((root) => ({ config: root, data: root })),
    ];
  }
  // The XDG spec (and Mindwtr) ignores values that aren't absolute paths.
  const xdg = (value: string | undefined, ...fallback: string[]) => (value && posix.isAbsolute(value) ? value : posix.join(home, ...fallback));
  const snap = posix.join(home, 'snap', 'mindwtr', 'current');
  const flatpak = posix.join(home, '.var', 'app', 'tech.dongdongbh.mindwtr');
  return [
    { config: posix.join(xdg(env.XDG_CONFIG_HOME, '.config'), 'mindwtr'), data: posix.join(xdg(env.XDG_DATA_HOME, '.local', 'share'), 'mindwtr') },
    { config: posix.join(flatpak, 'config', 'mindwtr'), data: posix.join(flatpak, 'data', 'mindwtr') },
    { config: posix.join(snap, '.config', 'mindwtr'), data: posix.join(snap, '.local', 'share', 'mindwtr') },
  ];
}

/** Minimal TOML reader for top-level `key = value` pairs (stops at the first table). */
export function parseFlatToml(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[')) break;
    const m = /^([A-Za-z0-9_-]+|"[^"]+")\s*=\s*(.+)$/.exec(line);
    if (!m) continue;
    const value = m[2].trim();
    let parsed: string;
    if (value.startsWith('"')) {
      try {
        parsed = JSON.parse(value.slice(0, value.lastIndexOf('"') + 1)) as string;
      } catch {
        parsed = value.slice(1, value.indexOf('"', 1));
      }
    } else if (value.startsWith("'")) parsed = value.slice(1, value.indexOf("'", 1));
    else parsed = value.replace(/\s+#.*$/, '').trim();
    out[m[1].replace(/^"|"$/g, '')] = parsed;
  }
  return out;
}

const readToml = (path: string) => {
  try {
    return parseFlatToml(readFileSync(path, 'utf8'));
  } catch {
    return {};
  }
};

export function resolve(candidates?: MindwtrDirs[]): Resolved {
  const envPort = Number.parseInt(process.env.INTENDWTR_API_PORT ?? '', 10);
  const envToken = process.env.INTENDWTR_API_TOKEN?.trim();
  if (Number.isInteger(envPort) && envToken) {
    return { port: envPort, token: envToken, enabledInConfig: true, configDir: null, dataDir: null };
  }
  for (const { config: dir, data } of candidates ?? candidateDirs()) {
    if (!existsSync(join(dir, 'config.toml')) && !existsSync(join(dir, 'secrets.toml'))) continue;
    const config = readToml(join(dir, 'config.toml'));
    const secrets = readToml(join(dir, 'secrets.toml'));
    const port = Number.parseInt(config.local_api_port ?? '', 10);
    const token = (secrets.local_api_token ?? config.local_api_token ?? '').trim() || null;
    const enabled = config.local_api_enabled;
    return {
      port: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : DEFAULT_PORT,
      token,
      enabledInConfig: enabled === undefined ? null : enabled.trim().toLowerCase() === 'true',
      configDir: dir,
      dataDir: data,
    };
  }
  return { port: DEFAULT_PORT, token: null, enabledInConfig: null, configDir: null, dataDir: null };
}

export function connectionInfo(): ConnectionInfo {
  const r = resolve();
  return { port: r.port, tokenFound: Boolean(r.token), enabledInConfig: r.enabledInConfig, configDir: r.configDir };
}

const ALLOWED_HEADERS = new Set(['if-match', 'if-none-match', 'idempotency-key']);
const METHODS = new Set(['GET', 'POST', 'PATCH', 'DELETE']);

/** Throws (rejects the IPC call) when Mindwtr can't be reached at all. */
export async function request(req: RawRequest): Promise<RawResponse> {
  if (typeof req.path !== 'string' || !req.path.startsWith('/') || req.path.includes('://') || req.path.includes('\\')) {
    throw new Error('Invalid API path');
  }
  if (!METHODS.has(req.method)) throw new Error('Unsupported method');
  const conn = resolve();
  if (!conn.token) {
    throw new Error(
      conn.enabledInConfig === false || !conn.configDir
        ? "Mindwtr's Local API is off. Turn it on in Mindwtr → Settings → Advanced."
        : "No Local API token found in Mindwtr's config.",
    );
  }
  const headers: Record<string, string> = { Authorization: `Bearer ${conn.token}` };
  for (const [name, value] of Object.entries(req.headers ?? {})) {
    if (ALLOWED_HEADERS.has(name.toLowerCase())) headers[name] = String(value);
  }
  const hasBody = req.body !== undefined && req.body !== null;
  if (hasBody) headers['Content-Type'] = 'application/json';
  let response: Response;
  try {
    response = await fetch(`http://127.0.0.1:${conn.port}${req.path}`, {
      method: req.method,
      headers,
      body: hasBody ? JSON.stringify(req.body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(`Can't reach Mindwtr on 127.0.0.1:${conn.port} (${String((error as Error).cause ?? error)})`);
  }
  const etag = response.headers.get('etag');
  let body: unknown = null;
  if (response.status !== 304) {
    try {
      body = await response.json();
    } catch {
      body = null;
    }
  }
  return { status: response.status, etag: etag ? etag.replace(/^W\//, '').replace(/^"|"$/g, '') : null, body };
}

/**
 * Mindwtr's data.json mirror (written by Mindwtr next to its SQLite store).
 * Read only, never written (decision D2).
 */
function readMirror(): Record<string, unknown> | null {
  const dir = resolve().dataDir;
  if (!dir) return null;
  try {
    return JSON.parse(readFileSync(join(dir, 'data.json'), 'utf8')) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** `settings.gtd.focusTaskLimit`, 1–10, default 3. */
export function focusLimit(): number | null {
  const env = Number.parseInt(process.env.INTENDWTR_FOCUS_LIMIT ?? '', 10);
  if (Number.isInteger(env)) return env;
  const data = readMirror();
  if (!data) return null;
  const raw = (data.settings as { gtd?: { focusTaskLimit?: unknown } } | undefined)?.gtd?.focusTaskLimit;
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number.parseFloat(raw) : Number.NaN;
  return Number.isFinite(n) ? Math.min(10, Math.max(1, Math.floor(n))) : 3;
}

type Row = { deletedAt?: string; purgedAt?: string; status?: string };

/** Open tasks, projects and areas from the mirror, for when Mindwtr isn't running. */
export function snapshot(): Snapshot | null {
  const data = readMirror();
  if (!data) return null;
  const live = <T extends Row>(list: unknown): T[] => (Array.isArray(list) ? (list as T[]).filter((x) => !x.deletedAt && !x.purgedAt) : []);
  return {
    tasks: live(data.tasks).filter((t) => t.status !== 'done' && t.status !== 'archived'),
    projects: live(data.projects),
    areas: live(data.areas),
  };
}
