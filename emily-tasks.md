# Intendwtr
Daily focus layer for Mindwtr

## Try by hand

### Restart Intendwtr first
Quit it from the tray icon and start it again: these came after the version you have running.

- [ ] **Overdue:** triage starts with an Overdue list, oldest first. Check that it has the Inbox, Waiting and Someday ones you expect.
- [ ] **What still needs a time:** click the calendar icon at the top of the Today column. First click greys out tasks that are in a calendar block, the second hides them, the third shows them again.
- [ ] **List follows the calendar:** with tasks a, b, c, put a and c in one block and b in a later one. The list should turn into a, c, b. Ctrl+Z takes it back.
- [ ] **Private calendar link:** your own Google connection stays as it is. To see the new dialog, disconnect Google Calendar in ⚙ Settings and click Connect calendar…. Try the private link (steps are in the dialog), then connect Google again the same way; your file is still there, so it is one click plus the sign-in.
- [ ] **Project or area:** in triage, click the project name under a task, or the folder that shows when you hover a task without one. Type a few letters and press Enter. Also try P on a selected task, right-click → Project or area…, and a new project name. Ctrl+Z takes it back. Check one of them in Mindwtr.
- [ ] **Assign while typing:** double-click a task's title and type + (project), ! (area), @ (context) or # (tag): a list opens, Space or Enter picks. Enter saves. The same works when you add a task.
- [ ] **What helps as a step:** in an ick task, pick a few things that would help. On the first-step screen, tap one: it becomes step 1. Tap it again to take it out.

### Any time

- [ ] **Yesterday's review:** skip it one evening. The next morning the button offers yesterday. Check that yesterday's calendar shows on the left.
- [ ] **What's in the way?:** right-click a task in triage → What's in the way? (it comes by itself after three days on the list). Try "It's too big" and "It's an ick task".
- [ ] **Ick task, wiped or dripping:** go through one, then change the look in ⚙ → Ick tasks and open another.
- [ ] **Several steps:** write two or three steps, do the first, click Did it, then Keep going. Finish with Whole task done and look at that task in the review.
- [ ] **Look back:** open the diary icon and turn back with ‹ or the left arrow key. Past days open as a diary; days you never reviewed have "Review this day".
- [ ] **Leave halfway** with Esc and open it again: you should be back at the same question.
- [ ] **Tick off in the calendar:** each task in a block has a small box. Click it: done (it asks first if steps are open). Click again: open again.
- [ ] **Ctrl+Z:** pick a task, tick one off, move one into a block, then press Ctrl+Z (not in a text field) a few times: each change comes back, newest first, with a short "Undone: …" note at the bottom. Undoing an added task deletes it in Mindwtr (it's in Mindwtr's trash). Splitting a block can't be undone yet.
- [ ] **Log the past:** hover an event that's over (a meeting too) and click +: pick what you did then, done tasks included. Or drag a task from a block onto it.
- [ ] **AM/PM:** ⚙ → Times → AM/PM: every time in the app switches.
- [ ] **Drag from the left column:** drag a task from the left column onto a work block: it's picked for today and planned in that block. Drag one onto a task in the Today column: it lands there. A plain click still picks it.
- [ ] **Now between events:** when no event is running, a thin blue line with a dot sits above the next event in the calendar. Hover it: how long until it starts.
- [ ] **No star notices:** ticking tasks off with Mindwtr's focus limit full shows no "couldn't be starred" notes any more.
- [ ] **Repeating tasks:** tick off "Opp 38" (or another repeating task Mindwtr refused before). It should go through; in Mindwtr, the next one (in 3 months) should be there. Undo in the strip should bring it back as it was, without a second copy.
- [ ] **Open steps:** tick off a task with unticked checklist steps: Intendwtr asks first.
- [ ] **Focus limit:** with more starred tasks than Mindwtr's limit, "Start my day" / "Update today" should still open the strip; a note says which task couldn't be starred.
- [ ] **Calendar line on the taskbar bar:** the bar's top edge is now a 3-hour clock: left is now, the two ticks are +1 h and +2 h. The event you're in is a bright band from the left; later events are paler bands at their start time. Hover the top edge: the names, time left and next start show up.
- [ ] **No snapping:** drag the strip (floating or on the taskbar) against a screen edge: Windows shouldn't offer to tile it any more.
- [ ] **Time blocks by keyboard** (work blocks still to come today now carry a number badge 1, 2, 3… in the calendar):
    - Click a task in the Today column, then press 2: it goes into block 2 (0 takes it out). ↑/↓ move between tasks. On a task in the left column, a number picks it and puts it in that block.
    - In the add box, type `Write intro >2` and press Enter: it's added to today and to block 2. A chip shows the block first.
    - Press C (not in a text field): the first block gets focus. ↑/↓ to another block, Enter opens a list of today's tasks not in a block. Type to filter, Enter adds and keeps the list open; with no match, Enter adds what you typed as a new task. Esc closes. The + on a block (on hover) opens the same list.
