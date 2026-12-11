// App settings, local to this machine (localStorage, shared by both windows).
import { create } from 'zustand';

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
  /** The focus strip floats, or sits as a bar on the taskbar (desktop). */
  stripMode: 'floating' | 'taskbar';
}

const KEY = 'intendwtr.settings';

export const DEFAULT_SETTINGS: Settings = {
  showNext: false,
  writeBlockTasks: false,
  stripMode: 'floating',
  weatherPlace: { name: 'Berlin', label: 'Berlin, Germany', latitude: 52.52437, longitude: 13.41053, timezone: 'Europe/Berlin' },
};

function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) } : DEFAULT_SETTINGS;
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
