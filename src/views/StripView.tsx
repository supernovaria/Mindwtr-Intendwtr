// The focus strip: a narrow always-on-top window. The current task big, with
// its notes and checklist; the next tasks only if turned on in settings; the
// calendar's now/next, dimmed; and quick add.
import { useEffect, useRef, useState } from 'react';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useStore } from '../state/store';
import { activePick, blockQueue, isoDate, type BlockQueue } from '../state/logic';
import { formatTime, useCalendar, type CalEvent } from '../calendar/events';
import { hairlineBands, hairlineTooltip, WINDOW_MIN } from '../calendar/hairline';
import { startWindowDrag, switchTo } from '../backend/windows';
import { bridge } from '../backend/transport';
import { CalendarPanel, useCalendarShown, useCalendarSync } from '../components/CalendarPanel';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { QuickAddBox } from '../components/QuickAddBox';
import { okToMarkDone } from '../components/confirmDone';
import { TurnArrow } from '../components/TurnArrow';
import { ViewSwitch } from '../components/ViewSwitch';
import { PlacePickerHost, usePlacing } from '../components/PlacePicker';
import { saveTitle, useTitleEditing } from '../components/TitleField';
import { useKnown } from '../components/useKnown';
import { TaskMeta } from '../components/TaskMeta';
import { SettingsPanel } from '../components/SettingsPanel';
import { taskMenuHandler, useTaskMenuOpen } from '../components/TaskMenu';
import { EditableTitle } from '../components/EditableTitle';
import { LinkedText } from '../components/LinkedText';
import { Markdown } from '../components/Markdown';
import { BarProgress, BarTimer, PomodoroPanel, usePomodoroClock } from '../components/PomodoroTimer';
import { usePomodoro } from '../state/pomodoro';
import { useSettings } from '../state/settings';
import { useReviews } from '../state/review';
import { useIcks, hasFirstStep } from '../state/ick';
import { DiaryButton, openReview, ReviewOffer, useReviewDue } from '../components/DiaryButton';
import { Icon } from '../components/icons';
import { FirstStep } from './TriageView';
import type { Task } from '../types';

const NEXT_SHOWN = 2;
const COLLAPSE_DELAY_MS = 500;

