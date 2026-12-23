// Morning triage, full screen: candidates on the left (overdue, today and the
// other sections, then everything by area and project), today's ordered pick in the
// middle, today's calendar on the right.
import React, { useEffect, useMemo, useState } from 'react';
import { DndContext, DragOverlay, PointerSensor, KeyboardSensor, closestCenter, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useStore } from '../state/store';
import { calendarOrder, isAvailable, isoDate, planningDay } from '../state/logic';
import { SECTION_TITLES, triageSections, type SectionKey } from '../state/sections';
import { useSettings, type Settings } from '../state/settings';
import type { Area, Project, Task } from '../types';
import { QuickAddBox } from '../components/QuickAddBox';
import { CalendarPanel, useCalendarShown, useCalendarSync, useTick } from '../components/CalendarPanel';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { isPlaceKey, openPlaces } from '../components/PlacePicker';
import { PlaceButton, TaskMeta } from '../components/TaskMeta';
import { switchTo } from '../backend/windows';
import { WeatherBadge } from '../components/Weather';
import { taskMenuHandler } from '../components/TaskMenu';
import { EditableTitle } from '../components/EditableTitle';
import { formatTime, useCalendar } from '../calendar/events';
import { moveFocus, numberKey, numberedBlocks } from '../calendar/blockKeys';
import { useCalendarOrder } from '../calendar/order';
import { say } from '../state/notice';
import { useBlockTaskListWriter } from '../calendar/blockWriter';
import { SettingsPanel } from '../components/SettingsPanel';
import { ViewSwitch } from '../components/ViewSwitch';
import { bridge } from '../backend/transport';
import { LinkedText } from '../components/LinkedText';
import { withoutRecording } from '../state/undo';
import { handedOver, useReviews } from '../state/review';
import { hasFirstStep, useIcks } from '../state/ick';
import { useOverlay } from '../state/overlay';
import { whenLabel } from '../state/dayNames';
import { DiaryButton, useReviewDue } from '../components/DiaryButton';
import { Icon } from '../components/icons';
import { openFirstStep } from './IckView';

/** Drop target: the Today column's free space (adds a dragged task at the end). */
const PICK_END = 'pick-end';

const BROWSE_STATUSES = new Set(['next', 'inbox', 'waiting']);
const SECTION_ORDER: SectionKey[] = ['overdue', 'today', 'reviewDue', 'next', 'upcoming'];

// The pointer's target first (a work block, a task in Today), else the nearest
// sortable item. The Today column's free space only counts for tasks dragged in
// from the left column, and only when nothing more specific is under the pointer.
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  const specific = hits.filter((h) => h.id !== PICK_END);
  if (specific.length) return specific;
  const fromLeft = String(args.active.id).startsWith('cand:');
  if (fromLeft) return hits;
  return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((c) => c.id !== PICK_END) });
};

/** The order wanted by dragging `moved`, kept to the calendar's: nothing goes before what is planned earlier. Says so when that held `moved` back. */
function inCalendarOrder(wanted: string[], moved: string): string[] {
  const { day, tasks } = useStore.getState();
  const { events } = useCalendar.getState();
  const allowed = calendarOrder(wanted, day.done, day.blocks ?? {}, events, new Date());
  const block = events.find((e) => e.id === day.blocks?.[moved]);
  if (block && allowed.indexOf(moved) !== wanted.indexOf(moved)) {
    say(`Kept in calendar order: “${tasks.find((t) => t.id === moved)?.title ?? 'This task'}” is planned for ${formatTime(block.start)}`);
  }
  return allowed;
}

