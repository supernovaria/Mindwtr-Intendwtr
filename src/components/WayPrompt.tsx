// "What's in the way?": asked when a task that was on today a few times is
// added again. It is already on today by then, so closing this costs nothing.
import { useEffect, useState } from 'react';
import { useStore } from '../state/store';
import { useOverlay } from '../state/overlay';
import { useIcks } from '../state/ick';
import { withoutRecording } from '../state/undo';
import type { Task } from '../types';
import { BreakDown, Dialog, DialogHead } from './BreakDown';
import { Icon } from './icons';
import { flood, IckButton } from './ick/Goop';
import { useReturnFocus } from './useReturnFocus';

/** Opens the ick view from an ick button that has just overflowed. */
export function openIck(taskId: string, before?: () => void, over?: { kind: 'review'; date: string }) {
  const cleaned = useIcks.getState().icks[taskId]?.cleaned ?? 0;
  flood(() => {
    before?.();
    useOverlay.getState().open({ kind: 'ick', taskId, over });
  }, { drips: 1 - cleaned });
}

export function WayPrompt({ task }: { task: Task }) {
  const s = useStore.getState;
  const online = useStore((x) => x.connection === 'online');
  const [page, setPage] = useState<'ask' | 'big' | 'waiting'>('ask');
  const [on, setOn] = useState('');
  useReturnFocus();
  const close = () => s().stopAsking();

  useEffect(() => {
    if (page !== 'ask') return;
    const onKey = (e: KeyboardEvent) => {
      // The number that put the task in a work block may be what opened this.
      if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.repeat || !/^[1-4]$/.test(e.key)) return;
      const button = document.querySelector<HTMLButtonElement>(`.way-choice[data-n="${e.key}"], [data-n="${e.key}"] .ick-button`);
      if (!button) return;
      e.preventDefault();
      button.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [page]);

  const wait = () => {
    close();
    void s().moveToWaiting(task.id, on);
  };

  return (
    <Dialog label="What's in the way?" onClose={close}>
      {page === 'ask' && (
        <>
          <DialogHead title="What’s in the way?" task={task.title} onClose={close} closeHint="Close, it stays on today (Esc)" />
          <div className="way-choices">
            <button type="button" autoFocus className="way-choice" data-n="1" onClick={close}><Key n={1} /> Just didn’t get to it</button>
            <button type="button" className="way-choice" data-n="2" disabled={!online} onClick={() => setPage('big')}><Key n={2} /> It’s too big</button>
            <div data-n="3"><IckButton className="way-choice" onOpen={() => openIck(task.id, close)}><Key n={3} /> It’s an ick task</IckButton></div>
            <button type="button" className="way-choice" data-n="4" disabled={!online} onClick={() => { close(); void s().moveToSomeday(task.id); }}><Key n={4} /> Move to Someday</button>
            <button type="button" className="way-quiet" disabled={!online} onClick={() => setPage('waiting')}><Icon name="waiting" size={14} /> Waiting on something</button>
          </div>
        </>
      )}
      {page === 'big' && (
        <BreakDown
          task={task}
          dayLabel="Today"
          onBack={() => setPage('ask')}
          onClose={close}
          onMade={(chosen, bigToSomeday, rest) => {
            for (const t of chosen) withoutRecording(() => s().togglePick(t.id));
            if (rest) return;
            close();
            if (bigToSomeday) void s().moveToSomeday(task.id);
            else if (s().day.pick.includes(task.id)) void s().removeFromPick(task.id);
          }}
        />
      )}
      {page === 'waiting' && (
        <>
          <DialogHead title="Waiting on what?" task={task.title} onClose={close} />
          <input
            className="text-input dialog-input"
            autoFocus
            aria-label="Waiting on"
            placeholder="A reply from Sam (optional)"
            value={on}
            onChange={(e) => setOn(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') wait(); }}
          />
          <div className="dialog-foot">
            <button type="button" className="quiet-button" onClick={() => setPage('ask')}><Icon name="back" /> Back</button>
            <button type="button" className="btn btn-primary btn-large" disabled={!online} onClick={wait}>Move to Waiting</button>
          </div>
        </>
      )}
    </Dialog>
  );
}

export const Key = ({ n }: { n: number | string }) => <span className="key-hint" aria-hidden>{n}</span>;
