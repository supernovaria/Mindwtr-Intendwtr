// A title that turns into a plain text field on double-click. Enter or leaving
// the field saves; Esc cancels. Used for task titles and work-block names.
import { useEffect, useRef, useState } from 'react';
import type React from 'react';

export function EditableTitle({
  value,
  onSave,
  className,
  disabled,
  as: Tag = 'span',
}: {
  value: string;
  onSave: (next: string) => void;
  className?: string;
  /** e.g. offline: editing is off, the title stays plain text. */
  disabled?: boolean;
  as?: 'span' | 'p';
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    if (!editing) return;
    input.current?.focus();
    input.current?.select();
  }, [editing]);

  const finish = (save: boolean) => {
    if (done.current) return;
    done.current = true;
    setEditing(false);
    const next = text.trim();
    if (save && next && next !== value) onSave(next);
  };

  // Keep clicks, drags and keys inside the field from reaching rows, sortable lists or buttons around it.
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  if (editing) {
    return (
      <input
        ref={input}
        className={`title-input ${className ?? ''}`}
        value={text}
        aria-label="Title"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') finish(true);
          if (e.key === 'Escape') finish(false);
        }}
        onBlur={() => finish(true)}
        onClick={stop}
        onDoubleClick={stop}
        onPointerDown={stop}
        onMouseDown={stop}
      />
    );
  }

  return (
    <Tag
      className={className}
      title={disabled ? undefined : 'Double-click to rename'}
      onDoubleClick={(e) => {
        if (disabled) return;
        e.stopPropagation();
        e.preventDefault();
        done.current = false;
        setText(value);
        setEditing(true);
      }}
    >
      {value}
    </Tag>
  );
}