export function TriageView() {
  useBlockTaskListWriter();
  useCalendarOrder();
  const assignBlock = useStore((s) => s.assignBlock);
  const reorderPick = useStore((s) => s.reorder);
  const [dragging, setDragging] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  // One drag context for the grid: reorder today's pick, drop a task on a work block, or drag a block's task out again.
  const onDragEnd = ({ active: a, over }: DragEndEvent) => {
    setDragging(null);
    const activeId = String(a.id);
    const overId = over ? String(over.id) : null;
    // From the left column: into a work block, or into today's list at that place.
    const candidate = (a.data.current as { taskId?: string } | undefined)?.taskId;
    if (activeId.startsWith('cand:') && candidate) {
      if (!overId) return;
      if (overId.startsWith('block:')) return useStore.getState().planInBlock(candidate, overId.slice(6));
      const s = useStore.getState();
      if (overId === PICK_END) {
        if (!s.day.pick.includes(candidate)) s.togglePick(candidate);
        return;
      }
      // Into Today at a place: one change for undo, not "picked" and then "moved".
      const rest = s.day.pick.filter((x) => x !== candidate);
      const at = rest.indexOf(overId);
      if (at < 0) return;
      if (!s.day.pick.includes(candidate)) {
        s.togglePick(candidate);
        void withoutRecording(() => reorderPick(inCalendarOrder([...rest.slice(0, at), candidate, ...rest.slice(at)], candidate)));
      } else {
        const allowed = inCalendarOrder([...rest.slice(0, at), candidate, ...rest.slice(at)], candidate);
        if (allowed.join() !== s.day.pick.join()) void reorderPick(allowed);
      }
      return;
    }
    const fromBlock = activeId.startsWith('chip:');
    const taskId = fromBlock ? activeId.slice(5) : activeId;
    if (overId?.startsWith('block:')) return assignBlock(taskId, overId.slice(6));
    if (fromBlock) return assignBlock(taskId, null);
    if (!overId || activeId === overId) return;
    const pick = useStore.getState().day.pick;
    const from = pick.indexOf(activeId);
    const to = pick.indexOf(overId);
    if (from < 0 || to < 0) return;
    const allowed = inCalendarOrder(arrayMove(pick, from, to), activeId);
    if (allowed.join() !== pick.join()) void reorderPick(allowed);
  };
  useCalendarSync();
  const calendarShown = useCalendarShown();
  // C (outside a text field): jump to the first work block, to fill it by keyboard.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'c' || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const first = document.querySelector<HTMLElement>('[data-block-num]');
      if (!first) return;
      e.preventDefault();
      first.focus();
      first.scrollIntoView({ block: 'nearest' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const calendarOnly = useSettings((s) => s.triageView === 'calendar') && calendarShown;
  const tasks = useStore((s) => s.tasks);
  const projects = useStore((s) => s.projects);
  const areas = useStore((s) => s.areas);
  const day = useStore((s) => s.day);
  const reviews = useReviews((s) => s.reviews);
  const days = useReviews((s) => s.days);
  const icks = useIcks((s) => s.icks);
  const due = useReviewDue();
  const overlay = useOverlay((s) => s.overlay !== null);
  // Calendar view: the window shrinks to the calendar's width, and grows back after
  // (or while a full-window screen is open).
  useEffect(() => {
    bridge?.compactTriage(calendarOnly && !overlay);
  }, [calendarOnly, overlay]);
  const togglePick = useStore((s) => s.togglePick);
  // Which sections start open is a setting; folding one here lasts until the next restart.
  const openByDefault = useSettings((s) => s.triageOpen);
  const [open, setOpen] = useState(openByDefault);
  useEffect(() => setOpen(openByDefault), [openByDefault]);
  const [query, setQuery] = useState('');

  const today = isoDate(new Date());
  const picked = useMemo(() => new Set(day.pick), [day.pick]);
  const visible = useMemo(() => tasks.filter((t) => t.status !== 'reference'), [tasks]);

  // Overdue, then Mindwtr's Focus sections.
  const sections = useMemo(() => triageSections(tasks, projects), [tasks, projects]);
  const starred = visible.filter((t) => t.isFocusedToday);
  starred.sort((a, b) => (a.focusOrder ?? 99) - (b.focusOrder ?? 99));
  // Kept for today in the last review, and ick tasks planned for today.
  const handed = useMemo(() => handedOver(reviews, days, day.date), [reviews, days, day.date]);
  const forToday = visible.filter((t) => !picked.has(t.id) && (handed?.ids.includes(t.id) || (icks[t.id]?.when && planningDay(new Date(icks[t.id].when!)) === day.date)));

  const q = query.trim().toLowerCase();
  const browse = visible.filter(
    (t) => BROWSE_STATUSES.has(t.status) && isAvailable(t, today) && (!q || t.title.toLowerCase().includes(q)),
  );

  const row = (t: Task) => (
    <CandidateRow key={t.id} task={t} picked={picked.has(t.id)} onToggle={() => togglePick(t.id)} projects={projects} areas={areas} today={today} />
  );

  return (
    <div className="triage">
      <header className={`triage-header${calendarOnly ? ' compact' : ''}`}>
        <div className="header-left">
          {!calendarOnly && (
        <div>
          <h1>What do you want to do today?</h1>
          <p className="header-sub">
            <span className="muted">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
            <WeatherBadge />
          </p>
        </div>
          )}
        </div>
        <div className="header-actions">
          <ViewSwitch current={calendarOnly ? 'calendar' : 'main'} />
          <span className="header-divider" aria-hidden />
          <DiaryButton />
          <button className="icon-button settings-toggle" title="Settings" aria-label="Settings" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}>⚙</button>
          {settingsOpen && (
            <div className="settings-popover">
              <SettingsPanel onClose={() => setSettingsOpen(false)} />
            </div>
          )}
        </div>
      </header>
      <ConnectionBanner />
      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={({ active: a }) => setDragging((a.data.current as { taskId?: string } | undefined)?.taskId ?? String(a.id).replace(/^chip:/, ''))}
        onDragCancel={() => setDragging(null)}
        onDragEnd={onDragEnd}
      >
      <div className={`triage-grid${calendarShown ? '' : ' no-calendar'}${calendarOnly ? ' calendar-only' : ''}`}>
        <section className="column candidates" aria-label="Tasks to choose from">
          {forToday.length > 0 && (
            <div className="group">
              <h2>For today <span className="count">{forToday.length}</span></h2>
              {forToday.map(row)}
            </div>
          )}
          {starred.length > 0 && (
            <div className="group">
              <h2>Starred in Mindwtr <span className="count">{starred.length}</span></h2>
              {starred.map(row)}
            </div>
          )}
          {SECTION_ORDER.filter((key) => key !== 'overdue' || sections.overdue.length > 0).map((key) => (
            <div className="group" key={key}>
              <button className="group-toggle" aria-expanded={open[key]} onClick={() => setOpen((o) => ({ ...o, [key]: !o[key] }))}>
                <span className="disclosure-caret">▶</span> {SECTION_TITLES[key]} {sections[key].length > 0 && <span className="count">{sections[key].length}</span>}
              </button>
              {open[key] && (sections[key].length ? sections[key].map(row) : <p className="muted small empty">Nothing here.</p>)}
            </div>
          ))}
          <div className="group">
            <div className="browse-head">
              <h2>All tasks</h2>
              <input className="text-input search" placeholder="Filter…" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <BrowseTree tasks={browse} projects={projects} areas={areas} renderRow={row} forceOpen={Boolean(q)} />
          </div>
        </section>
        <PickColumn />
        {calendarShown && (
          <section className="column calendar-column" aria-label="Today's calendar">
            <CalendarPanel editable />
          </section>
        )}
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging && <div className="drag-card">{tasks.find((t) => t.id === dragging)?.title ?? ''}</div>}
      </DragOverlay>
      </DndContext>
    </div>
  );
}

