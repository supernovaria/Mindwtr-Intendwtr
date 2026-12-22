// Ick tasks: tasks avoided because they feel bad. The guided flow's answers,
// screen and cleaned-up goop per task, kept inside Intendwtr so leaving halfway
// loses nothing. Fixed screens, no AI.
import { create } from 'zustand';

export type Feel = 'boring' | 'anxious' | 'unclear' | 'gross' | 'guilty' | 'unsure';
export const FEELS: { id: Feel; label: string }[] = [
  { id: 'boring', label: 'Boring' },
  { id: 'anxious', label: 'Anxious' },
  { id: 'unclear', label: 'Unclear' },
  { id: 'gross', label: 'Gross' },
  { id: 'guilty', label: 'Guilty that it’s late' },
  { id: 'unsure', label: 'Don’t know' },
];

/** The hint under "smallest first step", by what the ick is. */
export const STEP_HINTS: Record<Feel | 'none', string> = {
  boring: 'Something you could do on autopilot, like “open the form”.',
  anxious: 'Small enough that nothing can go wrong yet, like “open the letter”.',
  unclear: 'What would you need to find out first?',
  gross: 'Just the getting-ready part, like “put on gloves”.',
  guilty: 'Late still counts. “Write one sentence” is a start.',
  unsure: '“Open the letter”, not “deal with the letter”.',
  none: '“Open the letter”, not “deal with the letter”.',
};

export type IckScreen = 'feel' | 'better' | 'step' | 'reward' | 'when' | 'doing' | 'finale';
export const QUESTIONS: IckScreen[] = ['feel', 'better', 'step', 'reward', 'when'];

export interface Ick {
  screen: IckScreen;
  /** How much of the goop is wiped off so far. Only goes up: going back or leaving never refills it. */
  cleaned: number;
  feel?: Feel;
  better: string;
  step: string;
  minutes: number;
  reward: string;
  /** Planned start, local `YYYY-MM-DDTHH:mm`. */
  when?: string;
  /** Running first-step timer: when it ends (ms). */
  endsAt?: number;
}

/** How much is wiped off (0 slimy, 1 clean) once each screen is finished. */
export const CLEANED: Record<IckScreen, number> = { feel: 0.2, better: 0.38, step: 0.52, reward: 0.64, when: 0.76, doing: 1, finale: 1 };

export const emptyIck = (): Ick => ({ screen: 'feel', cleaned: 0, better: '', step: '', minutes: 5, reward: '' });

/** The state after finishing the current screen. */
export function advance(ick: Ick): Ick {
  const order: IckScreen[] = [...QUESTIONS, 'doing', 'finale'];
  const next = order[Math.min(order.indexOf(ick.screen) + 1, order.length - 1)];
  return { ...ick, screen: next, cleaned: Math.max(ick.cleaned, CLEANED[ick.screen]) };
}

export function back(ick: Ick): Ick {
  const i = QUESTIONS.indexOf(ick.screen);
  if (ick.screen === 'doing') return { ...ick, screen: 'when', endsAt: undefined };
  return i > 0 ? { ...ick, screen: QUESTIONS[i - 1] } : ick;
}

/** Planned, or already begun: opening it goes straight to the first step. */
export const hasFirstStep = (ick: Ick | undefined): ick is Ick => Boolean(ick && ick.step.trim() && (ick.when || ick.screen === 'doing'));

const KEY = 'intendwtr.ick';
function read(): Record<string, Ick> {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, Ick>) : {};
  } catch {
    return {};
  }
}

interface IckStore {
  icks: Record<string, Ick>;
  save: (taskId: string, ick: Ick) => void;
  clear: (taskId: string) => void;
}

export const useIcks = create<IckStore>((set) => {
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', (e) => {
      if (e.key === KEY) set({ icks: read() });
    });
  }
  const write = (icks: Record<string, Ick>) => {
    localStorage.setItem(KEY, JSON.stringify(icks));
    set({ icks });
  };
  return {
    icks: read(),
    save: (taskId, ick) => write({ ...read(), [taskId]: ick }),
    clear(taskId) {
      const { [taskId]: _gone, ...rest } = read();
      write(rest);
    },
  };
});