export function StripView() {
  const tasks = useStore((s) => s.tasks);
  const projects = useStore((s) => s.projects);
  const areas = useStore((s) => s.areas);
  const known = useKnown();
  const day = useStore((s) => s.day);
  const complete = useStore((s) => s.complete);
  const reopen = useStore((s) => s.reopen);
  const skip = useStore((s) => s.skip);
  const reorder = useStore((s) => s.reorder);
  const online = useStore((s) => s.connection === 'online');
  const [showAll, setShowAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  useCalendarSync();
  const calendarShown = useCalendarShown();
  const showNext = useSettings((s) => s.showNext);
  const pomodoroOn = useSettings((s) => s.pomodoro);
  const stripMode = useSettings((s) => s.stripMode);
  const updateSettings = useSettings((s) => s.update);
  const toggleChecklistItem = useStore((s) => s.toggleChecklistItem);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const today = isoDate(new Date());
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const events = useCalendar((s) => s.events);
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 30_000); // blocks start and end
    return () => clearInterval(id);
  }, []);

  // Taskbar bar: closed it is one row in the taskbar; hover opens it upward, ^ keeps it open.
  const taskbar = stripMode === 'taskbar';
  const [barHeight, setBarHeight] = useState(48);
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(false);
  const collapseTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (!bridge) return;
    void bridge.placeStrip(stripMode).then((p) => setBarHeight(p.taskbarHeight));
  }, [stripMode]);
  const menuOpen = useTaskMenuOpen();
  const editingTitle = useTitleEditing((s) => s.open > 0);
  const placing = usePlacing((s) => s.placing !== null);
  const expanded = !taskbar || pinned || hovered || adding || settingsOpen || menuOpen || placing || editingTitle;
  const onEnter = () => {
    clearTimeout(collapseTimer.current);
    setHovered(true);
  };
  const onLeave = () => {
    clearTimeout(collapseTimer.current);
    collapseTimer.current = setTimeout(() => setHovered(false), COLLAPSE_DELAY_MS);
  };

  // After Done the next task shows straight away, and the Done button becomes
  // Undo until the mouse moves away from it (so a second click can't finish the next task).
  const [lastDone, setLastDone] = useState<{ id: string; title: string; at?: DOMRect } | null>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  /** `from`: the Done button clicked (the next task can move the buttons; near either spot counts). */
  const markDone = async (task: Task, from?: HTMLElement) => {
    const at = from?.getBoundingClientRect();
    if (!(await okToMarkDone(task))) return;
    setLastDone({ id: task.id, title: task.title, at });
    void complete(task.id);
  };
  const undo = () => {
    if (!lastDone) return;
    setLastDone(null);
    void reopen(lastDone.id);
  };
  useEffect(() => {
    if (!lastDone) return;
    const onMove = (e: MouseEvent) => {
      const spots = [undoRef.current?.getBoundingClientRect(), lastDone.at].filter((r): r is DOMRect => Boolean(r));
      if (!spots.some((r) => nearButton(r, e.clientX, e.clientY))) setLastDone(null);
    };
    const onLeave = () => setLastDone(null);
    window.addEventListener('mousemove', onMove);
    document.documentElement.addEventListener('mouseleave', onLeave);
    return () => {
      window.removeEventListener('mousemove', onMove);
      document.documentElement.removeEventListener('mouseleave', onLeave);
    };
  }, [lastDone]);

  const stripRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useFitWindowHeight(stripRef, bodyRef, contentRef, `${stripMode}-${expanded}`);

  const active = activePick(day.pick, day.done);
  const workBlocks = events.filter((e) => e.takesTasks && !e.allDay).map((e) => ({ id: e.id, start: e.start, end: e.end }));
  const focus = blockQueue(active, day.blocks ?? {}, workBlocks, new Date());
  const due = useReviewDue();
  const icks = useIcks((s) => s.icks);
  // Closed in the review: nothing more to do today, unless you want to.
  const dayClosed = useReviews((s) => Boolean(s.reviews[day.date]?.closedAt)) && !day.resumed;
  const [currentId, ...rest] = dayClosed ? [] : focus.ids;
  const current = currentId ? byId.get(currentId) : undefined;
  // "+1 more" would take as much room as the one task: only fold away two or more.
  const folds = rest.length > NEXT_SHOWN + 1;
  const queue = showAll || !folds ? rest : rest.slice(0, NEXT_SHOWN);
  const total = day.pick.length;
  const now = usePomodoroClock(current?.id);
  const timerGoing = usePomodoro((s) => s.timer.status !== 'idle');

  const doNow = (id: string) => {
    setSwitching(false);
    void reorder([id, ...day.pick.filter((x) => x !== id)]);
  };
  const listOpen = (showNext || switching) && rest.length > 0;
  const onDragEnd = (event: DragEndEvent) => {
    const { active: a, over } = event;
    if (!over || a.id === over.id) return;
    void reorder(arrayMove(day.pick, day.pick.indexOf(String(a.id)), day.pick.indexOf(String(over.id))));
  };

  // Done, or Undo in its place right after Done.
  const doneButton = (task: Task | undefined) =>
    lastDone ? (
      <button ref={undoRef} className="btn btn-undo" onClick={undo} title={`Undo: mark "${lastDone.title}" not done`}><TurnArrow back /> Undo</button>
    ) : task ? (
      <button className="btn btn-primary btn-done" disabled={!online} onClick={(e) => markDone(task, e.currentTarget)} title="Done" aria-label="Done">✓</button>
    ) : null;
  const skipButton = (task: Task) => (
    <button className="btn btn-muted btn-skip" onClick={() => void skip(task.id, focus.ids)} disabled={!online || rest.length === 0} title="Skip: move down one, passing over tasks you already skipped" aria-label="Skip">
      <TurnArrow />
    </button>
  );
  const switchButton = !showNext && rest.length > 0 && (
    <button className="btn btn-muted" aria-expanded={switching} onClick={() => setSwitching(!switching)} title="Pick another task to do now, or reorder">
      Switch
    </button>
  );

  return (
    <div className={`strip card${taskbar ? ' taskbar-mode' : ''}${expanded ? ' expanded' : ''}`} ref={stripRef} onMouseEnter={taskbar ? onEnter : undefined} onMouseLeave={taskbar ? onLeave : undefined}>
      {expanded && (
        <>
          <div className="titlebar" onPointerDown={startWindowDrag}>
            <span className="titlebar-title">
              Today <span className="muted">{day.done.length}/{total}</span>
            </span>
            <span className="titlebar-spacer" />
            <button className={`icon-button timer-toggle${timerGoing ? ' going' : ''}`} title={pomodoroOn ? 'Hide the Pomodoro timer' : 'Pomodoro timer'} aria-label="Pomodoro timer" aria-expanded={pomodoroOn} onClick={() => updateSettings({ pomodoro: !pomodoroOn })}>⏱&#xFE0E;</button>
            <button className="icon-button" title="Quick add" aria-label="Quick add" aria-expanded={adding} onClick={() => setAdding(!adding)}>＋</button>
            <ViewSwitch current={taskbar ? 'taskbar' : 'sidebar'} />
            <span className="header-divider" aria-hidden />
            <DiaryButton small />
            <button className="icon-button settings-toggle" title="Settings" aria-label="Settings" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}>⚙</button>
          </div>
          <ConnectionBanner />
          <div className="strip-body" ref={bodyRef}>
            <div className="strip-content" ref={contentRef}>
              {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} />}
              {adding && <QuickAddBox compact autoFocus placeholder="Add for today…" />}
              <PlacePickerHost inline />
              {due && (current || due !== day.date) && <ReviewOffer due={due} />}
              {current ? (
                <div className="now-card" onContextMenu={taskMenuHandler(current.id, { onDone: () => markDone(current) })}>
                  <BlockLine queue={focus} title={(id) => events.find((e) => e.id === id)?.title ?? 'Work block'} />
                  {!taskbar && showNext && rest.length > 0 && <span className="now-label">Now</span>}
                  {!taskbar && <EditableTitle as="p" className="now-title" value={current.title} task={current} disabled={!online} />}
                  <TaskMeta task={current} projects={projects} areas={areas} today={today} />
                  {hasFirstStep(icks[current.id]) && <FirstStep id={current.id} />}
                  <TaskDetails task={current} canEdit={online} onToggle={(itemId) => void toggleChecklistItem(current.id, itemId)} />
                  {taskbar ? (
                    switchButton && <div className="now-actions">{switchButton}</div>
                  ) : (
                    <div className="now-actions">
                      {doneButton(current)}
                      {skipButton(current)}
                      {switchButton}
                    </div>
                  )}
                </div>
              ) : (
                <div className="now-card empty">
                  {dayClosed || total > 0 ? (
                    <p className="now-title all-done"><Icon name={dayClosed ? 'diary' : 'check'} size={18} /> {dayClosed ? 'Day closed' : 'All done for today'}</p>
                  ) : (
                    <p className="now-title muted">Nothing picked yet.</p>
                  )}
                  <div className="now-actions">
                    {!taskbar && doneButton(undefined)}
                    {!dayClosed && due === day.date && <button className="btn btn-primary" onClick={() => openReview(due)}>Review the day</button>}
                    {dayClosed && active.length > 0 ? (
                      <button className="btn btn-muted" onClick={() => useStore.getState().patchDay({ resumed: true })}>Keep going</button>
                    ) : (
                      <button className="btn btn-muted" onClick={() => { if (dayClosed) useStore.getState().patchDay({ resumed: true }); void switchTo('triage'); }}>Pick more tasks</button>
                    )}
                  </div>
                </div>
              )}
              {pomodoroOn && <PomodoroPanel now={now} taskId={current?.id} />}
              {listOpen && (
                <div className="next-list">
                  <span className="section-label">{showNext ? 'Next' : 'Switch to'}</span>
                  <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
                    <SortableContext items={queue} strategy={verticalListSortingStrategy}>
                      {queue.map((id) => (
                        <NextItem
                          key={id}
                          id={id}
                          title={byId.get(id)?.title ?? '(not found in Mindwtr)'}
                          task={byId.get(id)}
                          canRename={online && byId.has(id)}
                          onDoNow={() => doNow(id)}
                          onContextMenu={taskMenuHandler(id)}
                        />
                      ))}
                    </SortableContext>
                  </DndContext>
                  {folds && (
                    <button className="link-button" onClick={() => setShowAll(!showAll)}>
                      {showAll ? 'Show less' : `+${rest.length - NEXT_SHOWN} more`}
                    </button>
                  )}
                </div>
              )}
              {calendarShown && (
                <div className="strip-cal">
                  <span className="section-label">Calendar</span>
                  <CalendarPanel compact />
                </div>
              )}
            </div>
          </div>
        </>
      )}
      {taskbar && (
        <div className="bar-row" style={{ height: barHeight }} onPointerDown={startWindowDrag} onContextMenu={current ? taskMenuHandler(current.id, { onDone: () => markDone(current) }) : undefined}>
          {calendarShown && <CalendarHairline events={events} />}
          <span className="bar-grip" title="Drag to move along the taskbar" aria-hidden>⋮⋮</span>
          {current ? (
            <EditableTitle className="bar-title" value={current.title} disabled={!online} onSave={(text) => saveTitle(text, current, known, false)} />
          ) : (
            <span className="bar-title muted">{dayClosed ? 'Day closed' : total > 0 ? 'All done for today' : 'Nothing picked yet'}</span>
          )}
          <BarTimer now={now} taskId={current?.id} />
          {doneButton(current)}
          {current && skipButton(current)}
          <DiaryButton onlyWhenDue />
          <button
            className={`icon-button bar-pin${pinned ? ' on' : ''}`}
            aria-pressed={pinned}
            title={pinned ? 'Close the details' : 'Keep the details open'}
            aria-label={pinned ? 'Close the details' : 'Keep the details open'}
            onClick={() => setPinned(!pinned)}
          >
            {pinned ? '⌄' : '⌃'}
          </button>
          <BarProgress now={now} />
        </div>
      )}
    </div>
  );
}