/** A task title you can rename by double-clicking it (saved to Mindwtr). */
function TaskTitle({ task }: { task: Task }) {
  const online = useStore((s) => s.connection === 'online');
  return <EditableTitle className="task-title" value={task.title} task={task} disabled={!online} />;
}

function CandidateRow({ task, picked, onToggle, projects, areas, today }: {
  task: Task; picked: boolean; onToggle: () => void; projects: Project[]; areas: Area[]; today: string;
}) {
  const pending = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  // Draggable into today's list or straight onto a work block. A task can be listed
  // in more than one section, so the drag id is per row; the task id rides along.
  const dragId = React.useId();
  const { setNodeRef, listeners, isDragging } = useDraggable({ id: `cand:${dragId}`, data: { taskId: task.id } });
  // A click on the title waits a moment, so a double-click (rename) doesn't also pick or unpick.
  const onClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    clearTimeout(pending.current);
    if ((e.target as HTMLElement).closest('.task-title')) {
      if (e.detail > 1) return;
      pending.current = setTimeout(onToggle, 250);
    } else {
      onToggle();
    }
  };
  return (
    <div
      ref={setNodeRef}
      className={`candidate${picked ? ' picked' : ''}${isDragging ? ' dragging' : ''}`}
      role="button"
      tabIndex={0}
      aria-pressed={picked}
      data-task={task.id}
      onPointerDown={listeners?.onPointerDown as React.PointerEventHandler<HTMLDivElement> | undefined}
      onClick={onClick}
      onContextMenu={taskMenuHandler(task.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggle();
          return;
        }
        if (isPlaceKey(e)) {
          e.preventDefault();
          openPlaces(task.id, e.currentTarget);
          return;
        }
        // 1–9: pick it for today and put it in that work block.
        const n = numberKey(e);
        if (n) {
          const block = numberedBlocks(useCalendar.getState().events)[n - 1];
          if (block) {
            e.preventDefault();
            useStore.getState().planInBlock(task.id, block.id);
          }
        }
      }}
    >
      <span className="pick-mark" aria-hidden>{picked ? '✓' : '+'}</span>
      <span className="candidate-body">
        <TaskTitle task={task} />
        <TaskMeta task={task} projects={projects} areas={areas} today={today} />
      </span>
      <PlaceButton task={task} />
    </div>
  );
}