- [ ] **Add at a place:** with three tasks in the Today column, type a task in its add box and press Alt+2: it should land second, the others shifting down. Alt+7 should add it last (like Enter); Alt+Enter always adds it first.
- [ ] **Tray:** close a window with ×. It should disappear but keep running: an Intendwtr icon sits in the tray (click it to bring the app back; right-click it for Quit).
- [ ] **Uncheck:** click Done in the strip (floating or bar). The next task should show at once, with an amber Undo where Done was. Keep the mouse there and click Undo: the task should be back and open in Mindwtr. Click Done again and move the mouse away: Undo should turn back into Done. In triage, click a struck-through task under today's pick: same.
- [ ] **Start with Windows:** quit Intendwtr, run `npm run build`, then `npm start` from the repo folder. In ⚙ Settings, tick "Start with Windows" (it's greyed out under `npm run dev`). After the next sign-in to Windows, Intendwtr should start by itself.
- [ ] **Rename:** double-click a task title (triage list, today's pick or the strip) and type a new name, then press Enter. The new name should show in Mindwtr within a few seconds; Esc cancels instead.
- [ ] **Scoping check:** pick a task without subtasks in triage and click "First step?" under it in the Today column. Type a step and press Enter: it should appear as a checklist item on that task in Mindwtr.
- [ ] **Strip height:** open the strip on a task with no notes: it should be just tall enough for it. Tick through to a task with a checklist or notes, or click Switch: it should grow, then shrink back.
- [ ] **Right-click menu:** right-click a task in triage, today's pick, the strip or the taskbar bar. Try Show in Mindwtr: Mindwtr should open on that task. Also try Mark done, Do now and Rename from the menu.
- [ ] **Mindwtr's sections:** triage should list Review Due, Next Actions and Upcoming as in Mindwtr's Focus view, without the overdue ones (they have their own list). Only Overdue and Today start open; change that in ⚙ Settings → Open when triage starts.

## Dropbox (later, for mobile)
Desktop doesn't need this, because it reads the file from your local Dropbox folder.

- [ ] Go to [dropbox.com/developers/apps](https://www.dropbox.com/developers/apps) and click **Create app**.
- [ ] Choose **Scoped access** and **Full Dropbox** (Mindwtr's file sits outside an app-specific folder), then name the app.
- [ ] In the **Permissions** tab, enable `files.content.read`, `files.content.write` and `files.metadata.read`, then click Submit.
- [ ] Note the **App key** from the Settings tab. Add the redirect URL Claude Code gives you once the mobile app exists.
- [ ] Leave "Allow public clients (PKCE)" allowed, since a phone app can't keep a secret safe.

## Done

- [x] Google Cloud side, done by Claude on 2026-12-20: reused the "My First Project" project (travel-agenda's), added a Desktop client named Intendwtr, and saved its login file where Intendwtr looks for it. The project was already "In production".
- [x] (2026-12-24) In Intendwtr, open ⚙ Settings → Google Calendar → **Connect Google Calendar**, and sign in. If Google warns the app is unverified, click Advanced → continue. Then pick which calendars count.
- [x] (2026-12-24) **Review of the day:** when a day is waiting, the diary icon turns into a blue "Review" button. In step 2, try the switch at the top right (one at a time, or a list). Close the day; the strip then says "Day closed". Tomorrow morning, tasks you kept for tomorrow are at the top of triage. _(You closed 22 December with it.)_
- [x] (2026-12-24) **Views:** four icons next to ⚙ (triage) or in the strip's title bar: main view, calendar view, sidebar view, taskbar view. From each view, each other one is one click away; the current one is highlighted. Calendar view shrinks the window to just the calendar; main view brings it back to its old size. _(You have switched between all of them.)_
- [x] (2026-12-24) **Settings:** open ⚙ with your long calendar list: the panel should scroll. Click anywhere outside it (or press Esc): it should close. _(You said it works.)_
- [x] (2026-12-24) **Calendar sync:** add an event in Google Calendar, then click ↻ next to "Calendar" in triage: it should show up, and the line under the heading should say "updated" with the time. _(You said it works.)_
- [x] (2026-12-24) **Taskbar bar:** click ▁ in the strip's title bar (or ⚙ Settings → Focus strip → Bar on the taskbar). The strip should become one row on the taskbar, about 900 px from the left, with the task name, Done, Skip and ^. Hover it: it opens upward with the details. Move away: it closes. Click ^: it stays open. Drag the ⋮⋮ grip to move it along the taskbar. Click ❐ (title bar, when open) to float it again. _(You have used it, moved it and floated it again.)_
- [x] (2026-12-24) **Time blocks** (needs Google Calendar connected): drag a task from the Today column onto one of your work blocks in the calendar column. The block should list the task, and during that block the strip should show only its tasks. _(You planned 17 tasks into blocks on 23 December.)_
