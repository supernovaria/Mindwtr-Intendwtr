# Decisions and research notes

2026-12-11. Read `project-description.md` first; this file overrides it where they differ.

## D1. App form: Tauri
- Tauri desktop app with a React + TypeScript frontend, the same stack as Mindwtr's desktop app.
- Mindwtr-QuickAdd (`C:\Users\sorcs\Documents\10_Code\Mindwtr-QuickAdd`, Electron) stays a separate app and repo, and may move to Tauri later.
- Reuse QuickAdd's renderer pieces where they help: `src/parser/` (wraps Mindwtr's own `parseQuickAdd`), `src/renderer/components/HighlightedField.tsx`, `PreviewChips.tsx`, `DatePicker.tsx`, tokens in `src/renderer/styles.css`, `scripts/mock-local-api.mjs`, `vendor/mindwtr-core`.
- Its Electron main-process code (`src/main/local-api-config.ts`, `local-api-client.ts`, window/tray/hotkey) has to be ported to Rust or Tauri plugins. The Local API sends no CORS headers, so HTTP calls go through Rust (or `tauri-plugin-http`), not browser fetch.

## D2. Data access: Mindwtr Local API first, SQLite fallback
- There is **no Dropbox JSON on this machine**. Mindwtr (Microsoft Store build) syncs via the Dropbox API; the local store is SQLite:
  `%LOCALAPPDATA%\Packages\DongdaLi.Mindwtr_cjk2qern08578\LocalCache\Roaming\mindwtr\data\mindwtr.db` (WAL), with a `data.json` mirror and `snapshots/`. Config in `..\config\` (`config.toml`, `secrets.toml`).
- **Never write `data.json` or the Dropbox file.**
- Primary path: Local API at `http://127.0.0.1:3456`, bearer token from `config\secrets.toml` (port/token discovery as in QuickAdd's `local-api-config.ts`). Use `expectedVersion` on edits (`task_version_conflict` on stale), `idempotencyKey` on creates. Poll for changes every few seconds.
- Fallback when Mindwtr isn't running: write SQLite following Mindwtr's rules, the way `mindwtr-mcp` does (`apps/mcp-server` in https://github.com/dongdongbh/Mindwtr; write lock + retry + reload; bump `rev`, set `updatedAt`/`revBy`). Mindwtr desktop itself is Tauri, so its Rust store code may be reusable.
- Merge rules (Mindwtr `sync.ts`): higher `rev` wins, then later `updatedAt`, then `revBy`. Deletes are `deletedAt`/`purgedAt` tombstones.

## D3. Task model notes
- Fields: `status` (inbox/next/waiting/someday/reference/done/archived), `startTime` (YYYY-MM-DD = "available from"), `dueDate`, `tags[]`, `isFocusedToday`, `focusOrder`, `areaId`, `projectId`, `rev`, `updatedAt`.
- Focus limit: setting `settings.gtd.focusTaskLimit` (Emily's is 5; default 3, range 1–10).

## D4. Quick add
- Box in morning triage and the focus strip. Uses Mindwtr's normal quick-add syntax (e.g. attach to a project), via Mindwtr's own JS parser in the frontend.
- Each new task: saved to Mindwtr with today as start date, tagged `today`, added to today's pick straight away. Covers "unlogged" tasks (not in Mindwtr yet, e.g. noticing the room needs tidying).

## D5. Design
- Mindwtr's colour tokens (`apps/desktop/src/index.css` in Mindwtr: HSL vars, `--primary 217 91% 50%` light / `65%` dark, `--focus-star 45 100% 55%`, `--radius 0.5rem`; hex per theme in `vendor/mindwtr-core/src/theme-presets.ts`) plus QuickAdd's look (frameless rounded card, 12px corners, 1px accent border, content-fit height). Light/dark follows the OS. System UI font.

## D6. Other answered questions
- Today's pick starts empty each morning.
- Which calendars count: chosen in app settings.
- The focus strip is a narrow always-on-top window the user places; true edge-docking (AppBar) is not required.
