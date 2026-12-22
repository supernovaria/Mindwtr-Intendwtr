// What a day's review and its diary page both show.
import { formatTime } from '../calendar/events';
import type { Enough, StepTaken, TitledTask } from '../state/review';
import { CleanSparkles } from './ick/Cheer';
import { Icon } from './icons';

export const ENOUGH: { id: Enough; label: string; key: string }[] = [
  { id: 'yes', label: 'Enough', key: 'Y' },
  { id: 'no', label: 'Not enough', key: 'N' },
  { id: 'off', label: 'Day off', key: 'D' },
];

/** What got done. A finished ick comes first, in its own colours, with the steps that led there folded into it. */
export function DoneLines({ done, steps, sparkle, times }: { done: TitledTask[]; steps: StepTaken[]; sparkle?: boolean; times?: boolean }) {
  const icks = done.filter((t) => t.ick !== undefined);
  const beaten = new Set(icks.map((t) => t.id));
  return (
    <>
      {icks.map((t) => (
        <li key={t.id} className="ick-beaten">
          {sparkle && <CleanSparkles first={7} />}
          <span className="ick-dot"><Icon name="check" size={18} weight={3.2} /></span>
          <span>
            <strong>{t.title}</strong>
            {t.ick && <span className="ick-better">{t.ick}</span>}
          </span>
          <small>No more ick</small>
          {times && t.at && <time>{formatTime(new Date(t.at))}</time>}
        </li>
      ))}
      {done.filter((t) => t.ick === undefined).map((t) => <li key={t.id}><Icon name="check" weight={2} /> <span>{t.title}</span>{times && t.at && <time>{formatTime(new Date(t.at))}</time>}</li>)}
      {steps.filter((t) => !beaten.has(t.id)).map((t, i) => (
        <li key={`s-${i}`}><span className="ick-dot small"><Icon name="step" size={9} weight={3} /></span> <span>{t.step} <span className="muted small">{t.title}</span></span></li>
      ))}
    </>
  );
}