/**
 * Desktop: the strip window is exactly as tall as its content (up to the
 * screen, then the body scrolls). The main process sets the height.
 */
function useFitWindowHeight(
  strip: React.RefObject<HTMLDivElement | null>,
  body: React.RefObject<HTMLDivElement | null>,
  content: React.RefObject<HTMLDivElement | null>,
  layoutKey: string,
) {
  useEffect(() => {
    if (!bridge) return;
    const s = strip.current;
    if (!s) return;
    const b = body.current;
    const c = content.current;
    let last = 0;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let needed = s.offsetHeight;
        if (b && c) {
          const style = getComputedStyle(b);
          const bodyNeeds = c.offsetHeight + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
          needed = s.offsetHeight - b.offsetHeight + bodyNeeds;
        }
        needed = Math.ceil(needed);
        if (Math.abs(needed - last) < 2) return;
        last = needed;
        bridge?.fitHeight(needed);
      });
    };
    const observer = new ResizeObserver(measure);
    if (c) observer.observe(c);
    for (const child of Array.from(s.children)) observer.observe(child);
    measure();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [strip, body, content, layoutKey]);
}

/** Time blocks: which block the strip is working through. */
function BlockLine({ queue, title }: { queue: BlockQueue; title: (id: string) => string }) {
  if (queue.mode === 'block' && queue.block) return <span className="block-line">{title(queue.block.id)} · until {formatTime(queue.block.end)}</span>;
  if (queue.mode === 'next' && queue.block) return <span className="block-line">Up next at {formatTime(queue.block.start)}: {title(queue.block.id)}</span>;
  if (queue.mode === 'free') return <span className="block-line">Outside your work blocks</span>;
  return null;
}

