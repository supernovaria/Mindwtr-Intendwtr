// The focus strip: a narrow always-on-top window. The current task big, the
// next one or two below, the calendar's now/next, and quick add.
import { useState } from 'react';
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useStore } from '../state/store';
import { activePick, isoDate } from '../state/logic';
import { switchTo } from '../backend/windows';
import { CalendarPanel } from '../components/CalendarPanel';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { QuickAddBox } from '../components/QuickAddBox';
import { TaskMeta } from '../components/TaskMeta';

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
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }));
  const today = isoDate(new Date());
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const active = activePick(day.pick, day.done);
  const [currentId, ...rest] = active;
  const current = currentId ? byId.get(currentId) : undefined;
  const queue = showAll ? rest : rest.slice(0, NEXT_SHOWN);
  const total = day.pick.length;

  const doNow = (id: string) => void reorder([id, ...day.pick.filter((x) => x !== id)]);
  const onDragEnd = (event: DragEndEvent) => {
    const { active: a, over } = event;
    if (!over || a.id === over.id) return;
    void reorder(arrayMove(day.pick, day.pick.indexOf(String(a.id)), day.pick.indexOf(String(over.id))));
  };

  return (
    <div className="strip card">
      <div className="titlebar" data-tauri-drag-region>
        <span className="titlebar-title" data-tauri-drag-region>
          Today <span className="muted">{day.done.length}/{total}</span>
        </span>
        <span className="titlebar-spacer" data-tauri-drag-region />
        <button className="icon-button" title="Quick add" aria-label="Quick add" aria-expanded={adding} onClick={() => setAdding(!adding)}>＋</button>
        <button className="icon-button" title="Back to triage" aria-label="Back to triage" onClick={() => void switchTo('triage')}>⤢</button>
      </div>
      <ConnectionBanner />
      <div className="strip-body">
        {adding && <QuickAddBox compact placeholder="Add for today…" />}
        {current ? (
          <div className="now-card">
            <span className="now-label">Now</span>
            <p className="now-title">{current.title}</p>
            <TaskMeta task={current} projects={projects} areas={areas} today={today} />
            <div className="now-actions">
              <button className="btn btn-primary" disabled={!online} onClick={() => void complete(current.id)}>✓ Done</button>
              <button className="btn btn-muted" onClick={() => void skip(current.id)} disabled={!online || rest.length === 0} title="Move down one (passes over tasks you already skipped)">
                Skip
              </button>
            </div>
          </div>
        ) : (
          <div className="now-card empty">
            {total > 0 ? <p className="now-title">All done for today. 🎉</p> : <p className="now-title muted">Nothing picked yet.</p>}
            <button className="btn btn-muted" onClick={() => void switchTo('triage')}>Pick more tasks</button>
          </div>
        )}
        {rest.length > 0 && (
          <div className="next-list">
            <span className="section-label">Next</span>
            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
              <SortableContext items={queue} strategy={verticalListSortingStrategy}>
                {queue.map((id) => (
                  <NextItem key={id} id={id} title={byId.get(id)?.title ?? '(not found in Mindwtr)'} onDoNow={() => doNow(id)} />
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
        <div className="strip-cal">
          <span className="section-label">Calendar</span>
          <CalendarPanel compact />
        </div>
      </div>
    </div>
  );
}

function NextItem({ id, title, onDoNow }: { id: string; title: string; onDoNow: () => void }) {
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
      <span className="next-title">{title}</span>
      <button className="icon-button small" title="Do this now" aria-label="Do this now" onPointerDown={(e) => e.stopPropagation()} onClick={onDoNow}>↑</button>
    </div>
  );
}
