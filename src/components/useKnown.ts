import { useMemo } from 'react';
import { AREA_MARKER, PROJECT_MARKER } from '../parser/text';
import { useStore } from '../state/store';
import type { CompletionSource } from './HighlightedField';

/** The projects, areas, contexts and tags there are, and the suggestions for them (quick add and renaming). */
export function useKnown() {
  const projects = useStore((s) => s.projects);
  const areas = useStore((s) => s.areas);
  const tasks = useStore((s) => s.tasks);
  return useMemo(() => {
    const contexts = [...new Set(tasks.flatMap((t) => t.contexts ?? []))];
    const tags = [...new Set(tasks.flatMap((t) => t.tags ?? []))];
    const bare = (list: string[], marker: string) => [...new Set(list.map((t) => (t.startsWith(marker) ? t.slice(1) : t)).filter(Boolean))];
    const completions: CompletionSource[] = [
      { marker: PROJECT_MARKER, names: projects.filter((p) => p.status !== 'archived').map((p) => p.title), minChars: 0, maxItems: 8 },
      { marker: AREA_MARKER, names: areas.map((a) => a.name), minChars: 0, maxItems: 8 },
      { marker: '@', names: bare(contexts, '@'), minChars: 0, maxItems: 8 },
      { marker: '#', names: bare(tags, '#'), minChars: 0, maxItems: 8 },
    ];
    return { projects, areas, contexts, tags, completions };
  }, [projects, areas, tasks]);
}
