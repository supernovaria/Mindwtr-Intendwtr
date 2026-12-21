// Marking a task done while some of its steps (checklist items) are still open
// asks first. Everything else is done straight away.
import { bridge } from '../backend/transport';
import type { Task } from '../types';

export async function okToMarkDone(task: Task | undefined): Promise<boolean> {
  const steps = task?.checklist ?? [];
  const open = steps.filter((s) => !s.isCompleted).length;
  if (!task || open === 0) return true;
  const message = `“${task.title}” has ${open} of ${steps.length} step${steps.length === 1 ? '' : 's'} still open.`;
  if (bridge) return bridge.confirm({ message, detail: 'Mark it done anyway?', ok: 'Mark done', cancel: 'Cancel' });
  return window.confirm(`${message}\nMark it done anyway?`);
}
