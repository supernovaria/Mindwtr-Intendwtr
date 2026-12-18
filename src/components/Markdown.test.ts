import { describe, expect, it } from 'vitest';
import { parseBlocks, parseSpans } from './Markdown';

describe('parseBlocks', () => {
  it('reads headings, lists, tasks and paragraphs', () => {
    expect(parseBlocks('# Plan\nFirst line\nsecond line\n\n- a\n  - b\n1. one\n- [x] done\n- [ ] open')).toEqual([
      { kind: 'heading', level: 1, text: 'Plan' },
      { kind: 'paragraph', lines: ['First line', 'second line'] },
      { kind: 'item', depth: 0, marker: '•', text: 'a' },
      { kind: 'item', depth: 1, marker: '•', text: 'b' },
      { kind: 'item', depth: 0, marker: '1.', text: 'one' },
      { kind: 'item', depth: 0, marker: '', text: 'done', checked: true },
      { kind: 'item', depth: 0, marker: '', text: 'open', checked: false },
    ]);
  });
  it('a #tag is not a heading', () => {
    expect(parseBlocks('#tag here')).toEqual([{ kind: 'paragraph', lines: ['#tag here'] }]);
  });
});

describe('parseSpans', () => {
  it('reads bold, italic and code', () => {
    expect(parseSpans('a **b** *c* _d_ `e`')).toEqual([
      { text: 'a ' }, { text: 'b', style: 'bold' }, { text: ' ' }, { text: 'c', style: 'italic' },
      { text: ' ' }, { text: 'd', style: 'italic' }, { text: ' ' }, { text: 'e', style: 'code' },
    ]);
  });
  it('leaves snake_case and lone asterisks alone', () => {
    expect(parseSpans('my_file_name and 2 * 3')).toEqual([{ text: 'my_file_name and 2 * 3' }]);
  });
});
