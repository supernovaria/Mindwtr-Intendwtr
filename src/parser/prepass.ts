// Pre-pass for the QuickAdd syntax extensions. Rewrites the raw input into a
// string core's parseQuickAdd understands, and keeps a map from every
// character of the rewritten string back to the raw input so highlight spans
// can point into what the user typed.
//
//   ` !1`..` !4`        removed here; applied as priority after core runs
//   `[label](url)`      replaced by the label (escaped, so it stays plain text)
//   bare `start:`/`due:`/`review:` get the leading `/` core expects
//   `!Project`/`!!Area`  become core's `+Project`/`!Area`; a typed `+` and an unknown
//                       `!name` are escaped (plain text)
//   date shorthands (`due:td`, `due:tmrw`) are spelled out for core

import type { TaskPriority } from '../../vendor/mindwtr-core/src/types';
import { parseQuickAddDateCommands } from '../../vendor/mindwtr-core/src/quick-add';
import { AREA_MARKER, ESCAPE_CHARS, PROJECT_MARKER, commandValueEnd, maskEscapes, normalizeName, unescapeText } from './text';

/** Short date values for start:/due:/review:, spelled out before core reads them. */
export const DATE_ALIASES: Record<string, string> = {
    td: 'today',
    tdy: 'today',
    tmrw: 'tomorrow',
    tmr: 'tomorrow',
};
const DATE_ALIAS_RE = new RegExp(String.raw`(?:^|\s)(\/?(?:start|due|review):)(${Object.keys(DATE_ALIASES).join('|')})(?=\s|$)`, 'gi');

/** The value with a shorthand (`td`, `tmrw`) spelled out; anything else unchanged. */
export const expandDateAlias = (value: string) => DATE_ALIASES[value.trim().toLowerCase()] ?? value;

export const SHORTHAND_PRIORITIES: Record<string, TaskPriority> = {
    '1': 'urgent',
    '2': 'high',
    '3': 'medium',
    '4': 'low',
};

export interface PrepassOptions {
    bareStart: boolean;
    bareDue: boolean;
    bareReview: boolean;
}

export interface MarkdownLink {
    rawStart: number;
    rawEnd: number;
    label: string;
    url: string;
    /** Where the label landed in the rewritten text. */
    textStart: number;
    textEnd: number;
}

/** The markers core itself reads. */
export const CORE_MARKERS = { area: '!', project: '+' } as const;

export interface NameMark {
    kind: 'area' | 'project';
    rawStart: number;
    /** The first word after the marker. */
    word: string;
}

export interface PrepassResult {
    text: string;
    /** map[i] = raw index of text[i]; map[text.length] = raw.length. */
    map: number[];
    markdownLinks: MarkdownLink[];
    priority?: { rawStart: number; rawEnd: number; value: TaskPriority };
    /** Every area/project token handed to core with core's marker. */
    nameMarks: NameMark[];
    bareStart?: { rawStart: number };
    bareDue?: { rawStart: number };
    bareReview?: { rawStart: number };
}

type OutChar = [string, number];

interface Edit {
    start: number;
    end: number;
    out: OutChar[];
    order: number;
    onPlaced?: (textStart: number, textEnd: number) => void;
}

const MARKDOWN_LINK_RE = /\[([^[\]\n]+)\]\(\s*((?:https?:\/\/|mailto:|www\.)[^\s()<>]+)\s*\)/gi;
const LINK_COMMAND_RE = /(?:^|\s)(\/link:)/gi;
const PRIORITY_SHORTHAND_RE = /(?:^|\s)(![1-4])(?=\s|$)/g;
const CORE_PRIORITY_RE = /(?:^|\s)\/priority:(?:low|medium|high|urgent)(?=[\s/]|$)/i;

function labelChars(raw: string, start: number, end: number): OutChar[] {
    const out: OutChar[] = [];
    for (let i = start; i < end; i += 1) {
        const ch = raw[i];
        // Escape every marker so core reads the label as literal title text.
        if (ESCAPE_CHARS.has(ch)) out.push(['\\', i]);
        out.push([ch, i]);
    }
    return out;
}

