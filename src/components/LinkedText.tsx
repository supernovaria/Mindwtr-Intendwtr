// Text with its links clickable: markdown links ([label](url)) and bare
// http(s) URLs. Links open in the default browser.
import type React from 'react';
import { bridge } from '../backend/transport';

export type TextPart = { text: string; url?: string };

const LINK = /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)|((?:https?:\/\/|www\.)[^\s<>"]+)/gi;
/** Punctuation that ends a sentence rather than the URL. */
const TRAILING = /[.,;:!?'"]+$/;

/** Splits text into plain runs and links. */
export function linkParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const m of text.matchAll(LINK)) {
    let start = m.index;
    let raw = m[0];
    let part: TextPart;
    if (m[1] !== undefined) {
      part = { text: m[1], url: m[2] };
    } else {
      let url = m[3];
      // A closing bracket the URL didn't open, and sentence punctuation, stay text.
      url = url.replace(TRAILING, '');
      while (url.endsWith(')') && (url.match(/\(/g)?.length ?? 0) < (url.match(/\)/g)?.length ?? 0)) url = url.slice(0, -1);
      url = url.replace(TRAILING, '');
      raw = url;
      part = { text: url, url: url.toLowerCase().startsWith('www.') ? `https://${url}` : url };
    }
    if (start > last) parts.push({ text: text.slice(last, start) });
    parts.push(part);
    last = start + raw.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

/** The links in a text, in order. */
export function linksIn(text: string): string[] {
  return linkParts(text).flatMap((p) => (p.url ? [p.url] : []));
}

export function openLink(url: string) {
  if (bridge) void bridge.openLink(url);
  else window.open(url, '_blank', 'noopener');
}

/** A link that opens in the default browser. */
export function TextLink({ url, children }: { url: string; children: React.ReactNode }) {
  return (
    <a
      className="text-link"
      href={url}
      title={url}
      onClick={(e: React.MouseEvent) => {
        // Never tick a checklist item or start a drag: just open the link.
        e.preventDefault();
        e.stopPropagation();
        openLink(url);
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </a>
  );
}

export function LinkedText({ text }: { text: string }) {
  return (
    <>
      {linkParts(text).map((p, i) =>
        p.url ? (
          <TextLink key={i} url={p.url}>
            {p.text}
          </TextLink>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
