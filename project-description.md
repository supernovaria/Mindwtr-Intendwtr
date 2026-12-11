# Daily focus layer for Mindwtr

Dec 11, 2026

## Why

A desktop app that sits on top of Mindwtr and turns a long, ever-rolling task list into a few tasks picked for today, shown one at a time.

- **The problem.** The Today/Next list in Mindwtr is too long. Most tasks have no real deadline, so start dates get pushed to tomorrow or next week for momentary relief, and the same wall of tasks shows up again.
- **What already works.** Picking a handful of tasks each morning and working from that short list. This has been done on paper for years. Paper goes stale, is hard to add to on the go, and isn't on screen while working.
- **The idea.** Keep Mindwtr as the single place tasks live. Add a daily ritual on top: pick a few tasks in the morning, see only the current one while working, and see today's calendar alongside.
- **The rule for dates.** In Mindwtr, a start date means "available from," not "I'll do it that day." Due dates are only for real deadlines. The daily pick in this app is what decides what actually happens today.

## Scope

V1 is desktop only. Build it small, use it for a week or two, then decide what comes next.

| Version | Includes |
| --- | --- |
| V1 (desktop) | Morning triage, ordered daily pick, focus strip, quick add back to Mindwtr, today's calendar events, editing work blocks (move, rename, split) |
| V2 | Scoping check with subtask breakdown, assigning tasks to calendar time blocks |
| Later | Own mobile version, only if Mindwtr mobile filtered by the today tag isn't enough (data via Dropbox) |

One possible exception: the scoping check is small and could slip into V1 if it's cheap to add. It's not required for V1.

## Features (V1)

The app has two layouts: a full-screen triage view for the morning and a narrow focus strip that can be pinned to the side or bottom of the screen while working.

### 1. Morning triage (full screen)

1. Opens with "What do you want to do today?"
2. Shows tasks due today first. Below that, a collapsible "Due this week" section.
3. Free browsing of all other tasks (by area and project, as in Mindwtr).
4. Shows today's calendar events alongside, so the pick fits the time actually available.
5. Select a few tasks and put them in order (drag to reorder).
6. Before finishing, asks "Anything else you want to add?" New tasks can be typed in here.

### 2. Focus strip (narrow, pinnable)

- Shows the current task prominently, with the next one or two below it.
- Check off the current task, and the next one moves up automatically.
- Reorder, skip, or swap a task at any time.
- Shows the current calendar event and the next few for today.
- Can switch back to full-screen triage at any time, for example to pick more tasks mid-day.

### 3. Quick add

- Available in both layouts.
- New tasks are written to Mindwtr straight away, with today as the start date.
- Added to today's pick in the same step.

### 4. Sync with Mindwtr

- Mindwtr stays the single source of truth. Ticking off a task in this app completes it in Mindwtr. Tasks are never tracked in two places.
- Skipped or unfinished tasks are left alone. The app does not reschedule them.&#32;

### Today's pick, visible in Mindwtr

- The whole pick gets one tag, `today`, so it can be filtered in Mindwtr mobile with `tag:today`. The tag is never date-specific.
- At morning triage, the app first removes `today` from all tasks, then tags the new pick.
- Mindwtr's focus flag marks only what's up now: the current task plus the next ones, up to Mindwtr's focus limit. The flag moves along as tasks are checked off.

### Repeatedly skipped tasks

- The app keeps its own count of how often each task was picked but not done. Nothing is written to Mindwtr for this.
- No visible counter below 3. From 3 on, morning triage asks: "Still want this, or move it to someday?" It's a triage prompt, not a scoreboard.

### 5. Calendar (Google Calendar)

- Read today's events from all calendars chosen in settings.
- Edit work blocks without leaving the app: move (change start/end), rename, and split one block into two.
- For repeating events, edits apply to that single occurrence by default.

### V2 ideas, for reference

- **Scoping check.** At the end of triage, ask for each picked task: "Do you know the first step?" If not, break it into subtasks there, which are saved to Mindwtr.
- **Time blocks.** Assign picked tasks to calendar work blocks (e.g. three tasks in the 9:00 block, one in the 14:00 block). The focus strip then shows the tasks for the block that's running. The task list could also be written into the event's description, so it shows up in Google Calendar on any device.

## Principles and constraints

These are product rules for whoever builds it. Implementation details are left to Claude Code.

- **Never lose Mindwtr data.** Mindwtr stores its data as a JSON file in Dropbox, and the Mindwtr desktop and mobile apps write to it too. Before writing, re-read the file. Change only the tasks being touched, never rewrite unrelated data, and keep a backup before the first write of each session. Check how Mindwtr itself handles sync and conflicts, and follow its approach.
- **No duplicate bookkeeping.** Anything done in this app is reflected in Mindwtr right away, and changes made in Mindwtr show up here without restarting.
- **No silent rescheduling.** The app never moves dates on its own.
- **Low friction.** Adding a task or checking one off takes one or two actions. The focus strip stays readable at a narrow width.
- **Today's pick lives in this app.** It doesn't need to be stored as dates in Mindwtr.
- **A previous Mindwtr add-on exists.** Reuse its approach to reading and writing the JSON where it makes sense.

## Open questions

- How does Mindwtr handle two devices or apps changing the JSON at the same time? This decides how carefully the app must write.
- Should today's pick carry over to the next morning, or start empty each day?
  - Empty each day
- Which calendars count: work blocks only, or all of them?
  - defineable in the app settings
- What form should the desktop app take: a small native-feeling app, or a local web page in a narrow browser window? Claude Code can propose this.
  - leaning towards native one, but I don't know the pro's and con's of either option