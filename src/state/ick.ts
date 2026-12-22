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

/** What the answer leads to: a question of its own, with things that take that ick away. They show up again next to the first step. */
export const HELPS: Record<Feel, { title: string; ideas: string[] }> = {
  boring: { title: 'What would make it less boring?', ideas: ['Music on', 'A podcast', 'Race the timer'] },
  anxious: { title: 'What would make it less scary?', ideas: ['Someone next to me', 'Only look, decide later', 'A bad first version'] },
  unclear: { title: 'What would make it clearer?', ideas: ['Ask someone', 'Look up how I did it last time', 'Write down what I know'] },
  gross: { title: 'What would make it less gross?', ideas: ['Gloves on', 'Window open', 'A shower after'] },
  guilty: { title: 'What would make it weigh less?', ideas: ['Skip the long apology', 'Say it’s late in one line', 'Ask for a new date'] },
  unsure: { title: 'What would make it easier?', ideas: ['Someone next to me', 'Music on', 'Only the first five minutes'] },
};

/** The ideas above that can be done as a first step, worded as one. The others (a shower after, race the timer) only help along the way. */
const AS_STEP: Record<string, string> = {
  'Music on': 'Put music on',
  'A podcast': 'Pick a podcast',
  'Someone next to me': 'Ask someone to sit with me',
  'Only look, decide later': 'Open it and only look',
  'A bad first version': 'Write a bad first version',
  'Ask someone': 'Ask someone about it',
  'Look up how I did it last time': 'Look up how I did it last time',
  'Write down what I know': 'Write down what I know',
  'Gloves on': 'Put gloves on',
  'Window open': 'Open the window',
  'Say it’s late in one line': 'Say it’s late in one line',
  'Ask for a new date': 'Ask for a new date',
};

/** The hint under "smallest first step", by what the ick is. */
export const STEP_HINTS: Record<Feel | 'none', string> = {
  boring: 'Something you could do on autopilot, like “open the form”.',
  anxious: 'Small enough that nothing can go wrong yet, like “open the letter”.',
  unclear: 'It can be finding out, like “ask Sam what they need”.',
  gross: 'Just the getting-ready part, like “put on gloves”.',
  guilty: 'Late still counts. “Write one sentence” is a start.',
  unsure: '“Open the letter”, not “deal with the letter”.',
  none: '“Open the letter”, not “deal with the letter”.',
};

/** `next`: a step is done and nothing was written down after it. */
export type IckScreen = 'feel' | 'help' | 'better' | 'step' | 'reward' | 'when' | 'doing' | 'finale' | 'next';
export const QUESTIONS: IckScreen[] = ['feel', 'help', 'better', 'step', 'reward', 'when'];

export interface Ick {
  screen: IckScreen;
  /** How much of the goop is wiped off so far. Only goes up: going back or leaving never refills it. */
  cleaned: number;
  feels: Feel[];
  /** What would help: ideas picked, and one's own. */
  help: string[];
  helpOwn: string;
  better: string;
  step: string;
  /** Steps to do after that one, if any were written down. */
  then: string[];
  /** Steps done so far. */
  taken: string[];
  minutes: number;
  reward: string;
  /** Planned start, local `YYYY-MM-DDTHH:mm`. */
  when?: string;
  /** Running first-step timer: when it ends (ms). */
  endsAt?: number;
  /** A step was done before, so finishing the task counts as beating an ick. */
  begun?: boolean;
}

/** How much is wiped off (0 slimy, 1 clean) once each screen is finished: one stripe per screen. */
export const CLEANED: Record<IckScreen, number> = { feel: 1 / 7, help: 2 / 7, better: 3 / 7, step: 4 / 7, reward: 5 / 7, when: 6 / 7, doing: 1, finale: 1, next: 1 };

export const emptyIck = (): Ick => ({ screen: 'feel', cleaned: 0, feels: [], help: [], helpOwn: '', better: '', step: '', then: [], taken: [], minutes: 5, reward: '' });

