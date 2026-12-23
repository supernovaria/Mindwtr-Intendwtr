// "It's too big": smaller tasks, one per line, made next to the big one in
// Mindwtr. The big one is never deleted.
import { useRef, useState } from 'react';
import { shortcut } from '../backend/platform';
import { useStore } from '../state/store';
import type { Task } from '../types';
import { Icon } from './icons';

interface Line {
  key: number;
  title: string;
  on: boolean;
}

export function BreakDown({ task, dayLabel, onBack, onClose, onMade }: {
  task: Task;
  /** The day the smaller tasks can go on: "Today" or "Tomorrow". */
  dayLabel: string;
  onBack: () => void;
  onClose: () => void;
  /** Tasks that were made and chosen for that day; `rest` is true while some lines still failed. */
  onMade: (chosen: Task[], bigToSomeday: boolean, rest: boolean) => void;
}) {
  const breakDown = useStore((s) => s.breakDown);
  const online = useStore((s) => s.connection === 'online');
  const nextKey = useRef(1);
  const [lines, setLines] = useState<Line[]>([{ key: 0, title: '', on: true }]);
  const [someday, setSomeday] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const filled = lines.filter((l) => l.title.trim());

  const focusLine = (i: number) => setTimeout(() => list.current?.querySelectorAll('input')[i]?.focus());
  const line = (title = '', on = false): Line => ({ key: nextKey.current++, title, on });
  /** There is always one empty line at the end to type in. */
  const keep = (next: Line[]) => setLines(next.at(-1)?.title.trim() ? [...next, line()] : next);
  const edit = (key: number, patch: Partial<Line>) => keep(lines.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const add = async () => {
    if (!filled.length || busy || !online) return;
    setBusy(true);
    setProblem('');
    const made = await breakDown(task.id, filled.map((l) => l.title.trim()));
    setBusy(false);
    const rest = filled.slice(made.length);
    onMade(made.filter((_, i) => filled[i].on), someday && !rest.length, rest.length > 0);
    if (rest.length) {
      keep(rest);
      setProblem(made.length ? `Added ${made.length} of ${filled.length}. Mindwtr didn't take the rest.` : "Mindwtr didn't take them. Nothing was added.");
    }
  };

  return (
    <>
      <DialogHead title="What are the smaller tasks?" task={task.title} onClose={onClose} />
      <div className="breakdown-lines" ref={list}>
        {lines.map((l, i) => (
          <div className="breakdown-line" key={l.key}>
            <input
              type="text"
              autoFocus={i === 0}
              aria-label={`Smaller task ${i + 1}`}
              placeholder={i === 0 ? 'First one' : 'Another one'}
              value={l.title}
              onChange={(e) => edit(l.key, { title: e.target.value })}
              onPaste={(e) => {
                const parts = e.clipboardData.getData('text').split(/\r?\n/).map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
                if (parts.length < 2) return;
                e.preventDefault();
                keep([...lines.slice(0, i), ...(l.title.trim() ? [l] : []), ...parts.map((t, n) => line(t, i === 0 && n === 0 && !l.title.trim())), ...lines.slice(i + 1).filter((x) => x.title.trim())]);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || !l.title.trim())) {
                  e.preventDefault();
                  void add();
                } else if (e.key === 'Enter' || (e.key === 'ArrowDown' && i < lines.length - 1)) {
                  e.preventDefault();
                  focusLine(i + 1);
                } else if (e.key === 'ArrowUp' && i > 0) {
                  e.preventDefault();
                  focusLine(i - 1);
                } else if (e.key === 'Backspace' && !l.title && i > 0) {
                  e.preventDefault();
                  if (i < lines.length - 1) keep(lines.filter((x) => x.key !== l.key));
                  focusLine(i - 1);
                }
              }}
            />
            {l.title.trim() && (
              <button type="button" className={`day-pill${l.on ? ' on' : ''}`} aria-pressed={l.on} onClick={() => edit(l.key, { on: !l.on })}>
                <Icon name={l.on ? 'check' : 'plus'} size={13} weight={2} /> {dayLabel}
              </button>
            )}
          </div>
        ))}
      </div>
      <label className="breakdown-keep">
        <input type="checkbox" checked={someday} onChange={(e) => setSomeday(e.target.checked)} />
        <span>Move the big task to Someday</span>
      </label>
      {problem && <p className="dialog-problem" role="alert">{problem}</p>}
      <div className="dialog-foot">
        <button type="button" className="quiet-button" onClick={onBack}><Icon name="back" /> Back</button>
        <button type="button" className="btn btn-primary btn-large" disabled={!filled.length || busy || !online} title={shortcut('Enter')} onClick={() => void add()}>
          {busy ? 'Adding…' : filled.length > 1 ? `Add ${filled.length} tasks` : 'Add task'}
        </button>
      </div>
    </>
  );
}

export function DialogHead({ title, task, onClose, closeHint = 'Close (Esc)' }: { title: string; task: string; onClose: () => void; closeHint?: string }) {
  return (
    <div className="dialog-head">
      <div>
        <h1>{title}</h1>
        <p>{task}</p>
      </div>
      <button type="button" className="icon-button" title={closeHint} aria-label="Close" onClick={onClose}><Icon name="close" size={18} /></button>
    </div>
  );
}

/** A dialog over the page. Whoever shows it makes the page behind inert. */
export function Dialog({ label, wide, onClose, children }: { label: string; wide?: boolean; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="dialog-back" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className={`dialog${wide ? ' wide' : ''}`}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={label}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
      >
        {children}
      </div>
    </div>
  );
}