export function prepass(raw: string, options: PrepassOptions, now: Date, projectTitles: readonly string[]): PrepassResult {
    const masked = maskEscapes(raw);
    const edits: Edit[] = [];
    const markdownLinks: MarkdownLink[] = [];
    const mdRanges: Array<[number, number]> = [];
    let order = 0;

    // /link: commands swallow everything up to the next slash command, so a
    // markdown link placed after one would end up inside its URL. Such labels
    // are moved in front of the /link: command instead.
    const linkExtents: Array<{ commandStart: number; valueStart: number; end: number }> = [];
    for (const match of masked.matchAll(LINK_COMMAND_RE)) {
        const commandStart = (match.index ?? 0) + match[0].indexOf('/');
        const valueStart = commandStart + '/link:'.length;
        linkExtents.push({ commandStart, valueStart, end: commandValueEnd(masked, valueStart, 0) });
    }

    for (const match of raw.matchAll(MARKDOWN_LINK_RE)) {
        const start = match.index ?? 0;
        const end = start + match[0].length;
        if (start > 0 && raw[start - 1] === '\\') continue;
        // `/link:[label](url)` is core's own syntax; leave it to core.
        if (/\/link:$/i.test(raw.slice(Math.max(0, start - 6), start))) continue;
        const label = match[1];
        if (!label.trim()) continue;
        const labelStart = start + 1;
        const labelEnd = labelStart + label.length;
        const link: MarkdownLink = {
            rawStart: start,
            rawEnd: end,
            label: label.replace(/\s+/g, ' ').trim(),
            url: match[2],
            textStart: 0,
            textEnd: 0,
        };
        const onPlaced = (s: number, e: number) => {
            link.textStart = s;
            link.textEnd = e;
        };
        const extent = linkExtents.find((x) => start > x.valueStart && start < x.end);
        if (extent) {
            edits.push({ start, end, out: [], order: order++ });
            edits.push({
                start: extent.commandStart,
                end: extent.commandStart,
                out: [...labelChars(raw, labelStart, labelEnd), [' ', extent.commandStart]],
                order: order++,
                onPlaced: (s, e) => onPlaced(s, e - 1),
            });
        } else {
            edits.push({ start, end, out: labelChars(raw, labelStart, labelEnd), order: order++, onPlaced });
        }
        markdownLinks.push(link);
        mdRanges.push([start, end]);
    }

    const insideMarkdown = (index: number) => mdRanges.some(([s, e]) => index >= s && index < e);

    let priority: PrepassResult['priority'];
    if (!CORE_PRIORITY_RE.test(masked)) {
        for (const match of masked.matchAll(PRIORITY_SHORTHAND_RE)) {
            const rawStart = (match.index ?? 0) + match[0].indexOf('!');
            if (insideMarkdown(rawStart)) continue;
            priority = { rawStart, rawEnd: rawStart + 2, value: SHORTHAND_PRIORITIES[masked[rawStart + 1]] };
            edits.push({ start: rawStart, end: rawStart + 2, out: [], order: order++ });
            break;
        }
    }

    // `due:td` → `due:today`, `start:tmrw` → `start:tomorrow`. The spelled-out
    // characters all map back onto the shorthand, so highlights still fit.
    for (const match of masked.matchAll(DATE_ALIAS_RE)) {
        const valueStart = (match.index ?? 0) + match[0].length - match[2].length;
        if (insideMarkdown(valueStart)) continue;
        const word = DATE_ALIASES[match[2].toLowerCase()];
        const last = valueStart + match[2].length - 1;
        edits.push({
            start: valueStart,
            end: valueStart + match[2].length,
            out: [...word].map((ch, i): [string, number] => [ch, Math.min(valueStart + i, last)]),
            order: order++,
        });
    }

    const bare = (command: 'start' | 'due' | 'review'): { rawStart: number } | undefined => {
        if (new RegExp(String.raw`(?:^|\s)\/${command}:`, 'i').test(masked)) return undefined;
        const re = new RegExp(String.raw`(?:^|\s)(${command}:)(?=\S)`, 'gi');
        for (const match of masked.matchAll(re)) {
            const rawStart = (match.index ?? 0) + match[0].length - match[1].length;
            if (insideMarkdown(rawStart)) continue;
            edits.push({ start: rawStart, end: rawStart, out: [['/', rawStart]], order: order++ });
            return { rawStart };
        }
        return undefined;
    };
    const bareStart = options.bareStart ? bare('start') : undefined;
    const bareDue = options.bareDue ? bare('due') : undefined;
    const bareReview = options.bareReview ? bare('review') : undefined;

    // Build the rewritten text and its offset map.
    edits.sort((a, b) => a.start - b.start || (a.end - a.start) - (b.end - b.start) || a.order - b.order);
    let text = '';
    const map: number[] = [];
    let pos = 0;
    for (const edit of edits) {
        if (edit.start < pos) continue; // defensive: never apply overlapping edits
        for (; pos < edit.start; pos += 1) {
            text += raw[pos];
            map.push(pos);
        }
        const placedStart = text.length;
        for (const [ch, rawIndex] of edit.out) {
            text += ch;
            map.push(rawIndex);
        }
        edit.onPlaced?.(placedStart, text.length);
        pos = edit.end;
    }
    for (; pos < raw.length; pos += 1) {
        text += raw[pos];
        map.push(pos);
    }
    map.push(raw.length);

    // Splitting one command moves its trailing words in front of it, which can
    // land them inside an earlier command's value ("start:X due:Y test" puts
    // "test" after start:X), so repeat until nothing moves.
    const names = translateNames(text, map, markdownLinks, projectTitles);
    let current = { text: names.text, map: names.map };
    for (let pass = 0; pass < DATE_COMMANDS.length + 1; pass += 1) {
        const before = current.text;
        for (const command of DATE_COMMANDS) current = splitDateCommand(current.text, current.map, command, now, markdownLinks);
        if (current.text === before) break;
    }

    return { text: current.text, map: current.map, markdownLinks, priority, nameMarks: names.marks, bareStart, bareDue, bareReview };
}