function BrowseTree({ tasks, projects, areas, renderRow, forceOpen }: {
  tasks: Task[]; projects: Project[]; areas: Area[]; renderRow: (t: Task) => React.ReactElement; forceOpen: boolean;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const areaOf = (t: Task) => (t.projectId ? projectById.get(t.projectId)?.areaId : undefined) ?? t.areaId ?? '';
  const groups = [...areas.map((a) => ({ id: a.id, name: a.name, color: a.color })), { id: '', name: 'No area', color: undefined }];

  return (
    <div className="tree">
      {groups.map((area) => {
        const inArea = tasks.filter((t) => areaOf(t) === area.id);
        if (!inArea.length) return null;
        const key = `a:${area.id}`;
        const isOpen = forceOpen || (open[key] ?? false);
        const byProject = new Map<string, Task[]>();
        for (const t of inArea) {
          const k = t.projectId && projectById.has(t.projectId) ? t.projectId : '';
          byProject.set(k, [...(byProject.get(k) ?? []), t]);
        }
        const projectIds = [...byProject.keys()].sort((a, b) =>
          a === '' ? 1 : b === '' ? -1 : (projectById.get(a)?.order ?? 0) - (projectById.get(b)?.order ?? 0),
        );
        return (
          <div key={key} className="tree-area">
            <button className="group-toggle" aria-expanded={isOpen} onClick={() => setOpen({ ...open, [key]: !isOpen })}>
              <span className="disclosure-caret">▶</span>
              {area.color && <span className="dot" style={{ background: area.color }} />}
              {area.name} <span className="count">{inArea.length}</span>
            </button>
            {isOpen &&
              projectIds.map((pid) => {
                const list = byProject.get(pid) ?? [];
                const pkey = `p:${area.id}:${pid}`;
                const pOpen = forceOpen || (open[pkey] ?? true);
                return (
                  <div key={pkey} className="tree-project">
                    <button className="group-toggle sub" aria-expanded={pOpen} onClick={() => setOpen({ ...open, [pkey]: !pOpen })}>
                      <span className="disclosure-caret">▶</span>
                      {pid ? projectById.get(pid)?.title : 'Loose tasks'} <span className="count">{list.length}</span>
                    </button>
                    {pOpen && list.map(renderRow)}
                  </div>
                );
              })}
          </div>
        );
      })}
    </div>
  );
}

function PickColumn() {
  const tasks = useStore((s) => s.tasks);
  const projects = useStore((s) => s.projects);
  const areas = useStore((s) => s.areas);
  const day = useStore((s) => s.day);
  const reorder = useStore((s) => s.reorder);
  const removeFromPick = useStore((s) => s.removeFromPick);
  const reopen = useStore((s) => s.reopen);
  const startDay = useStore((s) => s.startDay);
  const busy = useStore((s) => s.busy);
  const online = useStore((s) => s.connection === 'online');
  const events = useCalendar((s) => s.events);
  useTick(60_000); // blocks end
  const today = isoDate(new Date());
  const icks = useIcks((s) => s.icks);
  const line = useReviews((s) => handedOver(s.reviews, s.days, day.date)?.line);
  const { setNodeRef: dropRef, isOver: dropOver } = useDroppable({ id: PICK_END });
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const done = new Set(day.done);
  const active = day.pick.filter((id) => !done.has(id));
  const numbered = numberedBlocks(events);
  const calendarShown = useCalendarShown();
  const update = useSettings((s) => s.update);
  const saved = useSettings((s) => s.onCalendar);
  const onCalendar = calendarShown ? saved : 'show';
  const blockOf = (id: string) => events.find((e) => e.id === day.blocks?.[id]);
  // A block that is over frees its tasks (as in the strip): they need a new time.
  const now = new Date();
  const scheduled = new Set(active.filter((id) => (blockOf(id)?.end ?? now) > now));
  const shown = onCalendar === 'hide' ? active.filter((id) => !scheduled.has(id)) : active;
  const blockLabel = (id: string) => {
    const event = blockOf(id);
    if (!event) return null;
    const num = numbered.indexOf(event) + 1;
    return `${event.end <= now ? 'was ' : ''}${num ? `${num} · ` : ''}${formatTime(event.start)} ${event.title}`;
  };

  // Always go on to the strip: anything Mindwtr didn't take (a star past the
  // focus limit, a write that failed) shows as a notice and is retried later.
  const start = async () => {
    await startDay();
    void switchTo('strip');
  };

  return (
    <section className={`column pick-column${dropOver ? ' drop-over' : ''}`} aria-label="Today's pick" ref={dropRef}>
      {line && !day.lineSeen && (
        <p className="line-to-self">
          <span>{line}</span>
          <button className="icon-button small" title="Put away" aria-label="Put away" onClick={() => useStore.getState().patchDay({ lineSeen: true })}><Icon name="close" size={13} /></button>
        </p>
      )}
      <div className="pick-head">
        <h2>Today <span className="count">{onCalendar === 'show' ? active.length : `${active.length - scheduled.size} to schedule`}</span></h2>
        {calendarShown && <OnCalendarButton state={onCalendar} onChange={(next) => update({ onCalendar: next })} />}
      </div>
      {day.pick.length === 0 && <p className="muted small empty">Click tasks on the left to pick them. Drag to put them in order.</p>}
        <SortableContext items={shown} strategy={verticalListSortingStrategy}>
          <ol className="pick-list">
            {shown.map((id) => {
              const task = byId.get(id);
              return (
                <SortablePick key={id} id={id} index={active.indexOf(id)} dim={onCalendar === 'dim' && scheduled.has(id)}>
                  <span className="pick-body" onContextMenu={taskMenuHandler(id)}>
                    {task ? <TaskTitle task={task} /> : <span className="task-title">(not found in Mindwtr)</span>}
                    {task && <TaskMeta task={task} projects={projects} areas={areas} today={today} />}
                    {blockLabel(id) && <span className="pick-block">▸ {blockLabel(id)}</span>}
                    {task && hasFirstStep(icks[id]) && <FirstStep id={id} />}
                    {task && !hasFirstStep(icks[id]) && <ScopePrompt task={task} dismissed={(day.scoped ?? []).includes(id)} />}
                  </span>
                  {task && <PlaceButton task={task} />}
                  <button className="icon-button" aria-label="Remove from today" title="Remove from today" onClick={() => void removeFromPick(id)}>×</button>
                </SortablePick>
              );
            })}
          </ol>
        </SortableContext>
      {shown.length < active.length && (
        <button className="quiet-line" onClick={() => update({ onCalendar: 'show' })}>{active.length - shown.length} on the calendar, hidden. Show</button>
      )}
      {day.done.length > 0 && (
        <ul className="done-list">
          {day.done.map((id) => (
            <li key={id}>
              <button className="done-item" onContextMenu={taskMenuHandler(id)} disabled={!online} title="Not done after all? Click to uncheck it" onClick={() => void reopen(id)}>
                ✓ <span>{byId.get(id)?.title ?? day.doneTitles?.[id] ?? 'Done'}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="pick-footer">
        <div className="pick-add" title="New tasks go to Mindwtr with today as start date, and join the pick. Enter adds last, Alt+Enter first, Alt+1…9 at that place.">
          <QuickAddBox placeholder="Add a task for today, e.g. Tidy the room @home" />
        </div>
        <button className="btn btn-primary btn-block" disabled={!online || busy || day.pick.length === 0} onClick={() => void start()}>
          {busy ? 'Saving to Mindwtr…' : day.started ? 'Update today' : 'Start my day'}
        </button>
      </div>
    </section>
  );
}

const ON_CALENDAR: Record<Settings['onCalendar'], { next: Settings['onCalendar']; icon: 'onCalendar' | 'offCalendar'; now: string; then: string }> = {
  show: { next: 'dim', icon: 'onCalendar', now: 'Tasks on the calendar: shown', then: 'grey them out' },
  dim: { next: 'hide', icon: 'onCalendar', now: 'Tasks on the calendar: greyed out', then: 'hide them' },
  hide: { next: 'show', icon: 'offCalendar', now: 'Tasks on the calendar: hidden', then: 'show them' },
};

/** Goes through shown, greyed out and hidden, to see what still needs a time. */
function OnCalendarButton({ state, onChange }: { state: Settings['onCalendar']; onChange: (next: Settings['onCalendar']) => void }) {
  const { next, icon, now, then } = ON_CALENDAR[state];
  return (
    <button className={`icon-button on-calendar ${state}`} title={`${now}. Click to ${then}.`} aria-label={`${now}. Click to ${then}.`} onClick={() => onChange(next)}>
      <Icon name={icon} size={16} />
    </button>
  );
}

/** An ick task with a first step ready: one click and it's just that step and a timer. */
export function FirstStep({ id }: { id: string }) {
  const ick = useIcks((s) => s.icks[id]);
  if (!hasFirstStep(ick)) return null;
  return (
    <button type="button" className="first-step" title="Start the first step" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()} onClick={() => openFirstStep(id)}>
      <Icon name="step" size={11} /> <span>{ick.step}</span>{ick.when && <small>{whenLabel(ick.when, formatTime)}</small>}
    </button>
  );
}

/**
 * Scoping check, inline in today's pick: "First step?" for picked tasks with
 * no checklist. Steps typed here become Mindwtr checklist items.
 */
function ScopePrompt({ task, dismissed }: { task: Task; dismissed: boolean }) {
  const addSteps = useStore((s) => s.addSteps);
  const knowFirstStep = useStore((s) => s.knowFirstStep);
  const online = useStore((s) => s.connection === 'online');
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const steps = task.checklist ?? [];
  const left = steps.filter((x) => !x.isCompleted).length;
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  if (!open) {
    if (steps.length) return <span className="scope-done">✓ {left === steps.length ? `${steps.length} step${steps.length === 1 ? '' : 's'}` : `${left} of ${steps.length} steps left`}</span>;
    if (dismissed || !online) return null;
    return (
      <button className="link-button scope-ask" onPointerDown={stop} onClick={() => setOpen(true)}>
        First step?
      </button>
    );
  }

  const add = () => {
    const title = text.trim();
    if (!title) return;
    setText('');
    void addSteps(task.id, [title]);
  };
  return (
    <div className="scope-box" onPointerDown={stop} onKeyDown={stop}>
      <span className="scope-label">{steps.length ? 'Next step?' : 'Do you know the first step?'}</span>
      {steps.length > 0 && (
        <ol className="scope-steps">
          {steps.map((x) => <li key={x.id} className={x.isCompleted ? 'done' : ''}><LinkedText text={x.title} /></li>)}
        </ol>
      )}
      <input
        className="text-input scope-input"
        autoFocus
        value={text}
        placeholder={steps.length ? 'Another step…' : 'Type the first step, Enter to add'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') add();
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      <div className="scope-actions">
        {!steps.length && (
          <button className="btn btn-muted btn-sm" onClick={() => { knowFirstStep(task.id); setOpen(false); }}>
            I know it
          </button>
        )}
        <button className="btn btn-muted btn-sm" onClick={() => { add(); setOpen(false); }}>
          Done
        </button>
      </div>
    </div>
  );
}

function SortablePick({ id, index, dim, children }: { id: string; index: number; dim: boolean; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  const assignBlock = useStore((s) => s.assignBlock);
  // Keyboard: ↑/↓ move between tasks, 1–9 put the task in that work block, 0 takes it out.
  // While a keyboard drag runs (Space), the keys belong to the drag.
  const onKeyDown = (e: React.KeyboardEvent<HTMLLIElement>) => {
    if (!isDragging && e.target === e.currentTarget) {
      if (isPlaceKey(e)) {
        e.preventDefault();
        openPlaces(id, e.currentTarget);
        return;
      }
      const n = numberKey(e);
      if (n !== null) {
        e.preventDefault();
        if (n === 0) return assignBlock(id, null);
        const block = numberedBlocks(useCalendar.getState().events)[n - 1];
        if (block) {
          // Hidden once it's on the calendar: go on to the next task.
          if (useSettings.getState().onCalendar === 'hide' && !moveFocus(e.currentTarget, '.pick-list > .pick-item', 1)) moveFocus(e.currentTarget, '.pick-list > .pick-item', -1);
          assignBlock(id, block.id);
        }
        return;
      }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.altKey && !e.ctrlKey && !e.shiftKey) {
        e.preventDefault();
        moveFocus(e.currentTarget, '.pick-list > .pick-item', e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
    }
    listeners?.onKeyDown?.(e);
  };
  return (
    <li
      ref={setNodeRef}
      className={`pick-item${index === 0 ? ' first' : ''}${dim ? ' on-calendar' : ''}${isDragging ? ' dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onKeyDown={onKeyDown}
    >
      <span className="pick-index">{index + 1}</span>
      {children}
    </li>
  );
}
