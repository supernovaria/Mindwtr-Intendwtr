# Decisions and research notes

2026-12-11. Read `project-description.md` first; this file overrides it where they differ.

## D1. App form: Tauri — superseded by D10 (Electron)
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

## D7. Local API details (from Mindwtr's `local_api.rs`, API v2)
- Versions are ETags: every task in `GET /tasks` has one in `versions{id: "sha256-…"}`; `GET/PATCH /tasks/:id` return `{version, task}`. Edits and `POST /tasks/:id/complete` send `If-Match: "<version>"`; stale → 412 `task_version_conflict` → re-read and retry (max 3).
- Creates send `Idempotency-Key`; a retry with the same key returns the first task.
- Polling: `GET /tasks` with `If-None-Match` → 304 when unchanged. Every 4 s, plus on window focus.
- Mindwtr enforces the focus limit itself: setting `isFocusedToday: true` past the limit is silently dropped, and starring an inbox task promotes it to `next`. The app writes unstars first, then stars in pick order. A star Mindwtr won't take (dropped, or refused with "Focus limit reached") is left out quietly; the rest of the write still goes through (Emily, 2026-12-21: the notices were noise).
- The focus limit isn't in the API; it is read read-only from the `data.json` mirror.
- Tags are stored with `#`: the tag is `#today`.
- `focusOrder` is not written: Mindwtr drops it for tasks starred for today (it keeps it only for tasks queued for a later day). Order in the strip is the app's own.
- The bearer token stays in the Electron main process; the page calls `window.intendwtr.request`, limited to 127.0.0.1 and to the If-Match/If-None-Match/Idempotency-Key headers.
- The focus limit and the read-only fallback come from Mindwtr's `data.json` mirror (read only, never written).

## D8. Today's list, stars and skipping (Emily, 2026-12-11)
- The pick (order, done list, skip counter) is local (localStorage, shared by both windows).
- Once the day is started, today's list follows the `#today` tag in Mindwtr: tagging a task elsewhere (e.g. Mindwtr mobile) adds it at the end, untagging removes it.
- Morning "Start my day": `#today` is removed from every task outside the pick and added to the pick. Stars (focus flag) go on the current task + next ones up to the focus limit and move along as tasks are done. Stars on tasks outside the pick are never removed; triage lists starred tasks first instead.
- Skip moves the current task down one. Tasks already skipped since the last check-off are passed over, so two skipped tasks don't swap back and forth; when everything has been skipped, the round starts over.
- "Due this week" = the next 6 days after today. Overdue tasks are shown under "Due today".
- Browsing shows next/inbox/waiting tasks that are available (no future start date); someday and reference are hidden.
- Skip counter: at the first poll of a new day, each task from yesterday's pick that wasn't done and is still open gets +1; done tasks reset. From 3 on, adding it to today asks what's in the way (D22).

## D9. Licence
- AGPL-3.0-only, same as Mindwtr and QuickAdd, because `vendor/mindwtr-core` and QuickAdd's parser are included.

## D10. Electron instead of Tauri (Emily, 2026-12-11)
- Smart App Control is on (enforcing) on Emily's PC. It blocks every unsigned program without Microsoft cloud reputation, so locally compiled Rust (Tauri's build scripts and the app) can't run. It has no exceptions; turning it off is one-way.
- Electron works: its binary is known to Smart App Control. **Pin Electron to exactly 45.0.0** (same binary as QuickAdd); 45.7.0 was blocked as too new. Check `Microsoft-Windows-CodeIntegrity/Operational` (event 3077) if a new version won't start.
- The React UI is unchanged. Main process (`electron/`): Local API proxy, data.json reads, Google Calendar, two windows (triage + frameless always-on-top strip, positions remembered).
- Read-only fallback when Mindwtr is closed reads the `data.json` mirror instead of SQLite (no native module needed).

## D11. Focus strip details, settings, weather (Emily, 2026-12-11)
- The strip shows the current task's checklist (no count, done items dimmed) (Mindwtr's subtasks, tickable; written back with If-Match), notes, time estimate and location.
- "Next" is hidden by default to keep focus (and the "Now" label with it); Settings (⚙, in both windows) turns it on. The strip's calendar is dimmed (plain weight) until hovered; task meta is dimmed too.
- Triage shows the weather next to the date: feels-like now, today's feels-like max, a monochrome icon; details on hover, double-click to change the place (default Berlin). Data from Open-Meteo (no key; only the place's coordinates, or a typed place name when searching, are sent).
- Settings live in localStorage, per machine.
- Triage: quick add is always visible under today's pick; "Start my day" starts right away (no separate "Anything else?" step).
- The strip window is opaque, not transparent: transparent frameless windows on Windows can stop painting after minimize/restore.
- Double-clicking the strip's top bar minimizes it (taskbar or "Focus strip →" brings it back). The current task fills the strip's free space; long notes scroll inside it.
- The calendar is hidden (no sample day) until Google Calendar is connected. Setup is in Settings: pick the downloaded OAuth client file (copied in as `credentials.json`), connect, choose calendars, disconnect.

