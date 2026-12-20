// Quick add, in both layouts. Mindwtr's own quick-add syntax (+Project, !Area,
// @context, #tag, due:…), parsed by QuickAdd's parser. Each task goes to
// Mindwtr right away with today as start date and the `today` tag, and joins
// today's pick.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { chipsFor, safeParse } from '../capture';
import { useStore } from '../state/store';
import { HighlightedField, type CompletionSource, type HighlightedFieldHandle } from './HighlightedField';
import { PreviewChips } from './PreviewChips';

export function QuickAddBox({ placeholder, compact, autoFocus }: { placeholder?: string; compact?: boolean; autoFocus?: boolean }) {
  const projects = useStore((s) => s.projects);
  const areas = useStore((s) => s.areas);
  const tasks = useStore((s) => s.tasks);
  const quickAdd = useStore((s) => s.quickAdd);
  const online = useStore((s) => s.connection === 'online');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const field = useRef<HighlightedFieldHandle>(null);
  useEffect(() => {
    if (autoFocus) field.current?.focus();
  }, [autoFocus]);

  const known = useMemo(() => {
    const contexts = new Set<string>();
    const tags = new Set<string>();
    for (const t of tasks) {
      for (const c of t.contexts ?? []) contexts.add(c);
      for (const g of t.tags ?? []) tags.add(g);
    }
    return { contexts: [...contexts], tags: [...tags] };
  }, [tasks]);

  const ctx = useMemo(
    () => ({ projects, areas, knownContexts: known.contexts, knownTags: known.tags }),
    [projects, areas, known],
  );
  const parsed = useMemo(() => safeParse(text, ctx, {}), [text, ctx]);
  const chips = useMemo(() => (text.trim() ? chipsFor(parsed, areas, projects) : []), [parsed, areas, projects, text]);

  const completions = useMemo<CompletionSource[]>(() => {
    const bare = (list: string[], marker: string) => [...new Set(list.map((t) => (t.startsWith(marker) ? t.slice(1) : t)).filter(Boolean))];
    return [
      { marker: '+', names: projects.filter((p) => p.status !== 'archived').map((p) => p.title), minChars: 0, maxItems: 8 },
      { marker: '!', names: areas.map((a) => a.name), minChars: 0, maxItems: 8 },
      { marker: '@', names: bare(known.contexts, '@'), minChars: 0, maxItems: 8 },
      { marker: '#', names: bare(known.tags, '#'), minChars: 1, maxItems: 8 },
    ];
  }, [projects, areas, known]);

  // position: 1-based place in today's pick; omitted, the task goes last.
  const submit = async (position?: number) => {
    if (!parsed.title.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const task = await quickAdd(parsed.title, parsed.props, parsed.newProject, position);
      setText('');
      setAdded(task.title);
      setTimeout(() => setAdded(null), 2500);
      field.current?.focus();
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey) return;
    // Enter adds last; Alt+Enter adds first; Alt+1…9 adds at that place in the pick.
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit(event.altKey ? 1 : undefined);
    } else if (event.altKey && !event.shiftKey && /^(Digit|Numpad)[1-9]$/.test(event.code)) {
      event.preventDefault();
      void submit(Number(event.code.slice(-1)));
    }
  };

  return (
    <div className={`quick-add${compact ? ' compact' : ''}`}>
      <div className="quick-add-row">
        <HighlightedField
          ref={field}
          value={text}
          onChange={setText}
          highlights={parsed.highlights}
          onKeyDown={onKeyDown}
          placeholder={placeholder ?? 'Add a task for today… (+Project @context due:fri)'}
          maxRows={3}
          ariaLabel="Quick add"
          completions={completions}
          datePicker={{ weekStart: 'monday' }}
          tabComplete
          disabled={!online}
          className="field-main"
        />
        <button className="btn btn-primary" onClick={() => void submit()} disabled={!online || saving || !parsed.title.trim()}>
          {saving ? 'Adding…' : 'Add'}
        </button>
      </div>
      {chips.length > 0 && <PreviewChips chips={chips} compact={compact} />}
      {error && <p className="error-text">{error}</p>}
      {added && <p className="ok-text small">Added “{added}” to today.</p>}
    </div>
  );
}
