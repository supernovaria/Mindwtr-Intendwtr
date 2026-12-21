// Mindwtr notes are Markdown. A small, safe renderer for what notes use:
// paragraphs, headings, bullet and numbered lists, task checkboxes (shown,
// not tickable), bold, italic, inline code and links. Builds React elements,
// never HTML strings.
import type React from 'react';
import { TextLink, linkParts } from './LinkedText';

export type Block =
  | { kind: 'paragraph'; lines: string[] }
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'item'; depth: number; marker: string; text: string; checked?: boolean };

const HEADING = /^(#{1,6})\s+(.*)$/;
const TASK = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/;
const BULLET = /^(\s*)[-*+]\s+(.*)$/;
const NUMBERED = /^(\s*)(\d+)[.)]\s+(.*)$/;

const depthOf = (indent: string) => Math.min(4, Math.floor(indent.replace(/\t/g, '  ').length / 2));

/** Splits a note into blocks, one per heading, list item or paragraph. */
export function parseBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  let paragraph: string[] | null = null;
  const end = () => {
    if (paragraph) blocks.push({ kind: 'paragraph', lines: paragraph });
    paragraph = null;
  };
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    let m: RegExpMatchArray | null;
    if (!line.trim()) end();
    else if ((m = line.match(HEADING))) {
      end();
      blocks.push({ kind: 'heading', level: m[1].length, text: m[2] });
    } else if ((m = line.match(TASK))) {
      end();
      blocks.push({ kind: 'item', depth: depthOf(m[1]), marker: '', text: m[3], checked: m[2] !== ' ' });
    } else if ((m = line.match(BULLET))) {
      end();
      blocks.push({ kind: 'item', depth: depthOf(m[1]), marker: '•', text: m[2] });
    } else if ((m = line.match(NUMBERED))) {
      end();
      blocks.push({ kind: 'item', depth: depthOf(m[1]), marker: `${m[2]}.`, text: m[3] });
    } else (paragraph ??= []).push(line);
  }
  end();
  return blocks;
}

export type Span = { text: string; style?: 'bold' | 'italic' | 'code' };

// Inline code first, then bold, then italic (an underscore only between non-word characters).
const INLINE = /`([^`\n]+)`|\*\*([^*\n]+?)\*\*|__([^_\n]+?)__|\*([^*\s][^*\n]*?)\*|(?<![\w])_([^_\n]+?)_(?![\w])/g;

/** Bold, italic and code in a run of text (links are found before this, so URLs stay whole). */
export function parseSpans(text: string): Span[] {
  const spans: Span[] = [];
  let last = 0;
  for (const m of text.matchAll(INLINE)) {
    if (m.index > last) spans.push({ text: text.slice(last, m.index) });
    if (m[1] !== undefined) spans.push({ text: m[1], style: 'code' });
    else if (m[2] !== undefined || m[3] !== undefined) spans.push({ text: m[2] ?? m[3], style: 'bold' });
    else spans.push({ text: m[4] ?? m[5], style: 'italic' });
    last = m.index + m[0].length;
  }
  if (last < text.length) spans.push({ text: text.slice(last) });
  return spans;
}

function Inline({ text }: { text: string }) {
  return (
    <>
      {linkParts(text).map((part, i) =>
        part.url ? (
          <TextLink key={i} url={part.url}>
            {part.text}
          </TextLink>
        ) : (
          parseSpans(part.text).map((span, j) => {
            const key = `${i}.${j}`;
            if (span.style === 'bold') return <strong key={key}>{span.text}</strong>;
            if (span.style === 'italic') return <em key={key}>{span.text}</em>;
            if (span.style === 'code') return <code key={key} className="md-code">{span.text}</code>;
            return <span key={key}>{span.text}</span>;
          })
        ),
      )}
    </>
  );
}

export function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={`markdown${className ? ` ${className}` : ''}`}>
      {parseBlocks(text).map((block, i): React.ReactNode => {
        if (block.kind === 'heading') return <div key={i} className={`md-heading md-h${Math.min(block.level, 3)}`}><Inline text={block.text} /></div>;
        if (block.kind === 'item') {
          return (
            <div key={i} className={`md-item${block.checked ? ' md-checked' : ''}`} style={{ paddingLeft: block.depth * 16 }}>
              <span className="md-marker" aria-hidden>{block.checked === undefined ? block.marker : block.checked ? '☑' : '☐'}</span>
              <span className="md-item-text"><Inline text={block.text} /></span>
            </div>
          );
        }
        return (
          <p key={i} className="md-p">
            {block.lines.map((line, j) => (
              <span key={j}>
                {j > 0 && <br />}
                <Inline text={line} />
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}
