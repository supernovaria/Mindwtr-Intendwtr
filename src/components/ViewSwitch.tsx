// The ways to look at the day, the same set in every view: triage's three
// columns, only the calendar, the floating strip, and on Windows the bar on the
// taskbar.
import { hasTaskbarView } from '../backend/platform';
import { switchTo } from '../backend/windows';
import { useSettings } from '../state/settings';
import { useOverlay } from '../state/overlay';

export type ViewName = 'main' | 'calendar' | 'taskbar' | 'sidebar';

const Icon = ({ children }: { children: React.ReactNode }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

const ALL_VIEWS: { name: ViewName; label: string; title: string; icon: React.ReactNode }[] = [
  {
    name: 'main',
    label: 'Main view',
    title: 'Main view: pick and plan today, with the calendar',
    icon: (
      <Icon>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M9 3v18M15 3v18" />
      </Icon>
    ),
  },
  {
    name: 'calendar',
    label: 'Calendar view',
    title: 'Calendar view: only the calendar, to review the rest of the day',
    icon: (
      <Icon>
        <rect x="3" y="4" width="18" height="18" rx="2" />
        <path d="M16 2v4M8 2v4M3 10h18" />
      </Icon>
    ),
  },
  {
    name: 'sidebar',
    label: 'Sidebar view',
    title: 'Sidebar view: the focus strip, floating at the side',
    icon: (
      <Icon>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M15 3v18" />
      </Icon>
    ),
  },
  {
    name: 'taskbar',
    label: 'Taskbar view',
    title: 'Taskbar view: the current task as a bar on the taskbar',
    icon: (
      <Icon>
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="M3 15h18" />
      </Icon>
    ),
  },
];
const VIEWS = ALL_VIEWS.filter((v) => v.name !== 'taskbar' || hasTaskbarView);

/** `current`: none while the diary is open. */
export function ViewSwitch({ current }: { current?: ViewName }) {
  const update = useSettings((s) => s.update);
  const go = (view: ViewName) => {
    if (view === current) return;
    if (!current) useOverlay.getState().closeAll(); // leaving the diary; its answers are kept
    if (view === 'main' || view === 'calendar') {
      update({ triageView: view === 'calendar' ? 'calendar' : 'full' });
      if (current) void switchTo('triage');
    } else {
      update({ stripMode: view === 'taskbar' ? 'taskbar' : 'floating' });
      void switchTo('strip');
    }
  };
  return (
    <div className="view-switch" role="group" aria-label="Views">
      {VIEWS.map((v) => (
        <button
          key={v.name}
          className={`icon-button${v.name === current ? ' on' : ''}`}
          title={v.title}
          aria-label={v.label}
          aria-pressed={v.name === current}
          onClick={() => go(v.name)}
        >
          {v.icon}
        </button>
      ))}
    </div>
  );
}
