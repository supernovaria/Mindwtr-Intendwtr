// Morning triage, full screen: candidates on the left (due today, due this
// week, then everything by area and project), today's ordered pick in the
// middle, today's calendar on the right.
import React, { useMemo, useState } from 'react';
import { DndContext, DragOverlay, PointerSensor, KeyboardSensor, closestCenter, pointerWithin, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useStore } from '../state/store';
import { dueBucket, hasStarted, isAvailable, isoDate, isReviewDue, SKIP_PROMPT_THRESHOLD } from '../state/logic';
import type { Area, Project, Task } from '../types';
import { QuickAddBox } from '../components/QuickAddBox';
import { CalendarPanel, useCalendarShown, useCalendarSync } from '../components/CalendarPanel';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { TaskMeta } from '../components/TaskMeta';
import { switchTo } from '../backend/windows';
import { WeatherBadge } from '../components/Weather';
import { taskMenuHandler } from '../components/TaskMenu';
import { EditableTitle } from '../components/EditableTitle';
import { formatTime, useCalendar } from '../calendar/events';
import { useBlockTaskListWriter } from '../calendar/blockWriter';
import { SettingsPanel } from '../components/SettingsPanel';

const BROWSE_STATUSES = new Set(['next', 'inbox', 'waiting']);

// The pointer's target first (a work block in the calendar), else the nearest sortable item.
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : closestCenter(args);
};