/** Everything picked or typed under "what would help". */
export const helpsOf = (ick: Ick): string[] => [...ick.help, ick.helpOwn.trim()].filter(Boolean);

/** Something that would help, worded as a step. One's own words are kept as they are; undefined if it can't be one. */
const asStep = (help: string): string | undefined => AS_STEP[help] ?? (Object.values(HELPS).some((h) => h.ideas.includes(help)) ? undefined : help);

/** What was picked as a help and can be a step with one tap, without what is done already. */
export const stepIdeas = (ick: Ick): string[] =>
  [...new Set(helpsOf(ick).map(asStep))].filter((s): s is string => s !== undefined && !ick.taken.includes(s));

/** Puts an idea in front of the steps typed so far (behind ideas already there), or takes it out again. */
export function toggleStepIdea(ick: Ick, idea: string): Pick<Ick, 'step' | 'then'> {
  const ideas = stepIdeas(ick);
  const steps = [ick.step, ...ick.then];
  let next: string[];
  if (steps.some((s) => s.trim() === idea)) next = steps.filter((s) => s.trim() !== idea);
  else {
    const rest = steps[0].trim() ? steps : steps.slice(1);
    const typed = rest.findIndex((s) => !ideas.includes(s.trim()));
    const at = typed < 0 ? rest.length : typed;
    next = [...rest.slice(0, at), idea, ...rest.slice(at)];
  }
  const [step = '', ...then] = next;
  return { step, then };
}

/** What helps, to show next to the current step: not the one that is that step. */
export const helpsBeside = (ick: Ick): string[] => helpsOf(ick).filter((h) => asStep(h) !== ick.step.trim());

/** Without an ick there is nothing to ask help for. */
const asks = (screen: IckScreen, ick: Ick) => screen !== 'help' || ick.feels.length > 0;

/** The state after finishing the current screen. */
export function advance(ick: Ick): Ick {
  const order: IckScreen[] = [...QUESTIONS.filter((q) => asks(q, ick)), 'doing', 'finale'];
  const next = order[Math.min(order.indexOf(ick.screen) + 1, order.length - 1)];
  return { ...ick, screen: next, cleaned: Math.max(ick.cleaned, CLEANED[ick.screen]) };
}

export function back(ick: Ick): Ick {
  if (ick.screen === 'doing') return { ...ick, screen: 'when', endsAt: undefined };
  const order = QUESTIONS.filter((q) => asks(q, ick));
  const i = order.indexOf(ick.screen);
  return i > 0 ? { ...ick, screen: order[i - 1] } : ick;
}

/** "Did it": the step counts, and the next one moves up. */
export function stepDone(ick: Ick): Ick {
  const [step = '', ...then] = ick.then.filter((t) => t.trim());
  return { ...ick, screen: 'finale', cleaned: 1, begun: true, taken: [...ick.taken, ick.step.trim()], step, then, endsAt: undefined, when: undefined };
}

/** What is kept after stopping for the day: the steps still to do, or only that it was an ick. */
export function putAway(ick: Ick): Ick {
  return ick.step.trim() ? { ...ick, screen: 'doing', endsAt: undefined } : { ...emptyIck(), begun: true, better: ick.better };
}

/** Planned, or already begun: opening it goes straight to that step. */
export const hasFirstStep = (ick: Ick | undefined): ick is Ick => Boolean(ick && ick.step.trim() && (ick.when || ick.screen === 'doing'));

const KEY = 'intendwtr.ick';
function read(): Record<string, Ick> {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    // Answers from before a task could have several icks, or more than one step.
    return Object.fromEntries(Object.entries(value as Record<string, Partial<Ick> & { feel?: Feel }>).map(([id, { feel, ...ick }]) => {
      const whole: Ick = { ...emptyIck(), feels: feel ? [feel] : [], ...ick };
      return [id, whole.screen === 'finale' && !ick.taken ? stepDone(whole) : whole];
    }));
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