## D12. Inline rename (Emily, 2026-12-11)
- Double-click any task title (triage lists, today's pick, the strip's Now and Next) to rename it in place: Enter or clicking away saves to Mindwtr (If-Match on the task's version, re-read and retried on conflict); Esc cancels. Off while Mindwtr is read-only or unreachable.
- In triage a single click on a title waits ~¼ s before picking, so a double-click doesn't also pick or unpick.
- Calendar work blocks: double-click the name to rename it; click the time to move, resize or split the block.

## D13. Scoping check (V2, Emily, 2026-12-11)
- Inline in today's pick, no extra step: each picked task without a checklist shows "First step?". Steps typed there (Enter adds one, more can follow) are saved as Mindwtr checklist items, its native subtasks; Mindwtr has no child tasks. "I know it" stops asking for that task today.
- Tasks that already have a checklist show "✓ N steps" (or how many are left) instead.

## D14. Time blocks (V2, Emily, 2026-12-11)
- Work blocks = any timed event on a calendar you can edit (from the calendars chosen in Settings). Read-only events (others' meetings) can't hold tasks.
- Triage: drag a task from today's pick onto a work block in the calendar column; the block lists its tasks, the pick shows "▸ 16:00 Work block". Drag a task out of the block to take it out. Blocks that are over don't accept drops.
- Strip: during a block it works through that block's tasks only ("Work block · until 18:00"). Outside blocks: tasks in no block, plus tasks whose block is over ("Outside your work blocks"); if there are none, the next block's tasks ("Up next at 19:00"). Skip and Done work within that list. Stars in Mindwtr still follow today's pick order.
- Planning lives in the app's day state (task → event id), like the pick; it isn't written to Mindwtr.
- Optional (Settings → Google Calendar, off by default): write each block's tasks (☐/✓ title) into its event description between `— Intendwtr tasks —` and `— end —`; the rest of the description is kept. Written from the triage window only, debounced; a failed write is not retried until something changes. Turning it off leaves lists already written.
- The browser dev build's sample day is relative to the current hour (a past, a running and an upcoming block), for testing.

## D15. Audit fixes (Emily, 2026-12-11)
Kept as-is (Emily):
- Stars from earlier days stay; a task loses its star when it's done. The app doesn't track which stars it set.
- Quick add moving inbox tasks to `next` is fine.

Changed:
- **Strip height** follows its content (grows for checklist, notes, the Switch list; shrinks back), up to the screen height, then it scrolls. Only the width is resizable.
- **Repeating tasks:** before completing one, Intendwtr removes `#today` from it, because Mindwtr copies tags onto the next instance.
- **Move to someday** also removes `#today`.
- **One owner of the pick:** only the triage window rebuilds the pick from Mindwtr's tags; the strip follows via shared storage. While either window writes to Mindwtr, a shared write lock (`intendwtr.writing`, expires after 60 s) stops the rebuild.
- **Offline:** pick changes made while Mindwtr is unreachable are kept (the day is marked unsynced, removed tasks remembered) and written when it's back; until then the poll doesn't rebuild the pick from stale tags. A failed write is retried every minute. A banner says changes are waiting.
- **Day reset:** the planning day starts at 04:00, so working past midnight keeps the pick. Misses add one per day a task was on the list (changed in D21; days the app wasn't open no longer count).
- **Errors:** a list of dismissable messages instead of one banner that the next error replaces.
- **Calendar:** split creates the second half before shortening the original, and checks end-after-start and that the split time is inside the block (sample and Google paths share the rules). Only work blocks are editable or can hold tasks: your own timed events with no other guests (rooms don't count). Calendar changes reach the other window at once.
- **Strip:** "Switch" opens the rest of the list (pick ↑ or drag to reorder) without turning on Next.
- **Desktop:** closing a window hides it; the app lives in the tray (Quit is there). Start with Windows (Settings or tray) is switched on at the first run, like QuickAdd; after that it's Emily's choice. Run from source it starts this electron.exe with the last build, so it's off for `npm run dev`. (macOS and Linux: D28.) Each start also writes a Start menu entry "Intendwtr" (run from source there's no installer to make one), so it can be started again after Quit. Both point at the folder it runs from: if that folder moves, start it once from the new place and toggle Start with Windows off and on.
- **Google sign-in** is stored encrypted with Electron safeStorage (Windows DPAPI); an old plain-text token is encrypted on first use and the plain file removed.
- Quick add removes the project it just created if creating the task then fails (Mindwtr's project delete is a soft delete). Ticking checklist items keeps fields Intendwtr doesn't know.
- **Installer:** Smart App Control (On here) blocks the unsigned NSIS installer; it even stops `npm run dist`, which runs the installer stub to extract the uninstaller (Code Integrity event 3077). Electron's own exe isn't signed either; 45.0.0 runs only because its exact file has a reputation, so any changed exe is blocked too. Options are Emily's: keep running from source; sign builds with a code-signing certificate (e.g. Azure Trusted Signing); or turn off Smart App Control, which Windows can't turn back on without a reset. Nothing is signed.

## D16. Taskbar bar, uncheck, fewer shortcuts (Emily, 2026-12-11)
- **Removed:** the global quick-add shortcut (Ctrl+Alt+Space) and the D/S/A keys in the strip. Emily didn't want them.
- **Uncheck:** after Done, the strip shows the next task at once and Undo takes the Done button's place (see D19). In triage, today's done tasks stay listed (struck through) under the pick; clicking one unchecks it. Unchecking reopens the task in Mindwtr (`POST /tasks/:id/reopen`), puts it back where it was in the pick, and restores its `#today` tag and star. For a repeating task, the next instance Mindwtr already made stays.
- **Taskbar bar:** the focus strip can sit on the Windows taskbar instead of floating (⚙ Settings → Focus strip, or the ▁ / ❐ button in its title bar).
  - Closed, it is one row as tall as the taskbar, 900 px from the screen's left edge and 480 px wide by default: drag grip, task name, Done, Skip, ^.
  - Hovering opens it upward with everything the floating strip shows (details, checklist, notes, Switch, calendar, quick add, settings); leaving closes it after half a second. ^ keeps it open until clicked again. It also stays open while quick add or settings are open.
  - Drag it by the grip along the taskbar, or make it wider; it remembers that and stays on the taskbar. It sits above the taskbar ("screen-saver" level) and is brought back to the top every 1.5 s, since the taskbar comes forward when clicked.
  - Floating again puts the strip back where it last floated.
  - Assumes the taskbar is at the bottom of the main screen. If the taskbar auto-hides, the bar is 48 px tall.

## D17. No installer for now: run from source (Emily, 2026-12-11)
- Intendwtr runs from the repo: `npm run build`, then `npm start`. "Start with Windows" uses that setup.
- No code signing, and Smart App Control stays on. The unsigned installer isn't used (SAC blocks it; see D15).
- Revisit if a signed build is wanted later, e.g. for other machines. (Unsigned builds for other systems: D28.)

## D18. Right-click menu; triage lists as in Mindwtr (Emily, 2026-12-12)
- **Right-click a task** anywhere it is listed (triage lists, today's pick, the done list, the strip, its Next list, the taskbar bar): Show in Mindwtr, Mark done / Not done, Do now, Add to / Remove from today, Rename, Copy title, Move to someday. Items that don't apply are left out or greyed out.
  - Show in Mindwtr opens `mindwtr://open?task=<id>`, Mindwtr's own task link (the Store app registers it).
  - On the desktop it is a native menu, so the small strip and the taskbar bar don't cut it off; the strip stays open while it shows. The browser preview draws its own.
  - Mark done in the strip offers Undo, like the Done button.
- **Triage lists follow Mindwtr's Focus view**, plus Overdue since D30 (changed the same day, replacing Due today / Due this week and a first try at Started / To review): Today, Review Due, Next Actions, Upcoming, under Starred in Mindwtr.
  - Computed by Mindwtr's own code (`focus-sections.ts` in the vendored core), so membership, order and counts match the app. Today = next actions due today or earlier, or starting today; Review Due = review date reached, or waiting and due; Next Actions = the other available next actions; Upcoming = starting in the next 7 days.
  - Differences: project sections (only used for sequential projects) aren't loaded, and Mindwtr's area filter and saved Focus filters don't apply.
  - Which sections start open is a setting (⚙ → Open when triage starts); by default only Today. Folding one by hand lasts until the next restart.
- **No "Focus strip →" button in triage** (Emily): "Start my day" / "Update today" saves to Mindwtr and then opens the strip. The tray menu's "Focus strip" still just switches.

## D19. Undo in the Done button's place (Emily, 2026-12-12)
- After Done, the strip and the taskbar bar show the next task straight away; no more lingering on the finished one.
- The Done button becomes an amber "↶ Undo" in the same spot. It turns back into Done only once the mouse is away from it: outside an area twice the button's size around it (or around where Done was clicked, since a taller or shorter next task can move the buttons), or out of the window. No timer: while the mouse stays there, Undo stays.
- This also stops a quick double-click from finishing the next task by mistake.


## D20. Icons (Emily, 2026-12-14)
- Intendwtr: Mindwtr's white check on Mindwtr's blue gradient tile, enlarged, with its short stroke more upright and a dot above it so it reads as an "i". Intend-style ripples (flat oval rings, as in intend.do's logo): closed rings above, made a tilted crosshair by thin lines that are masked out where they cross the rings (so overlapping translucent layers don't add up to brighter spots); below, rings split into left and right crescents, with the check's low point in their middle. Emily picked this (variant C, top rings closed) over a tilted-crosshair version. QuickAdd: Mindwtr's logo with a plus in place of the check.
- Source: `build-resources/icon.svg`; `npm run icons` renders `src/public/icon.png` and `icon.ico` with Electron's Chromium (`scripts/make-icons.cjs`), plus the macOS and Linux icons and the menu bar icon (`tray.svg`). Windows, tray and the Start menu entry use the .ico. electron.exe's own icon stays Electron's (changing the exe would trip Smart App Control, D15).

## D21. Review of the day (Emily, 2026-12-21)
- **Design:** three steps, one at a time (what got done; what's left; was it enough), filling the window, with choices visible per task and room to write. Picked from the "Intendwtr: review of the day" canvas; the other options stay there.
- **Diary icon**, not a moon: the review can also be done the next morning for yesterday. A dot on it, and one dismissible line, when a day is waiting: from a set time (Settings, 18:00 by default), once everything is done, or the next morning. An unreviewed day is offered for 4 days. It never blocks anything.
- **Where it is kept:** only inside Intendwtr for now (localStorage `intendwtr.reviews`, `intendwtr.days`). Emily also likes an Obsidian daily note, for later.
- Answers are saved as typed; what happens to tasks waits for "Close the day". "Back to the list" is the default. Tomorrow = offered at the top of the next triage, as Today still starts empty; in a morning review, "Today" puts it on today's list. Editing a closed day only carries out what changed; Someday, waiting and done stay as they are.
- "Also did" lines live in the diary only, not in Mindwtr.

## D22. "What's in the way?" and ick tasks (Emily, 2026-12-21)
- **A miss** = a day a task was on today and wasn't done. After 3 (`SKIP_PROMPT_THRESHOLD`), the next time it is added to today a prompt asks what's in the way. It is already added by then, so closing the prompt costs nothing and starts the count over. No counts are shown, and nothing is red.
- **Answers:** just didn't get to it; too big (smaller tasks in the same project; the big one is never deleted, moving it to Someday is optional); an ick task; Someday; waiting (note goes into the task's notes). Also in a task's right-click menu in triage, and per task in the review.
- **Ick view:** what the ick is, what gets better, smallest first step, reward, when. Then only that step with a timer. "Did it" counts as a win: not a miss, and shown in the review. Leaving keeps answers and never refills the goop. A planned time shows on the task; there is no reminder.
- **Goop** is plain SVG drawn from numbers (`components/ick/goopPaths.ts`), no images or filters. Any key or click ends an animation; with reduced motion, screens fade.
- Answers are kept inside Intendwtr (`intendwtr.ick`) and cleared when the task is finished (D23).

## D23. Second round on the review and ick tasks (Emily, 2026-12-22)
- **Goop is flat**, in the style of Duolingo and Kurzgesagt: solid colours, round ends, two layers, one highlight. Two looks, a setting (⚙ → Ick tasks): a slimed window wiped clean one stripe per answer (default), or drips from the top. Buttons in the ick view have a thick lower edge to match.
- **The ick leads somewhere:** several can be picked, and the next question is what would help with those (`HELPS` in `state/ick.ts`). What is picked is shown next to the step at Start and while doing it.
- **Steps:** more than one can be written down. "Keep going" goes to the next one, or asks for one if there is none. "Enough for today" keeps the steps still to do.
- **Start now** is the one big button. Other times sit behind "Not now", which offers later today; another day has to be typed.
- **Rewards:** numbers stamp in as steps are written; a step done brings a badge, a burst and clean sparkles (many, then one now and then); the whole ick task done fills the window for about two seconds (any key ends it). Nothing of this with reduced motion.
- **Review:** the day (calendar, what was finished when, where the rest goes) sits beside all three steps. "What's left" is one task at a time or all in a list, with a switch that is remembered. Finished icks come first, in slime green. Completion times are kept from now on (`doneAt`), so earlier days have none.
- **Diary icon:** the one with the strap. When a day is waiting it becomes a blue button with a pen and "Review", which replaces the separate offer line in triage; × on hover puts it away.

## D24. The last ick page in blue, and the open diary (Emily, 2026-12-22)
- **Wiped clean** is the look for ick tasks; drips stay as the other choice in settings.
- **After a step** the slime and its cartoon style are gone: the reward is the headline, with a plain blue check and a blue "Keep going" that presses down like a key. Burst and sparkles stay. The whole-task moment uses the same check.
- **Looking back opens a diary** (`DiaryBook`): what got done on the left page, how it was and what was left on the right. It shows closed days, and past days that are no longer offered for review; those have "Review this day". ‹ › or the arrow keys turn the page. Filling in a review keeps the three steps.

## D25. What helps can be the first step (Emily, 2026-12-22)
- On the step screens, whatever was picked under "what would help" is a button that puts it in as a step ("Gloves on" becomes "Put gloves on"; `AS_STEP` in `state/ick.ts`). It goes in front of steps already typed and never replaces them; a second tap takes it out.
- Ideas that can't be a step (a shower after, race the timer) aren't offered there. The buttons take the place of the example hint, which stays when there are none.

## D26. Putting a task in a project or area (Emily, 2026-12-22)
- One searchable list (`PlacePicker`), opened four ways: a click on the project or area under a task, a folder icon on hover for tasks that have neither, P on a focused row, and the right-click menu. In triage it opens beside the task; in the strip it is part of the content, because that window is only as tall as what is in it.
- The last three places used come first, so P then Enter repeats the last one. A name that doesn't exist offers a new project, in the area the task is in now.
- Mindwtr allows a project or an area, not both, and drops the section when the project changes. All three fields are always sent, so undo can restore them.

## D27. !project !!area @context #tag while renaming (Emily, 2026-12-22; markers changed in D32)
- Double-clicking a task's title opens a field with quick add's suggestions for these four (`TitleField`, `state/assign.ts`). They leave the title and are added to the task; contexts and tags are only ever added, never removed. Typing just an assignment keeps the title.
- Only newly typed ones count: words that were in the title before stay, and so do numbers (`#3`, `+49`), unknown `!names` and unknown areas. Dates and quick add's other commands aren't read here.
- Names that don't exist yet are made only on Enter. Leaving the field, or renaming in the taskbar bar (no room for suggestions), only uses existing ones.
- One write and one undo for the whole change (`editTask`).

## D28. Linux and macOS (Emily, 2026-12-22)
- **Builds:** Linux AppImage and .deb (x64), macOS .dmg and .zip (Apple silicon and Intel), next to the Windows installer. Made by GitHub Actions (`.github/workflows/build.yml`) for every pull request, kept as artifacts of the run. Nothing is released or signed (D17 still holds). macOS builds are ad-hoc signed, because Apple silicon doesn't start apps without any signature; people still have to allow the app once (README).
- **Each build is started in CI** against the mock (`scripts/smoke.mjs`), with Mindwtr's config in a temporary home: tasks show, Start my day opens the strip, closing hides, opening again brings it back. On Linux on X11 and in a Wayland session.
- **Mindwtr's files** (`candidateDirs` in `electron/mindwtr.ts`, from Mindwtr's `storage.rs`): on Windows and macOS config and data are subfolders of one folder, before Mindwtr 1.3.2 the folder itself; on Linux they are two separate XDG folders. The Flatpak, snap and Mac App Store builds keep them in their own places, which are tried after the usual ones.
- **Taskbar view is Windows only.** Elsewhere it isn't offered, and a saved choice becomes the floating strip.
- **Strip on top, Linux:** Wayland has no way for an app to stay on top or to place its window, so in a Wayland session Intendwtr restarts itself through XWayland (`--ozone-platform=x11`), where both work. The switch only counts on the command line, hence the restart. Without XWayland it runs as a plain Wayland window.
- **Strip on top, macOS:** the strip is a panel, the only kind of window that can sit over another app's full-screen window. It is on all Spaces; on Linux on all workspaces.
- **Start at login** is off until switched on, on both: an AppImage or an app opened from the disk image may still move. Linux uses `~/.config/autostart/intendwtr.desktop`, rewritten at each start so it follows a new AppImage. macOS offers it only from the Applications folder.
- **Google sign-in on Linux** needs a keyring. Without one Electron would "encrypt" with a fixed password, so Intendwtr refuses.
- Shortcut hints show ⌘ on a Mac (`shortcut` in `src/backend/platform.ts`).

## D29. Two ways to connect a calendar (Emily, 2026-12-23)
- **Why:** the full Google connection needs a Google Cloud project per person, because a shared one would show its owner's email address to everyone. Most people won't set that up, so a private `.ics` link is the easy way.
- **Connect calendar…** in Settings opens a dialog with both ways side by side: what each can and can't do, how long it takes, and the steps folded away (`ConnectCalendar`). From the strip it opens in the triage window, which has room for it.
- **Private link:** read only, one link per calendar (`electron/calendarLinks.ts`). Tasks can still be planned into your own blocks, because that is stored in Intendwtr: `takesTasks` on an event is separate from `editable`. The link counts as a secret: encrypted on disk, never sent back to the page, never in an error message.
- **Reading the feed** (`electron/calendarFeed.ts`) only works out events that can fall in the days asked for. Repeat rules come from ical.js; Mindwtr's own `.ics` parser was tried first, but gets repeating events from other time zones, Outlook's zone names and some rules wrong. An event's id is its uid plus the day, so a block that moves within its day keeps its tasks.
- **One kind at a time:** signing in to Google removes the links, or events would show twice.

## D30. Overdue section, and what's not on the calendar yet (Emily, 2026-12-23)
- **Overdue** is the first section in triage: every open task with a past due day, oldest first, including inbox, waiting, someday, starred, not-yet-started and later steps of a sequential project. Mindwtr's Focus view shows only some of these. They are left out of the four sections below, so Today's count is lower than Mindwtr's. Not shown when nothing is overdue.
- **Button at the top of today's list:** tasks that are on the calendar are shown, greyed out, or hidden (`onCalendar` in settings, kept between starts). While greyed out or hidden, the count says how many still need a time. Only there when a calendar is connected.
- **Today's list follows the calendar:** tasks in work blocks stand in the order of their blocks (`calendarOrder`), because something planned later can't be done first. Sorted when a task is put in a block, when a block that holds tasks moves (also while Intendwtr was closed), and when dragging in triage would break the order (a notice says so). Tasks without a block keep their place. "Do now" and Skip in the strip still win until the next change.
- "On the calendar" means in a block that isn't over. A task left in a past block counts as unscheduled again, as in the strip.

## D31. Flatpak (asked for by the Linux tester, 2026-12-23)
- A third Linux package next to the AppImage and .deb (D28), also started in CI on X11 and in a Wayland session. Not on Flathub: it is a file to download, like the others.
- **What the sandbox lets it do:** read Mindwtr's config and data (also those of Mindwtr's own Flatpak and snap), reach the network (Mindwtr's local connection, calendars), show notifications and a tray icon, use the keyring, and write to the autostart folder for "Start when you log in". Nothing else in the home folder. This limits accidents more than attacks: whatever can write to the autostart folder can start anything at the next login. The alternative is the desktop's Background portal, which Flathub would probably ask for.
- **X11 only**, through XWayland on Wayland, for the reason in D28. The sandbox gives no Wayland access and `--ozone-platform=x11` is passed, so the app doesn't restart itself there.
- Its folders are the sandbox's; Mindwtr's and the desktop's are found through `electron/flatpak.ts`.

## D32. ! is a project, !! an area (Emily, 2026-12-24)
- Same as in Mindwtr QuickAdd, which changed on 2026-12-23: `!Project` and `!!Area` instead of Mindwtr's own `+Project` and `!Area`. A typed `+` is plain text. Holds for adding, renaming and the search in the project picker.
- A bare `!name` only finds existing projects, so "this is !important" stays as typed. `!"New project"`, in quotes, makes one.
- `src/parser/` is QuickAdd's, which translates the markers for Mindwtr's parser. Keep the two the same.
