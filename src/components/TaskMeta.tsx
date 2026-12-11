import type React from "react";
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
  if (project) bits.push(<span key="p" className="meta-project"><span className="dot" style={{ background: project.color ?? 'var(--muted-foreground)' }} />{project.title}</span>);
  else if (area) bits.push(<span key="a" className="meta-project"><span className="dot" style={{ background: area.color ?? 'var(--muted-foreground)' }} />{area.name}</span>);
  if (due) {
    const label = bucket === 'overdue' ? `overdue ${shortDate(due)}` : bucket === 'today' ? 'due today' : `due ${shortDate(due)}`;
    bits.push(<span key="d" className={`meta-due ${bucket ?? ''}`}>{label}</span>);
  }
  if (task.status === 'inbox') bits.push(<span key="s" className="meta-status">inbox</span>);
  if (task.status === 'waiting') bits.push(<span key="s" className="meta-status">waiting</span>);
  for (const c of task.contexts ?? []) bits.push(<span key={`c${c}`} className="meta-context">{c}</span>);
  if (!bits.length) return null;
  return <span className="task-meta">{bits}</span>;
}
