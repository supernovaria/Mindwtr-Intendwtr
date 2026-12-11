# Intendwtr

A daily-focus layer for [Mindwtr](https://github.com/dongdongbh/Mindwtr): pick a few tasks in the morning, work from a narrow always-on-top focus strip, and add tasks back to Mindwtr on the go. Mindwtr stays the single place tasks live.

See `project-description.md` (product spec) and `docs/decisions.md` (settled decisions; these win where they differ).

## Run

Needs Node 20+, Rust (rustup), and on Windows the MSVC C++ Build Tools. WebView2 ships with Windows 11.

```powershell
npm install
npm run dev          # Tauri app, talks to your running Mindwtr
```

Mindwtr must be running with **Settings → Advanced → Enable local API server** turned on. Intendwtr finds the port and token in Mindwtr's own config, so there is nothing to set up.

### Against the mock (no real data touched)

```powershell
npm run mock-api                                                # terminal 1: fake Mindwtr on :3457
$env:INTENDWTR_API_PORT=3457; $env:INTENDWTR_API_TOKEN='dev-token'; npm run dev   # terminal 2
```

Or just the UI in a browser: `npm run mock-api` and `npm run dev:web`, then open http://localhost:1420 (triage) or http://localhost:1420/#strip (strip).

### Tests

```powershell
npm test             # parser + sync rules
npm run typecheck
cd src-tauri; cargo test
```

## How it talks to Mindwtr

- Local API v2 on `127.0.0.1` (bearer token read from Mindwtr's `secrets.toml`; it never reaches the web page).
- Edits send the task's version as `If-Match`; a stale version is rejected by Mindwtr and re-read, never overwritten.
- Creates send an `Idempotency-Key`, so a retry can't make a duplicate.
- The task list is polled every 4 s with `If-None-Match` (cheap 304 when nothing changed).
- Never writes `data.json`, the SQLite store or Dropbox. The focus limit is read from Mindwtr's settings, read-only.

## License

AGPL-3.0-only, because it includes code from Mindwtr (`vendor/mindwtr-core`) and Mindwtr QuickAdd.