// `!`/`!!` count only right before a name, so "wow !!" and "what !?" stay text.
const NAME_MARKER_RE = /(?<=^|\s)(?:!!?(?=[^\s!?/.,;:)])|\+)/g;
const VALUE_COMMAND_RE = /(?:^|\s)\/(?:link|note):/gi;
/** A closed quoted name, in the quote styles core's matchQuickAddQuotedName accepts. */
const QUOTED_NAME_RE = /^(?:"(?:\\.|[^"\\])*"|[“”][^"“”]*["“”]|„[^"“”]*["“”]|'[^']*'|[‘’][^’]*’)/u;
/** The words core would read as a bare project name (its `+Name` pattern). */
const BARE_NAME_RE = /^[^\s/]+(?:\s+(?![@#+/%])[^/\s]+)*/;

/**
 * Swap the area and project markers to the ones core knows, and escape what
 * should stay plain text: a typed `+`, and `!name` when no such project exists
 * ("this is !important" must not create one; `!"New project"` does). Runs after
 * the other edits, so slash commands are complete and markdown labels already
 * escaped.
 */
function translateNames(text: string, map: number[], markdownLinks: MarkdownLink[], projectTitles: readonly string[]):
    { text: string; map: number[]; marks: NameMark[] } {
    const masked = maskEscapes(text);
    const titles = projectTitles.map(normalizeName).filter(Boolean);
    const namesProject = (at: number) => {
        if (QUOTED_NAME_RE.test(text.slice(at))) return true;
        const words = BARE_NAME_RE.exec(masked.slice(at))?.[0] ?? '';
        const typed = normalizeName(unescapeText(text.slice(at, at + words.length)));
        return titles.some((title) => typed === title || typed.startsWith(`${title} `));
    };
    // Notes and links keep their text exactly as typed.
    const verbatim = Array.from(masked.matchAll(VALUE_COMMAND_RE)).map((m) => {
        const valueStart = (m.index ?? 0) + m[0].length;
        return [valueStart, commandValueEnd(masked, valueStart, 0)];
    });
    const marks: NameMark[] = [];
    const nextMap: number[] = [];
    const newIndexOf: number[] = [];
    let out = '';
    let pos = 0;
    let quotedEnd = 0;
    const copyTo = (end: number) => {
        for (; pos < end; pos += 1) {
            newIndexOf[pos] = out.length;
            out += text[pos];
            nextMap.push(map[pos]);
        }
    };
    for (const match of masked.matchAll(NAME_MARKER_RE)) {
        const at = match.index ?? 0;
        if (at < quotedEnd) continue; // inside a quoted name
        const marker = match[0];
        const nameStart = at + marker.length;
        // A UTC offset in a date value (`due:2026-10-30 14:00 +0200`) belongs to the date.
        if (marker === '+' && /^\+\d{2}:?\d{2}(?=\s|$)/.test(masked.slice(at))
            && /(?:^|\s)\/(?:start|due|review):/i.test(masked.slice(0, at))) continue;
        copyTo(at);
        const isName = !verbatim.some(([s, e]) => at >= s && at < e)
            && (marker === AREA_MARKER || (marker === PROJECT_MARKER && namesProject(nameStart)));
        if (isName) {
            const kind = marker === AREA_MARKER ? 'area' : 'project';
            marks.push({ kind, rawStart: map[at], word: /^\S*/.exec(text.slice(nameStart))![0] });
            out += CORE_MARKERS[kind];
            pos = nameStart;
            quotedEnd = nameStart + (QUOTED_NAME_RE.exec(text.slice(nameStart))?.[0].length ?? 0);
        } else {
            out += '\\';
        }
        nextMap.push(map[at]);
    }
    copyTo(text.length);
    nextMap.push(map[text.length]);
    for (const link of markdownLinks) {
        if (link.textEnd <= link.textStart) continue;
        link.textEnd = newIndexOf[link.textEnd - 1] + 1;
        link.textStart = newIndexOf[link.textStart];
    }
    return { text: out, map: nextMap, marks };
}

const DATE_COMMANDS = [
    ['start', 'startTime'],
    ['due', 'dueDate'],
    ['review', 'reviewAt'],
] as const;
const MAX_DATE_WORDS = 4;

/**
 * Core's date command value runs to the next slash command, so a date typed
 * first ("/due:friday call mom") fails as a whole. When neither the whole
 * value nor core's own fallback yields a date, end the command after the
 * longest word prefix (up to MAX_DATE_WORDS) that is a date, by moving the
 * remaining words in front of the command where core reads them as title.
 */
function splitDateCommand(
    text: string,
    map: number[],
    [command, field]: (typeof DATE_COMMANDS)[number],
    now: Date,
    markdownLinks: MarkdownLink[],
): { text: string; map: number[] } {
    const masked = maskEscapes(text);
    const match = new RegExp(String.raw`(?:^|\s)\/${command}:`, 'i').exec(masked);
    if (!match) return { text, map };
    const commandStart = match.index + match[0].indexOf('/');
    const valueStart = commandStart + command.length + 2;
    const valueEnd = commandValueEnd(masked, valueStart, 1);
    const value = text.slice(valueStart, valueEnd);
    if (parseQuickAddDateCommands(`/${command}:${value}`, now).props[field]) return { text, map };

    const words = Array.from(value.matchAll(/\S+/gu)).map((w) => ({
        start: valueStart + (w.index ?? 0),
        end: valueStart + (w.index ?? 0) + w[0].length,
    }));
    for (let k = Math.min(MAX_DATE_WORDS, words.length - 1); k >= 1; k -= 1) {
        const prefix = text.slice(words[0].start, words[k - 1].end);
        const parsed = parseQuickAddDateCommands(`/${command}:${prefix}`, now);
        if (!parsed.props[field] || parsed.title !== '') continue;

        const restStart = words[k].start;
        const order: number[] = [];
        const push = (from: number, to: number) => {
            for (let i = from; i < to; i += 1) order.push(i);
        };
        push(0, commandStart);
        push(restStart, valueEnd);
        order.push(-1); // separating space
        push(commandStart, restStart);
        push(valueEnd, text.length);

        const newIndexOf: number[] = [];
        let nextText = '';
        const nextMap: number[] = [];
        order.forEach((oldIndex, newIndex) => {
            if (oldIndex < 0) {
                nextText += ' ';
                nextMap.push(map[commandStart]);
            } else {
                nextText += text[oldIndex];
                nextMap.push(map[oldIndex]);
                newIndexOf[oldIndex] = newIndex;
            }
        });
        nextMap.push(map[text.length]);
        for (const link of markdownLinks) {
            if (link.textEnd <= link.textStart) continue;
            const s = newIndexOf[link.textStart];
            link.textEnd = newIndexOf[link.textEnd - 1] + 1;
            link.textStart = s;
        }
        return { text: nextText, map: nextMap };
    }
    return { text, map };
}

/** Map a [start, end) range of the rewritten text back to raw offsets. */
export function toRawRange(map: number[], start: number, end: number): [number, number] | null {
    if (end <= start) return null;
    const rawStart = map[start];
    const rawEnd = map[end - 1] + 1;
    return rawEnd > rawStart ? [rawStart, rawEnd] : null;
}