function estimateLabel(estimate: Task['timeEstimate']): string | null {
  if (!estimate) return null;
  const minutes = estimate.startsWith('custom:') ? Number(estimate.slice(7)) : null;
  const value = minutes ?? estimate;
  if (typeof value === 'number') return value >= 60 ? `${Math.round((value / 60) * 10) / 10} h` : `${value} min`;
  return value.replace('min', ' min').replace('hr', ' h');
}

/** The current task's notes, checklist (Mindwtr's subtasks), estimate and place. */
function TaskDetails({ task, canEdit, onToggle }: { task: Task; canEdit: boolean; onToggle: (itemId: string) => void }) {
  const checklist = task.checklist ?? [];
  const estimate = estimateLabel(task.timeEstimate);
  const description = task.description?.trim();
  if (!checklist.length && !description && !estimate && !task.location) return null;
  return (
    <div className="task-details">
      {(estimate || task.location) && (
        <span className="task-facts">
          {estimate && <span>⏱ {estimate}</span>}
          {task.location && <span>📍 {task.location}</span>}
        </span>
      )}
      {checklist.length > 0 && (
        <div className="checklist">
          {checklist.map((item) => (
            <label key={item.id} className={`checklist-item${item.isCompleted ? ' done' : ''}`} data-subtask={item.title}>
              <input type="checkbox" checked={item.isCompleted} disabled={!canEdit} onChange={() => onToggle(item.id)} />
              {/* Selecting the text to copy it doesn't tick the box. */}
              <span className="checklist-text" onClick={(e) => { if (hasSelection()) e.preventDefault(); }}>
                <LinkedText text={item.title} />
              </span>
            </label>
          ))}
        </div>
      )}
      {description && <Markdown className="task-description" text={description} />}
    </div>
  );
}

