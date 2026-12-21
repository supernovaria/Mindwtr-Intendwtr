// The three ways to look at the day, top left in triage: the bar on the
// taskbar, the floating strip at the side, or only the calendar.
import { switchTo } from '../backend/windows';
import { useSettings } from '../state/settings';

const Icon = ({ children }: { children: React.ReactNode }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

export function ViewSwitch({ calendarOnly, onCalendar }: { calendarOnly: boolean; onCalendar: (on: boolean) => void }) {
  const update = useSettings((s) => s.update);
  const toStrip = (stripMode: 'taskbar' | 'floating') => {
    update({ stripMode });
    void switchTo('strip');
  };
  return (
    <div className="view-switch" role="group" aria-label="View">
      <button className="icon-button" title="Taskbar view: the current task as a bar on the taskbar" aria-label="Taskbar view" onClick={() => toStrip('taskbar')}>
        <Icon>
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M3 15h18" />
        </Icon>
      </button>
      <button className="icon-button" title="Sidebar view: the focus strip, floating at the side" aria-label="Sidebar view" onClick={() => toStrip('floating')}>
        <Icon>
          <rect x="3" y="3" width="18" height="18" rx="2" />
          <path d="M15 3v18" />
        </Icon>
      </button>
      <button
        className={`icon-button${calendarOnly ? ' on' : ''}`}
        title={calendarOnly ? 'Back to the full triage view' : 'Calendar view: only the calendar, to review the rest of the day'}
        aria-label="Calendar view"
        aria-pressed={calendarOnly}
        onClick={() => onCalendar(!calendarOnly)}
      >
        <Icon>
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </Icon>
      </button>
    </div>
  );
}