export function TriageView() {
  useBlockTaskListWriter();
  const assignBlock = useStore((s) => s.assignBlock);
  const reorderPick = useStore((s) => s.reorder);
  const [dragging, setDragging] = useState<string | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  // One drag context for the grid: reorder today's pick, drop a task on a work block, or drag a block's task out again.
  const onDragEnd = ({ active: a, over }: DragEndEvent) => {
    setDragging(null);
    const activeId = String(a.id);
    const overId = over ? String(over.id) : null;
    const fromBlock = activeId.startsWith('chip:');
    const taskId = fromBlock ? activeId.slice(5) : activeId;
    if (overId?.startsWith('block:')) return assignBlock(taskId, overId.slice(6));
    if (fromBlock) return assignBlock(taskId, null);
    if (!overId || activeId === overId) return;
    const pick = useStore.getState().day.pick;
    const from = pick.indexOf(activeId);
    const to = pick.indexOf(overId);
    if (from >= 0 && to >= 0) void reorderPick(arrayMove(pick, from, to));
  };
  useCalendarSync();
  const calendarShown = useCalendarShown();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const tasks = useStore((s) => s.tasks);
  const projects = useStore((s) => s.projects);
  const areas = useStore((s) => s.areas);
  const day = useStore((s) => s.day);
  const skips = useStore((s) => s.skips);
  const togglePick = useStore((s) => s.togglePick);
  const keepSkipped = useStore((s) => s.keepSkipped);
  const moveToSomeday = useStore((s) => s.moveToSomeday);
  const [weekOpen, setWeekOpen] = useState(true);
  const [startedOpen, setStartedOpen] = useState(true);
  const [reviewOpen, setReviewOpen] = useState(true);
  const [query, setQuery] = useState('');

  const today = isoDate(new Date());
  const picked = useMemo(() => new Set(day.pick), [day.pick]);
  const visible = useMemo(() => tasks.filter((t) => t.status !== 'reference'), [tasks]);

  const dueToday = visible.filter((t) => {
    const b = dueBucket(t, today);
    return b === 'today' || b === 'overdue';
  });
  const dueWeek = visible.filter((t) => dueBucket(t, today) === 'week');
  dueToday.sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
  dueWeek.sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''));
  // Started (start date today or earlier) but not already under Due today.
  const dueTodayIds = new Set(dueToday.map((t) => t.id));
  const started = visible.filter((t) => BROWSE_STATUSES.has(t.status) && hasStarted(t, today) && !dueTodayIds.has(t.id));
  started.sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? ''));
  // Review date reached, any status (someday and waiting tasks too).
  const toReview = visible.filter((t) => isReviewDue(t, today));
  toReview.sort((a, b) => (a.reviewAt ?? '').localeCompare(b.reviewAt ?? ''));
  const starred = visible.filter((t) => t.isFocusedToday);
  starred.sort((a, b) => (a.focusOrder ?? 99) - (b.focusOrder ?? 99));
  const askAbout = visible.filter((t) => (skips[t.id] ?? 0) >= SKIP_PROMPT_THRESHOLD && t.status !== 'someday');

  const q = query.trim().toLowerCase();
  const browse = visible.filter(
    (t) => BROWSE_STATUSES.has(t.status) && isAvailable(t, today) && (!q || t.title.toLowerCase().includes(q)),
  );

  const row = (t: Task) => (
    <CandidateRow key={t.id} task={t} picked={picked.has(t.id)} onToggle={() => togglePick(t.id)} projects={projects} areas={areas} today={today} />
  );

  return (
    <div className="triage">
      <header className="triage-header">
        <div>
          <h1>What do you want to do today?</h1>
          <p className="header-sub">
            <span className="muted">{new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
            <WeatherBadge />
          </p>
        </div>
        <div className="header-actions">
          <button className="icon-button" title="Settings" aria-label="Settings" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}>⚙</button>
          {settingsOpen && (
            <div className="settings-popover">
              <SettingsPanel onClose={() => setSettingsOpen(false)} />
            </div>
          )}
          <button className="btn btn-muted" onClick={() => void switchTo('strip')} disabled={!day.started}>
            Focus strip →
          </button>
        </div>
      </header>
      <ConnectionBanner />
      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={({ active: a }) => setDragging(String(a.id).replace(/^chip:/, ''))}
        onDragCancel={() => setDragging(null)}
        onDragEnd={onDragEnd}
      >
      <div className={`triage-grid${calendarShown ? '' : ' no-calendar'}`}>
        <section className="column candidates" aria-label="Tasks to choose from">
          {askAbout.length > 0 && (
            <div className="group ask-group">
              <h2>Still want these?</h2>
              {askAbout.map((t) => (
                <div className="ask-row" key={t.id}>
                  <TaskTitle task={t} />
                  <span className="muted small">Picked {skips[t.id]} days without getting to it. Still want this, or move it to someday?</span>
                  <div className="ask-actions">
                    <button className="btn btn-muted btn-sm" onClick={() => keepSkipped(t.id)}>Keep</button>
                    <button className="btn btn-muted btn-sm" onClick={() => void moveToSomeday(t.id)}>Move to someday</button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {starred.length > 0 && (
            <div className="group">
              <h2>Starred in Mindwtr <span className="count">{starred.length}</span></h2>
              {starred.map(row)}
            </div>
          )}
          <div className="group">
            <h2>Due today {dueToday.length > 0 && <span className="count">{dueToday.length}</span>}</h2>
            {dueToday.length ? dueToday.map(row) : <p className="muted small empty">Nothing due today.</p>}
          </div>
          <div className="group">
            <button className="group-toggle" aria-expanded={weekOpen} onClick={() => setWeekOpen(!weekOpen)}>
              <span className="disclosure-caret">▶</span> Due this week {dueWeek.length > 0 && <span className="count">{dueWeek.length}</span>}
            </button>
            {weekOpen && (dueWeek.length ? dueWeek.map(row) : <p className="muted small empty">Nothing else due this week.</p>)}
          </div>
          <div className="group">
            <button className="group-toggle" aria-expanded={startedOpen} onClick={() => setStartedOpen(!startedOpen)} title="Start date today or earlier, due or not">
              <span className="disclosure-caret">▶</span> Started {started.length > 0 && <span className="count">{started.length}</span>}
            </button>
            {startedOpen && (started.length ? started.map(row) : <p className="muted small empty">No started tasks without a due date today.</p>)}
          </div>
          <div className="group">
            <button className="group-toggle" aria-expanded={reviewOpen} onClick={() => setReviewOpen(!reviewOpen)} title="Review date in Mindwtr today or earlier">
              <span className="disclosure-caret">▶</span> To review {toReview.length > 0 && <span className="count">{toReview.length}</span>}
            </button>
            {reviewOpen && (toReview.length ? toReview.map(row) : <p className="muted small empty">Nothing to review.</p>)}
          </div>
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
  const renameTask = useStore((s) => s.renameTask);
  const online = useStore((s) => s.connection === 'online');
  return <EditableTitle className="task-title" value={task.title} disabled={!online} onSave={(title) => void renameTask(task.id, title)} />;
}

function CandidateRow({ task, picked, onToggle, projects, areas, today }: {
  task: Task; picked: boolean; onToggle: () => void; projects: Project[]; areas: Area[]; today: string;
}) {
  const pending = React.useRef<ReturnType<typeof setTimeout>>(undefined);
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
      className={`candidate${picked ? ' picked' : ''}`}
      role="button"
      tabIndex={0}
      aria-pressed={picked}
      onClick={onClick}
      onContextMenu={taskMenuHandler(task.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onToggle();
        }
      }}
    >
      <span className="pick-mark" aria-hidden>{picked ? '✓' : '+'}</span>
      <span className="candidate-body">
        <TaskTitle task={task} />
        <TaskMeta task={task} projects={projects} areas={areas} today={today} />
      </span>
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
  const today = isoDate(new Date());
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const done = new Set(day.done);
  const active = day.pick.filter((id) => !done.has(id));
  const blockLabel = (id: string) => {
    const event = events.find((e) => e.id === day.blocks?.[id]);
    return event ? `${formatTime(event.start)} ${event.title}` : null;
  };

  const start = async () => {
    const ok = await startDay();
    if (ok) void switchTo('strip');
  };

  return (
    <section className="column pick-column" aria-label="Today's pick">
      <h2>Today <span className="count">{active.length}</span></h2>
      {day.pick.length === 0 && <p className="muted small empty">Click tasks on the left to pick them. Drag to put them in order.</p>}
        <SortableContext items={active} strategy={verticalListSortingStrategy}>
          <ol className="pick-list">
            {active.map((id, i) => {
              const task = byId.get(id);
              return (
                <SortablePick key={id} id={id} index={i}>
                  <span className="pick-body" onContextMenu={taskMenuHandler(id)}>
                    {task ? <TaskTitle task={task} /> : <span className="task-title">(not found in Mindwtr)</span>}
                    {task && <TaskMeta task={task} projects={projects} areas={areas} today={today} />}
                    {blockLabel(id) && <span className="pick-block">▸ {blockLabel(id)}</span>}
                    {task && <ScopePrompt task={task} dismissed={(day.scoped ?? []).includes(id)} />}
                  </span>
                  <button className="icon-button" aria-label="Remove from today" title="Remove from today" onClick={() => void removeFromPick(id)}>×</button>
                </SortablePick>
              );
            })}
          </ol>
        </SortableContext>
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
        <div className="pick-add" title="New tasks go to Mindwtr with today as start date, and join the pick.">
          <QuickAddBox placeholder="Add a task for today, e.g. Tidy the room @home" />
        </div>
        <button className="btn btn-primary btn-block" disabled={!online || busy || day.pick.length === 0} onClick={() => void start()}>
          {busy ? 'Saving to Mindwtr…' : day.started ? 'Update today' : 'Start my day'}
        </button>
      </div>
    </section>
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
          {steps.map((x) => <li key={x.id} className={x.isCompleted ? 'done' : ''}>{x.title}</li>)}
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

function SortablePick({ id, index, children }: { id: string; index: number; children: React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <li
      ref={setNodeRef}
      className={`pick-item${index === 0 ? ' first' : ''}${isDragging ? ' dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
    >
      <span className="pick-index">{index + 1}</span>
      {children}
    </li>
  );
}
