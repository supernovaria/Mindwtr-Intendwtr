import { beforeEach, describe, expect, it } from 'vitest';
import { canUndo, clearUndo, recordUndo, undoLast, withoutRecording } from './undo';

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
    recordUndo('complete', () => recordUndo('reopen', () => undefined));
    await undoLast();
    expect(canUndo()).toBe(false);
  });

  it('records nothing inside withoutRecording, including after an await', async () => {
    await withoutRecording(async () => {
      await Promise.resolve();
      recordUndo('inner', () => undefined);
    });
    expect(canUndo()).toBe(false);
    recordUndo('outer', () => undefined);
    expect(canUndo()).toBe(true);
  });
});
