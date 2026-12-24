// Renaming a task: the title as a text field that also takes !Project, !!Area,
// @context and #tag, with the same suggestions as quick add.
import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { parseAssign, type AssignContext } from '../state/assign';
import { rememberPlace } from '../state/places';
import { useStore } from '../state/store';
import type { Task } from '../types';
import { HighlightedField, type HighlightedFieldHandle } from './HighlightedField';
import { PreviewChips } from './PreviewChips';
import { useKnown } from './useKnown';

/**
 * `makeNew: false` (the field was left without Enter, or it shows no preview):
 * names that don't exist yet stay as text.
 */
export function saveTitle(text: string, before: Task, known: AssignContext, makeNew: boolean) {
  if (text.trim() === before.title) return;
  void useStore.getState().editTask(before.id, parseAssign(text, before, known, makeNew)).then((key) => {
    if (key) rememberPlace(key);
  });
}

/** A title is being edited (the taskbar panel stays open for it). */
export const useTitleEditing = create<{ open: number }>(() => ({ open: 0 }));

export function TitleField({ task, className, onClose }: { task: Task; className?: string; onClose: () => void }) {
  const known = useKnown();
  const [text, setText] = useState(task.title);
  // What it was when this opened: a change from elsewhere mustn't turn old words into assignments.
  const [before] = useState(task);
  const field = useRef<HighlightedFieldHandle>(null);
  const done = useRef(false);
  const parsed = useMemo(() => parseAssign(text, before, known), [text, before, known]);
  useEffect(() => field.current?.select(0, before.title.length), [before]);

  useEffect(() => {
    useTitleEditing.setState((s) => ({ open: s.open + 1 }));
    return () => useTitleEditing.setState((s) => ({ open: s.open - 1 }));
  }, []);

  const finish = (how: 'enter' | 'left' | 'cancel') => {
    if (done.current) return;
    done.current = true;
    onClose();
    if (how !== 'cancel') saveTitle(text, before, known, how === 'enter');
  };
  // Keep clicks, drags and keys inside the field from reaching rows, sortable lists or buttons around it.
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div
      className={`title-field ${className ?? ''}`}
      onClick={stop}
      onDoubleClick={stop}
      onPointerDown={stop}
      onMouseDown={(e) => {
        e.stopPropagation();
        if (!(e.target instanceof HTMLTextAreaElement)) e.preventDefault(); // a hint or chip doesn't take the focus
      }}
      onKeyDown={stop}
      onBlur={(e) => {
        // Still the active element: only the window lost the focus (another app), so keep it open.
        if (e.target !== document.activeElement && !e.currentTarget.contains(e.relatedTarget)) finish('left');
      }}
    >
      <HighlightedField
        ref={field}
        value={text}
        onChange={(next) => setText(next.replace(/\s*\n\s*/g, ' '))}
        highlights={parsed.highlights}
        maxRows={4}
        ariaLabel="Title"
        completions={known.completions}
        quiet={text === before.title}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return;
          e.preventDefault();
          finish(e.key === 'Enter' ? 'enter' : 'cancel');
        }}
      />
      {parsed.newProject && <PreviewChips chips={[{ key: 'new', label: 'New project', value: parsed.newProject }]} compact />}
    </div>
  );
}