function NextItem({ id, title, task, canRename, onDoNow, onContextMenu }: {
  id: string; title: string; task?: Task; canRename: boolean; onDoNow: () => void; onContextMenu: React.MouseEventHandler<HTMLElement>;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      className={`next-item${isDragging ? ' dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onContextMenu={onContextMenu}
    >
      <span className="grip" aria-hidden>⋮⋮</span>
      <EditableTitle className="next-title" value={title} task={task} disabled={!canRename} />
      <button className="icon-button small" title="Do this now" aria-label="Do this now" onPointerDown={(e) => e.stopPropagation()} onClick={onDoNow}>↑</button>
    </div>
  );
}

function hasSelection(): boolean {
  return (window.getSelection()?.toString() ?? '').length > 0;
}

/** Inside the area twice the button's size, centred on it. */
function nearButton(r: DOMRect, x: number, y: number): boolean {
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  return Math.abs(x - cx) <= r.width && Math.abs(y - cy) <= r.height;
}

/**
 * The bar's calendar clock along its top edge: now on the left, three hours
 * ahead on the right, ticks at +1 h and +2 h. Events are bands at their real
 * length; they slide left as time passes. Names and times on hover.
 */
function CalendarHairline({ events }: { events: CalEvent[] }) {
  const now = new Date(); // the strip re-renders every 30 s
  const bands = hairlineBands(events, now);
  const ticks = Array.from({ length: WINDOW_MIN / 60 - 1 }, (_, i) => ((i + 1) * 60 * 100) / WINDOW_MIN);
  return (
    <div className="hairline" title={hairlineTooltip(events, now, formatTime)} aria-hidden>
      <span className="hairline-track" />
      {ticks.map((left) => (
        <span key={left} className="hairline-tick" style={{ left: `${left}%` }} />
      ))}
      {bands.map((b) => (
        <span
          key={b.id}
          className={`hairline-band${b.current ? ' current' : ''}${b.runsOff ? ' runs-off' : ''}`}
          style={{ left: `${b.left}%`, width: `${b.width}%`, ['--band' as string]: b.color ?? 'var(--primary)' }}
        />
      ))}
    </div>
  );
}
