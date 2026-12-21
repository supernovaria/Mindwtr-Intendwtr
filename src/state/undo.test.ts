import { beforeEach, describe, expect, it } from 'vitest';
import { canUndo, clearUndo, recordUndo, undoLast, undoRecorder, withoutRecording } from './undo';

describe('undo', () => {
  beforeEach(() => clearUndo());

  it('takes back the newest change first', async () => {
    const log: string[] = [];
    recordUndo('a', () => log.push('undo a'));
    recordUndo('b', () => log.push('undo b'));
    expect(await undoLast()).toBe('b');
    expect(await undoLast()).toBe('a');
    expect(await undoLast()).toBeNull();
    expect(log).toEqual(['undo b', 'undo a']);
  });

  it("doesn't record what an undo changes", async () => {
    recordUndo('complete', () => recordUndo('reopen', () => undefined)); // the inverse action starts inside undo
    await undoLast();
    expect(canUndo()).toBe(false);
  });

  it('suppresses only what an action starts synchronously; the decision is taken when it starts', async () => {
    let late: (() => void) | undefined;
    withoutRecording(() => {
      const record = undoRecorder(); // an action started by undo
      late = () => record('from undo', () => undefined);
    });
    recordUndo('user, right after', () => undefined); // not swallowed
    late!(); // the undo-started action finishing later still records nothing
    expect(await undoLast()).toBe('user, right after');
    expect(canUndo()).toBe(false);
  });

  it('ignores Ctrl+Z while an undo is still running', async () => {
    let finish!: () => void;
    recordUndo('a', () => undefined);
    recordUndo('slow', () => new Promise<void>((r) => (finish = r)));
    const first = undoLast();
    expect(await undoLast()).toBe('busy');
    finish();
    expect(await first).toBe('slow');
    expect(await undoLast()).toBe('a');
  });
});
