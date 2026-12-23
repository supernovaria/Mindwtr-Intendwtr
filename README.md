# Intendwtr

A daily-focus layer for [Mindwtr](https://github.com/dongdongbh/Mindwtr): pick a few tasks in the morning, work from a narrow always-on-top focus strip, and add tasks back to Mindwtr on the go. Mindwtr stays the single place tasks live.

See `project-description.md` (product spec) and `docs/decisions.md` (settled decisions; these win where they differ).

## Install

Intendwtr runs on Windows, Linux and macOS. Mindwtr must be running on the same computer, with **Settings → Advanced → Enable local API server** turned on. Intendwtr finds the rest in Mindwtr's own config, so there is nothing to set up.

There are no releases yet. The installers are made for every pull request: open the latest run of [Build](../../actions/workflows/build.yml) and download them under **Artifacts** (needs a GitHub login; they are kept for 14 days). Or build them yourself with `npm run dist`, on the system they are for (then `npm run dist:flatpak` for the Flatpak; it needs `flatpak-builder`, and Flathub added for your user: `flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo`). None of them is signed.

**Windows:** run it from source, see [below](#everyday-use-run-from-source). The installer (`Intendwtr-Setup-….exe`) works only where Smart App Control is off.

**Linux** (x64):
- Ubuntu, Debian and relatives: `sudo apt install ./Intendwtr-…-linux-amd64.deb`
- Flatpak, on any distribution with [Flathub set up](https://flathub.org/setup): `flatpak install ./Intendwtr-…-linux-x86_64.flatpak`. It can read Mindwtr's files, but nothing else in your home folder apart from the autostart folder. If you install Mindwtr later, restart Intendwtr.
- Others: make the `.AppImage` file executable (`chmod +x`) and open it.

**macOS** 13 or newer: open the `.dmg` (`arm64` for Apple silicon, `x64` for Intel) and drag Intendwtr into Applications. The first time, macOS says it can't check the app, because it isn't signed by a registered developer:
1. Open Intendwtr, and click **Done** in the message.
2. Go to **System Settings → Privacy & Security**, scroll down, and click **Open Anyway** next to Intendwtr.
3. Confirm. After that it opens normally. A new version needs this again.

If macOS says the app "is damaged", run `xattr -dr com.apple.quarantine /Applications/Intendwtr.app` in Terminal.

### What differs per system

| | Windows | macOS | Linux |
|---|---|---|---|
| Taskbar view | yes | no | no |
| Start at login | on from the first run | off until you turn it on in ⚙ Settings; needs the app in Applications | off until you turn it on in ⚙ Settings |
| Closed the window? | tray icon | Dock or menu bar icon | open it again from your apps, or the tray icon if your desktop shows those |
| Quit | tray menu | ⌘Q | Ctrl+Q in the main window, or the tray menu |

On Linux with Wayland, Intendwtr runs through XWayland, because Wayland doesn't let an app keep a window on top or place it. With fractional scaling it can look slightly blurry. `--ozone-platform=wayland` turns this off, and with it the always-on-top strip (not in the Flatpak, which only has access to X11).

## Run from source

Electron app (React + TypeScript). Needs Node 20+ (22+ for `npm run smoke`).

Electron is pinned to 45.0.0 on purpose: Smart App Control on Windows blocks Electron builds it doesn't know yet (see docs/decisions.md, D10).

```powershell
npm install
npm run dev          # desktop app, talks to your running Mindwtr
```

### Against the mock (no real data touched)

```powershell
npm run dev:mock     # fake Mindwtr on :3457 + the desktop app with its own profile
```

Or just the UI in a browser: `npm run mock-api` and `npm run dev:web`, then open http://localhost:1420 (triage) or http://localhost:1420/#strip (strip).

### Tests

```powershell
npm test             # parser + sync rules, where Mindwtr's files are per system
npm run typecheck
```

Every pull request also builds the installers on Windows, Linux and macOS and starts them against the mock (`scripts/smoke.mjs`); screenshots are under the run's Artifacts. Don't run the smoke test on your own Windows PC: it would add a login item and a Start menu entry.

## How it talks to Mindwtr

- Local API v2 on `127.0.0.1` (bearer token read from Mindwtr's `secrets.toml`; it never reaches the web page).
- Edits send the task's version as `If-Match`; a stale version is rejected by Mindwtr and re-read, never overwritten.
- Creates send an `Idempotency-Key`, so a retry can't make a duplicate.
- The task list is polled every 4 s with `If-None-Match` (cheap 304 when nothing changed).
- Never writes `data.json`, the SQLite store or Dropbox. The focus limit and the read-only fallback (Mindwtr closed) come from the `data.json` mirror, read only.

## Calendar

Open ⚙ Settings → Calendar → **Connect calendar…**. There are two ways, and the dialog has all the steps for each. The calendar is hidden until one is connected.

| | Private link | Full Google connection |
|---|---|---|
| Setup | about 2 minutes for each calendar in an account: paste its "Secret address in iCal format" | about 15 minutes, once: needs a Google Cloud project of your own |
| See your day, plan tasks into work blocks | yes | yes |
| Move, rename and split work blocks | no | yes |
| Write a block's tasks into its event | no | yes |
| Calendars outside Google | those with an `.ics` link | no |

Both are kept on your computer, in `%APPDATA%\intendwtr\` (macOS: `~/Library/Application Support/Intendwtr/`, Linux: `~/.config/Intendwtr/`, Flatpak: `~/.var/app/com.supernovaria.intendwtr/config/Intendwtr/`). Links (`calendar-links.bin`) and the Google sign-in (`google-token.bin`) are encrypted; the Google client file is `credentials.json`. On Linux this needs a keyring (GNOME Keyring or KWallet); without one, Intendwtr won't connect a calendar.

## Everyday use: run from source

On Windows with Smart App Control on, unsigned installers are blocked (docs/decisions.md, D17). Run the built app from the repo instead; this works on Linux and macOS too:

```powershell
npm run build
npm start
```

Rebuild after pulling changes. "Start with Windows" in ⚙ Settings works with `npm start` (not with `npm run dev`; on macOS only the installed app can start at login).

## License

AGPL-3.0-only, because it includes code from Mindwtr (`vendor/mindwtr-core`) and Mindwtr QuickAdd. Repeating calendar events are worked out by [ical.js](https://github.com/kewisch/ical.js) (MPL-2.0).
