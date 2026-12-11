# Intendwtr

A daily-focus layer for [Mindwtr](https://github.com/dongdongbh/Mindwtr): pick a few tasks in the morning, work from a narrow always-on-top focus strip, and add tasks back to Mindwtr on the go. Mindwtr stays the single place tasks live.

See `project-description.md` (product spec) and `docs/decisions.md` (settled decisions; these win where they differ).

## Run

Electron app (React + TypeScript). Needs Node 20+.

Electron is pinned to 45.0.0 on purpose: Smart App Control on Windows blocks Electron builds it doesn't know yet (see docs/decisions.md, D10).

```powershell
npm install
npm run dev          # desktop app, talks to your running Mindwtr
```

Mindwtr must be running with **Settings → Advanced → Enable local API server** turned on. Intendwtr finds the port and token in Mindwtr's own config, so there is nothing to set up.

### Against the mock (no real data touched)

```powershell
npm run dev:mock     # fake Mindwtr on :3457 + the desktop app with its own profile
```

Or just the UI in a browser: `npm run mock-api` and `npm run dev:web`, then open http://localhost:1420 (triage) or http://localhost:1420/#strip (strip).

### Tests

```powershell
npm test             # parser + sync rules
npm run typecheck
```

## How it talks to Mindwtr

- Local API v2 on `127.0.0.1` (bearer token read from Mindwtr's `secrets.toml`; it never reaches the web page).
- Edits send the task's version as `If-Match`; a stale version is rejected by Mindwtr and re-read, never overwritten.
- Creates send an `Idempotency-Key`, so a retry can't make a duplicate.
- The task list is polled every 4 s with `If-None-Match` (cheap 304 when nothing changed).
- Never writes `data.json`, the SQLite store or Dropbox. The focus limit and the read-only fallback (Mindwtr closed) come from the `data.json` mirror, read only.

## Google Calendar

Open ⚙ Settings → Google Calendar, choose the downloaded OAuth client file (a "Desktop app" client; steps in `emily-tasks.md`), and click **Connect Google Calendar**. Then choose which calendars to show. The calendar is hidden until it is connected. The file is kept as `credentials.json` in `%APPDATA%\intendwtr\`.

## Everyday use: run from source

There is no installer for now: Smart App Control blocks unsigned installers, and builds aren't signed (docs/decisions.md, D17). Run the built app from the repo instead:

```powershell
npm run build
npm start
```

Rebuild after pulling changes. "Start with Windows" in ⚙ Settings works with `npm start` (not with `npm run dev`). `npm run dist` still builds an installer, but Smart App Control stops it.

## License

AGPL-3.0-only, because it includes code from Mindwtr (`vendor/mindwtr-core`) and Mindwtr QuickAdd.
