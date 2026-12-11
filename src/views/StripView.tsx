// The focus strip: a narrow always-on-top window. The current task big, with
// its notes and checklist; the next tasks only if turned on in settings; the
// calendar's now/next, dimmed; and quick add.
import { useEffect, useRef, useState } from 'react';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useStore } from '../state/store';
import { activePick, blockQueue, isoDate, type BlockQueue } from '../state/logic';
import { formatTime, useCalendar } from '../calendar/events';
import { switchTo } from '../backend/windows';
import { bridge } from '../backend/transport';
import { CalendarPanel, useCalendarShown, useCalendarSync } from '../components/CalendarPanel';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { QuickAddBox } from '../components/QuickAddBox';
import { TaskMeta } from '../components/TaskMeta';
import { SettingsPanel } from '../components/SettingsPanel';
import { EditableTitle } from '../components/EditableTitle';
import { useSettings } from '../state/settings';
import type { Task } from '../types';

const NEXT_SHOWN = 2;

export function StripView() {
  const tasks = useStore((s) => s.tasks);
  const projects = useStore((s) => s.projects);
  const areas = useStore((s) => s.areas);
  const day = useStore((s) => s.day);
  const complete = useStore((s) => s.complete);
  const skip = useStore((s) => s.skip);
  const reorder = useStore((s) => s.reorder);
  const online = useStore((s) => s.connection === 'online');
  const [showAll, setShowAll] = useState(false);
  const [adding, setAdding] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useFitWindowHeight(stripRef, bodyRef, contentRef);
  useEffect(() => bridge?.onQuickAdd(() => setAdding(true)), []);
  useCalendarSync();
  const calendarShown = useCalendarShown();
  const showNext = useSettings((s) => s.showNext);
  const toggleChecklistItem = useStore((s) => s.toggleChecklistItem);
  const renameTask = useStore((s) => s.renameTask);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const today = isoDate(new Date());
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const events = useCalendar((s) => s.events);
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 30_000); // blocks start and end
    return () => clearInterval(id);
  }, []);
  const active = activePick(day.pick, day.done);
  const workBlocks = events.filter((e) => e.editable && !e.allDay).map((e) => ({ id: e.id, start: e.start, end: e.end }));
  const focus = blockQueue(active, day.blocks ?? {}, workBlocks, new Date());
  const [currentId, ...rest] = focus.ids;
  const current = currentId ? byId.get(currentId) : undefined;
  const queue = showAll ? rest : rest.slice(0, NEXT_SHOWN);
  const total = day.pick.length;

  const doNow = (id: string) => {
    setSwitching(false);
    void reorder([id, ...day.pick.filter((x) => x !== id)]);
  };
  const listOpen = (showNext || switching) && rest.length > 0;

  // Keys: D done, S skip, A add (not while typing).
  const keys = useRef({ done: () => {}, skip: () => {} });
  keys.current = {
    done: () => current && online && void complete(current.id),
    skip: () => current && online && rest.length > 0 && void skip(current.id, focus.ids),
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.ctrlKey || e.altKey || e.metaKey || el?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const key = e.key.toLowerCase();
      if (key === 'd') keys.current.done();
      else if (key === 's') keys.current.skip();
      else if (key === 'a') setAdding(true);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const onDragEnd = (event: DragEndEvent) => {
    const { active: a, over } = event;
    if (!over || a.id === over.id) return;
    void reorder(arrayMove(day.pick, day.pick.indexOf(String(a.id)), day.pick.indexOf(String(over.id))));
  };

  return (
    <div className="strip card" ref={stripRef}>
      <div className="titlebar">
        <span className="titlebar-title">
          Today <span className="muted">{day.done.length}/{total}</span>
        </span>
        <span className="titlebar-spacer" />
        <button className="icon-button" title="Quick add" aria-label="Quick add" aria-expanded={adding} onClick={() => setAdding(!adding)}>＋</button>
        <button className="icon-button" title="Settings" aria-label="Settings" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(!settingsOpen)}>⚙</button>
        <button className="icon-button" title="Back to triage" aria-label="Back to triage" onClick={() => void switchTo('triage')}>⤢</button>
      </div>
      <ConnectionBanner />
      <div className="strip-body" ref={bodyRef}>
        <div className="strip-content" ref={contentRef}>
        {settingsOpen && <SettingsPanel onClose={() => setSettingsOpen(false)} />}
        {adding && <QuickAddBox compact autoFocus placeholder="Add for today…" />}
        {current ? (
          <div className="now-card">
            <BlockLine queue={focus} title={(id) => events.find((e) => e.id === id)?.title ?? 'Work block'} />
            {showNext && rest.length > 0 && <span className="now-label">Now</span>}
            <EditableTitle as="p" className="now-title" value={current.title} disabled={!online} onSave={(title) => void renameTask(current.id, title)} />
            <TaskMeta task={current} projects={projects} areas={areas} today={today} />
            <TaskDetails task={current} canEdit={online} onToggle={(itemId) => void toggleChecklistItem(current.id, itemId)} />
            <div className="now-actions">
              <button className="btn btn-primary" disabled={!online} onClick={() => void complete(current.id)} title="Done (D)">✓ Done</button>
              <button className="btn btn-muted" onClick={() => void skip(current.id, focus.ids)} disabled={!online || rest.length === 0} title="Move down one, passing over tasks you already skipped (S)">
                Skip
              </button>
              {!showNext && rest.length > 0 && (
                <button className="btn btn-muted" aria-expanded={switching} onClick={() => setSwitching(!switching)} title="Pick another task to do now, or reorder">
                  Switch
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="now-card empty">
            {total > 0 ? <p className="now-title">All done for today. 🎉</p> : <p className="now-title muted">Nothing picked yet.</p>}
            <button className="btn btn-muted" onClick={() => void switchTo('triage')}>Pick more tasks</button>
          </div>
        )}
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
                    canRename={online && byId.has(id)}
                    onRename={(title) => void renameTask(id, title)}
                    onDoNow={() => doNow(id)}
                  />
                ))}
              </SortableContext>
            </DndContext>
            {rest.length > NEXT_SHOWN && (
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
) {
  useEffect(() => {
    if (!bridge) return;
    const s = strip.current;
    const b = body.current;
    const c = content.current;
    if (!s || !b || !c) return;
    let last = 0;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const style = getComputedStyle(b);
        const bodyNeeds = c.offsetHeight + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom);
        const needed = Math.ceil(s.offsetHeight - b.offsetHeight + bodyNeeds);
        if (Math.abs(needed - last) < 2) return;
        last = needed;
        bridge?.fitHeight(needed);
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(c);
    for (const child of Array.from(s.children)) observer.observe(child);
    measure();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [strip, body, content]);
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
            <label key={item.id} className={`checklist-item${item.isCompleted ? ' done' : ''}`}>
              <input type="checkbox" checked={item.isCompleted} disabled={!canEdit} onChange={() => onToggle(item.id)} />
              <span>{item.title}</span>
            </label>
          ))}
        </div>
      )}
      {description && <p className="task-description">{description}</p>}
    </div>
  );
}

function NextItem({ id, title, canRename, onRename, onDoNow }: { id: string; title: string; canRename: boolean; onRename: (title: string) => void; onDoNow: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div
      ref={setNodeRef}
      className={`next-item${isDragging ? ' dragging' : ''}`}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
    >
      <span className="grip" aria-hidden>⋮⋮</span>
      <EditableTitle className="next-title" value={title} disabled={!canRename} onSave={onRename} />
      <button className="icon-button small" title="Do this now" aria-label="Do this now" onPointerDown={(e) => e.stopPropagation()} onClick={onDoNow}>↑</button>
    </div>
  );
}
