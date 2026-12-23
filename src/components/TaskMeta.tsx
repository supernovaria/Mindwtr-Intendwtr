import type React from "react";
import { Icon } from './icons';
import { openPlaces } from './PlacePicker';
import type { Area, Project, Task } from '../types';
import { dueBucket, localDay } from '../state/logic';

function shortDate(day: string): string {
  return new Date(`${day}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
}

/** One line under a task title: project or area, due date, contexts. */
export function TaskMeta({ task, projects, areas, today }: { task: Task; projects: Project[]; areas: Area[]; today: string }) {
  const project = task.projectId ? projects.find((p) => p.id === task.projectId) : undefined;
  const area = !project && task.areaId ? areas.find((a) => a.id === task.areaId) : undefined;
  const bucket = dueBucket(task, today);
  const due = localDay(task.dueDate);
  const bits: React.ReactElement[] = [];
  const place = project ? { name: project.title, color: project.color } : area ? { name: area.name, color: area.color } : null;
  if (place) {
    bits.push(
      <button key="p" type="button" className="meta-project" title="Change project or area" onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); openPlaces(task.id, e.currentTarget); }}>
        <span className="dot" style={{ background: place.color ?? 'var(--muted-foreground)' }} />{place.name}
      </button>,
    );
  }
  if (due) {
    const label = bucket === 'overdue' ? `overdue ${shortDate(due)}` : bucket === 'today' ? 'due today' : `due ${shortDate(due)}`;
    bits.push(<span key="d" className={`meta-due ${bucket ?? ''}`}>{label}</span>);
  }
  if (task.status === 'inbox') bits.push(<span key="s" className="meta-status">inbox</span>);
  if (task.status === 'waiting') bits.push(<span key="s" className="meta-status">waiting</span>);
  if (task.status === 'someday') bits.push(<span key="s" className="meta-status">someday</span>);
  for (const c of task.contexts ?? []) bits.push(<span key={`c${c}`} className="meta-context">{c}</span>);
  if (!bits.length) return null;
  return <span className="task-meta">{bits}</span>;
}

/** For a task in no project or area yet: shows on hover, at the end of its row. */
export function PlaceButton({ task }: { task: Task }) {
  if (task.projectId || task.areaId) return null;
  return (
    <button type="button" className="icon-button place-button" title="Put in a project or area (P)" aria-label="Put in a project or area" onKeyDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); openPlaces(task.id, e.currentTarget); }}>
      <Icon name="folder" size={15} />
    </button>
  );
}
