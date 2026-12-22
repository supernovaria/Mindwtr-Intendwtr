// "Which project or area?": a small searchable list for one task. In triage it
// opens next to what was clicked; in the strip it is part of the content, since
// that window is only as big as what is in it.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { placeOptions, recentPlaces, rememberPlace, type PlaceOption } from '../state/places';
import { useStore } from '../state/store';
import type { Task } from '../types';
import { Icon } from './icons';

interface Placing {
  taskId: string;
  /** What was clicked, and the row it is in. */
  at: { left: number; top: number; bottom: number };
  row: HTMLElement | null;
}
export const usePlacing = create<{ placing: Placing | null }>(() => ({ placing: null }));

export function openPlaces(taskId: string, anchor: HTMLElement | null) {
  if (useStore.getState().connection !== 'online') return;
  void useStore.getState().refresh(true); // projects made in Mindwtr a moment ago
  const row = anchor?.closest<HTMLElement>('.candidate, .pick-item') ?? null;
  const target = anchor === row ? (row?.querySelector<HTMLElement>('.task-title') ?? anchor) : anchor;
  const r = target?.getBoundingClientRect();
  usePlacing.setState({ placing: { taskId, row, at: r ? { left: r.left, top: r.top, bottom: r.bottom } : { left: 40, top: 80, bottom: 80 } } });
}

/** P on a focused task row. */
export const isPlaceKey = (e: React.KeyboardEvent) => e.key.toLowerCase() === 'p' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey && !e.repeat;

const GAP = 4;
const EDGE = 8;

export function PlacePickerHost({ inline = false }: { inline?: boolean }) {
  const placing = usePlacing((s) => s.placing);
  const task = useStore((s) => s.tasks.find((t) => t.id === placing?.taskId));
  // The task went away (done or deleted elsewhere) while choosing.
  useEffect(() => {
    if (placing && !task) usePlacing.setState({ placing: null });
  }, [placing, task]);
  return placing && task ? <PlacePicker key={placing.taskId} task={task} placing={placing} inline={inline} /> : null;
}

function PlacePicker({ task, placing, inline }: { task: Task; placing: Placing; inline: boolean }) {
  const projects = useStore((s) => s.projects);
  const areas = useStore((s) => s.areas);
  const [query, setQuery] = useState('');
  const [recent] = useState(recentPlaces);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const options = useMemo(() => placeOptions(task, projects, areas, query, recent), [task, projects, areas, query, recent]);
  const selected = Math.min(at, options.length - 1);

  const close = (refocus: boolean) => {
    usePlacing.setState({ placing: null });
    // Back to the row. It can have moved to another project's list, or into a folded one: then the next row.
    const { row, taskId } = placing;
    const next = row?.nextElementSibling as HTMLElement | null;
    const back = () => setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      const again = row?.isConnected ? row : document.querySelector<HTMLElement>(`.candidates [data-task="${CSS.escape(taskId)}"]`);
      (again ?? (next?.isConnected ? next : null))?.focus({ preventScroll: true });
    }, 60);
    if (!refocus || inline) return () => undefined;
    back();
    return back;
  };
  const choose = (option: PlaceOption | undefined) => {
    if (!option) return;
    const back = close(true);
    if (option.current) return;
    void useStore.getState().moveToPlace(task.id, option.place).then((key) => {
      if (key) rememberPlace(key);
      back(); // a new project takes a moment, and moves the row then
    });
  };

  // Below what was clicked, or above it where there is more room.
  const [pos, setPos] = useState<React.CSSProperties>({ opacity: 0 }); // not hidden: the field takes the focus right away
  useLayoutEffect(() => {
    if (inline || !box.current) return;
    const place = () => {
      const below = window.innerHeight - placing.at.bottom - GAP - EDGE;
      const above = placing.at.top - GAP - EDGE;
      const down = below >= 320 || below >= above;
      setPos({
        left: Math.max(EDGE, Math.min(placing.at.left, window.innerWidth - box.current!.offsetWidth - EDGE)),
        maxHeight: Math.min(380, down ? below : above),
        ...(down ? { top: placing.at.bottom + GAP } : { bottom: window.innerHeight - placing.at.top + GAP }),
      });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [inline, placing]);

  // In the strip: a click elsewhere closes it, and so does going to another app
  // (it would keep the taskbar panel open). Triage has a backdrop for this.
  useEffect(() => {
    if (!inline) return;
    const shut = () => usePlacing.setState({ placing: null });
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) shut();
    };
    window.addEventListener('pointerdown', onDown, true);
    // The right-click menu that opened it can still be handing the focus back.
    const later = setTimeout(() => window.addEventListener('blur', shut), 400);
    return () => {
      clearTimeout(later);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('blur', shut);
    };
  }, [inline]);
  useEffect(() => {
    list.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [selected, query]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Escape') close(true);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (options.length) setAt((selected + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
    } else if (e.key === 'Enter') {
      if (!e.repeat) choose(options[selected]);
    } else if (e.key === 'Tab') close(true);
    else return e.stopPropagation();
    e.preventDefault();
    e.stopPropagation();
  };

  const panel = (
    <div ref={box} className={`places${inline ? ' inline' : ''}`} style={inline ? undefined : pos} role="dialog" aria-label={`Project or area for ${task.title}`} onKeyDown={onKeyDown}>
      <input
        className="places-search"
        autoFocus
        role="combobox"
        aria-expanded
        aria-controls="places-list"
        aria-activedescendant={options.length ? `place-${selected}` : undefined}
        aria-label="Project or area"
        placeholder="Project or area"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setAt(0);
        }}
      />
      <div className="places-list" id="places-list" role="listbox" ref={list}>
        {options.map((o, i) => (
          <button
            key={o.key}
            id={`place-${i}`}
            type="button"
            role="option"
            tabIndex={-1}
            aria-selected={i === selected}
            className={`place${i === selected ? ' active' : ''}${o.indent ? ' indent' : ''}${o.divider ? ' divider' : ''}`}
            onMouseMove={() => i !== selected && setAt(i)}
            onClick={() => choose(o)}
          >
            {'newProject' in o.place ? <Icon name="plus" size={12} weight={2.2} /> : <span className="dot" style={{ background: o.color ?? 'transparent' }} />}
            <span className="place-label">{o.label}</span>
            {o.hint && <span className="place-hint">{o.hint}</span>}
            {o.current && <Icon name="check" size={14} weight={2.2} />}
          </button>
        ))}
      </div>
    </div>
  );
  if (inline) return panel;
  return (
    <>
      {/* Takes the click, so closing this doesn't also pick the task under it. */}
      <div className="places-back" onPointerDown={(e) => e.preventDefault()} onClick={() => close(true)} onContextMenu={(e) => { e.preventDefault(); close(true); }} />
      {panel}
    </>
  );
}
