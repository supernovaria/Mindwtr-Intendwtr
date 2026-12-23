// Ctrl+Z anywhere outside a text field takes back the last change made in this
// window, and a short notice says what was undone. In a text field Ctrl+Z
// stays the field's own undo. Other short notices (`say`) show in the same place.
import { useEffect, useState } from 'react';
import { onNotice } from '../state/notice';
import { onUndo, undoLast } from '../state/undo';
import { useStore } from '../state/store';

export function UndoKeys() {
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (text: string) => {
      setNotice(text);
      clearTimeout(timer);
      timer = setTimeout(() => setNotice(null), 2500);
    };
    const off = onUndo((label) => show(`Undone: ${label}`));
    const offNotice = onNotice(show);
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'z' || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      e.preventDefault();
      void undoLast().then(
        (label) => {
          if (label === null) show('Nothing to undo');
        },
        (error: unknown) => useStore.getState().reportError(`Couldn't undo: ${error instanceof Error ? error.message : String(error)}`),
      );
    };
    window.addEventListener('keydown', onKey);
    return () => {
      off();
      offNotice();
      clearTimeout(timer);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  if (!notice) return null;
  return (
    <div className="undo-notice" role="status">
      {notice}
    </div>
  );
}
