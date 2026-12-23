// App settings, local to this machine (localStorage, shared by both windows).
import { create } from 'zustand';
import { hasTaskbarView } from '../backend/platform';

export interface Place {
  name: string;
  /** e.g. "Berlin, Germany", for the tooltip. */
  label: string;
  latitude: number;
  longitude: number;
  timezone?: string;
}

export interface Settings {
  /** Show the next tasks under "Now" in the focus strip. Off by default, to keep focus. */
  showNext: boolean;
  weatherPlace: Place;
  /** Time blocks: also write each work block's tasks into the calendar event's description. */
  writeBlockTasks: boolean;
  /** The focus strip floats, or sits as a bar on the taskbar (Windows). */
  stripMode: 'floating' | 'taskbar';
  /** Focus strip: the Pomodoro panel is open (the titlebar's timer button). */
  pomodoro: boolean;
  /** Triage: the full three columns, or only the calendar (a narrow window). */
  triageView: 'full' | 'calendar';
  /** Clock times: 24-hour (14:30) or AM/PM (2:30 PM). */
  clock: '24h' | '12h';
  /** Offer the review of the day, from this time on (or once everything is done). */
  review: boolean;
  reviewTime: string;
  /** Ick tasks: slime dripping from the top, or a slimed window wiped clean stripe by stripe. */
  goop: 'drips' | 'wipe';
  /** Review, what's left: one task at a time, or all of them in a list. */
  reviewLeft: 'one' | 'all';
  /** Triage, today's list: tasks that are on the calendar are shown, greyed out or hidden. */
  onCalendar: 'show' | 'dim' | 'hide';
  /** Triage: which sections start open. */
  triageOpen: Record<'overdue' | 'today' | 'reviewDue' | 'next' | 'upcoming', boolean>;
}

const KEY = 'intendwtr.settings';

export const DEFAULT_SETTINGS: Settings = {
  showNext: false,
  writeBlockTasks: false,
  stripMode: 'floating',
  pomodoro: false,
  triageView: 'full',
  clock: '24h',
  review: true,
  reviewTime: '18:00',
  goop: 'wipe',
  reviewLeft: 'one',
  onCalendar: 'show',
  triageOpen: { overdue: true, today: true, reviewDue: false, next: false, upcoming: false },
  weatherPlace: { name: 'Berlin', label: 'Berlin, Germany', latitude: 52.52437, longitude: 13.41053, timezone: 'Europe/Berlin' },
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const saved = JSON.parse(raw) as Partial<Settings>;
    const settings = { ...DEFAULT_SETTINGS, ...saved, triageOpen: { ...DEFAULT_SETTINGS.triageOpen, ...saved.triageOpen } };
    return hasTaskbarView ? settings : { ...settings, stripMode: 'floating' };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

interface SettingsStore extends Settings {
  update: (patch: Partial<Settings>) => void;
}

export const useSettings = create<SettingsStore>((set, get) => {
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key === KEY) set(load());
    });
  }
  return {
    ...load(),
    update(patch) {
      const { update: _u, ...current } = get();
      const next = { ...current, ...patch };
      localStorage.setItem(KEY, JSON.stringify(next));
      set(next);
    },
  };
});
