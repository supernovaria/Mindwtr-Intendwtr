// Time blocks, optional (Settings): keeps each work block's task list in its
// calendar event's description, so it shows in Google Calendar on any device.
// Runs in the triage window only, so the two windows don't both write.
import { useEffect } from 'react';
import { useStore } from '../state/store';
import { useSettings } from '../state/settings';
import { useCalendar } from './events';

const DEBOUNCE_MS = 1500;

export function blockTaskLines(): Map<string, string[]> {
  const { day, tasks } = useStore.getState();
  const done = new Set(day.done);
  const byBlock = new Map<string, string[]>();
  for (const id of day.pick) {
    const block = day.blocks?.[id];
    if (!block) continue;
    const title = tasks.find((t) => t.id === id)?.title ?? day.doneTitles?.[id];
    if (!title) continue;
    byBlock.set(block, [...(byBlock.get(block) ?? []), `${done.has(id) ? '✓' : '☐'} ${title}`]);
  }
  return byBlock;
}

export function useBlockTaskListWriter() {
  useEffect(() => {
    const written = new Map<string, string>(); // event id → list last written this session
    let timer: ReturnType<typeof setTimeout> | undefined;
    let running = false;

    const write = async () => {
      if (running || !useSettings.getState().writeBlockTasks) return;
      const { provider, events } = useCalendar.getState();
      if (!provider) return;
      running = true;
      try {
        const lists = blockTaskLines();
        for (const id of new Set([...lists.keys(), ...written.keys()])) {
          if (!events.some((e) => e.id === id && e.editable)) continue;
          const lines = lists.get(id) ?? [];
          const text = lines.join('\n');
          if ((written.get(id) ?? '') === text) continue;
          try {
            await provider.setTaskList(id, lines);
            if (lines.length) written.set(id, text);
            else written.delete(id);
          } catch (error) {
            written.set(id, text); // don't retry in a loop; the next change tries again
            useCalendar.setState({ error: `Couldn't write the task list into the calendar: ${error instanceof Error ? error.message : String(error)}` });
          }
        }
      } finally {
        running = false;
      }
    };
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void write(), DEBOUNCE_MS);
    };
    const unsubscribe = [useStore.subscribe(schedule), useSettings.subscribe(schedule), useCalendar.subscribe(schedule)];
    schedule();
    return () => {
      clearTimeout(timer);
      unsubscribe.forEach((u) => u());
    };
  }, []);
}
