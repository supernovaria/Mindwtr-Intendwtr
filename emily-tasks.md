# Intendwtr
Daily focus layer for Mindwtr

## Emily's setup tasks
Tasks for initial setup

### Google Calendar (V1)
- [ ] Go to [console.cloud.google.com](https://console.cloud.google.com) and create a new project, e.g. "Daily focus".
- [ ] In APIs & Services → Library, search for **Google Calendar API** and click Enable.
- [ ] Go to **Google Auth Platform → Branding**. If it says it isn't configured yet, click Get Started. Enter an app name and your email as support email.
- [ ] Under **Audience**, choose **External** and add your own Google account as a test user.
- [ ] Under **Data Access**, add the scope `https://www.googleapis.com/auth/calendar.events` (read and edit events). Add `calendar.calendarlist.readonly` too, so the app can list your calendars.
- [ ] Go to **Google Auth Platform → Clients → Create Client**, choose **Desktop app**, give it a name, and click Create.
- [ ] Download the JSON file with the client ID and secret. In Intendwtr, open ⚙ Settings → Google Calendar → **Choose the downloaded file…**, then **Connect Google Calendar**. Keep the file out of any public repo or git history.
- [ ] Back under **Audience**, click **Publish app** to set it to "In production". In "Testing" mode, Google expires your login every 7 days. You don't need to submit it for verification. When you first log in, you'll see an "unverified app" warning: click Advanced → continue.

### Dropbox (later, for mobile)
Desktop doesn't need this, because it reads the file from your local Dropbox folder.

- [ ] Go to [dropbox.com/developers/apps](https://www.dropbox.com/developers/apps) and click **Create app**.
- [ ] Choose **Scoped access** and **Full Dropbox** (Mindwtr's file sits outside an app-specific folder), then name the app.
- [ ] In the **Permissions** tab, enable `files.content.read`, `files.content.write` and `files.metadata.read`, then click Submit.
- [ ] Note the **App key** from the Settings tab. Add the redirect URL Claude Code gives you once the mobile app exists.
- [ ] Leave "Allow public clients (PKCE)" allowed, since a phone app can't keep a secret safe.

## Try by hand
New since the last version. Restart Intendwtr first.

- [ ] **Add at a place:** with three tasks in the Today column, type a task in its add box and press Alt+2: it should land second, the others shifting down. Alt+7 should add it last (like Enter); Alt+Enter always adds it first.

- [ ] **Tray:** close a window with ×. It should disappear but keep running: an Intendwtr icon sits in the tray (click it to bring the app back; right-click it for Quit).
- [ ] **Uncheck:** click Done in the strip (floating or bar). The next task should show at once, with an amber Undo where Done was. Keep the mouse there and click Undo: the task should be back and open in Mindwtr. Click Done again and move the mouse away: Undo should turn back into Done. In triage, click a struck-through task under today's pick: same.
- [ ] **Taskbar bar:** click ▁ in the strip's title bar (or ⚙ Settings → Focus strip → Bar on the taskbar). The strip should become one row on the taskbar, about 900 px from the left, with the task name, Done, Skip and ^. Hover it: it opens upward with the details. Move away: it closes. Click ^: it stays open. Drag the ⋮⋮ grip to move it along the taskbar. Click ❐ (title bar, when open) to float it again.
- [ ] **Start with Windows:** quit Intendwtr, run `npm run build`, then `npm start` from the repo folder. In ⚙ Settings, tick "Start with Windows" (it's greyed out under `npm run dev`). After the next sign-in to Windows, Intendwtr should start by itself.
- [ ] **Rename:** double-click a task title (triage list, today's pick or the strip) and type a new name, then press Enter. The new name should show in Mindwtr within a few seconds; Esc cancels instead.
- [ ] **Scoping check:** pick a task without subtasks in triage and click "First step?" under it in the Today column. Type a step and press Enter: it should appear as a checklist item on that task in Mindwtr.
- [ ] **Time blocks** (needs Google Calendar connected): drag a task from the Today column onto one of your work blocks in the calendar column. The block should list the task, and during that block the strip should show only its tasks.
- [ ] **Strip height:** open the strip on a task with no notes: it should be just tall enough for it. Tick through to a task with a checklist or notes, or click Switch: it should grow, then shrink back.
- [ ] **Right-click menu:** right-click a task in triage, today's pick, the strip or the taskbar bar. Try Show in Mindwtr: Mindwtr should open on that task. Also try Mark done, Do now and Rename from the menu.
- [ ] **Mindwtr's sections:** triage should list Today, Review Due, Next Actions and Upcoming with the same tasks and counts as Mindwtr's Focus view. Only Today starts open; change that in ⚙ Settings → Open when triage starts.
