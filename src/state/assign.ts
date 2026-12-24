// Typing where a task belongs while renaming it: `!Project`, `!!Area`,
// `@context`, `#tag`, as in quick add. Only these four, and only what is newly
// typed: a "#3" or "@home" that was in the title before stays part of it.
import { isSelectableProjectForTaskAssignment } from '../../vendor/mindwtr-core/src/project-utils';
import type { HighlightSpan } from '../capture';
import { AREA_MARKER, PROJECT_MARKER } from '../parser/text';
import type { Area, Project, Task } from '../types';
import type { Place } from './places';

export interface Assigned {
  /** What is left as the title; '' when only assignments were typed. */
  title: string;
  contexts: string[];
  tags: string[];
  place?: Place;
  /** A project that would be made. */
  newProject?: string;
  highlights: HighlightSpan[];
}

export interface AssignContext {
  projects: Project[];
  areas: Area[];
  /** With their marker, as Mindwtr stores them. */
  contexts: string[];
  tags: string[];
}

const fold = (s: string) => s.toLocaleLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');
const QUOTED = /^"((?:\\.|[^"\\])+)"(?=\s|$)/u;
const LABEL = /^\p{L}[\p{L}\p{N}_-]*(?:\/[\p{L}\p{N}_-]+)*(?=[\s,.;:!?]|$)/u;

/** The longest known name the text starts with, so `!Conference prep` works without quotes. */
function knownAt<T>(text: string, list: T[], nameOf: (x: T) => string): { item: T; length: number } | null {
  let best: { item: T; length: number } | null = null;
  for (const item of list) {
    const name = nameOf(item);
    if (!name || name.length <= (best?.length ?? 0)) continue;
    if (fold(text.slice(0, name.length)) === fold(name) && /^(?:$|[\s,.;:!?])/.test(text.slice(name.length))) best = { item, length: name.length };
  }
  return best;
}

/**
 * `makeNew: false` (the field was left without Enter): a half-typed name isn't
 * made into a new project, context or tag; it stays as text.
 */
export function parseAssign(text: string, before: Pick<Task, 'title' | 'projectId' | 'areaId'>, ctx: AssignContext, makeNew = true): Assigned {
  const projects = ctx.projects.filter(isSelectableProjectForTaskAssignment);
  const bareWord = (w: string) => w.replace(/[,.;:!?]+$/, '');
  const old = new Set(before.title.split(/\s+/).map(bareWord));
  const contexts: string[] = [];
  const tags: string[] = [];
  const spans: HighlightSpan[] = [];
  let project: { id: string; title: string } | undefined;
  let newProject: string | undefined;
  let area: Area | undefined;

  for (const match of text.matchAll(/(?<=^|\s)(?:!!?(?=[^\s!?/.,;:)])|[@#])/gu)) {
    const start = match.index;
    if (spans.some((s) => start < s.end)) continue;
    const marker = match[0];
    const rest = text.slice(start + marker.length);
    if (old.has(bareWord(marker + (rest.match(/^\S*/)?.[0] ?? '')))) continue;
    const quoted = QUOTED.exec(rest);
    const name = quoted?.[1].replace(/\\(.)/g, '$1');
    const target = name ?? rest;
    const use = (length: number, kind: HighlightSpan['kind']) => spans.push({ start, end: start + marker.length + (quoted ? quoted[0].length : length), kind });
    const whole = <T>(found: { item: T; length: number } | null) => (found && (name === undefined || found.length === name.length) ? found : null);
    if (marker === PROJECT_MARKER) {
      const found = whole(knownAt(target, projects, (p) => p.title));
      if (found) {
        project = found.item;
        newProject = undefined;
        use(found.length, 'project');
      } else if (name && makeNew) {
        // Only in quotes: "this is !important" makes no project.
        newProject = name;
        project = undefined;
        use(name.length, 'project');
      }
    } else if (marker === AREA_MARKER) {
      const found = whole(knownAt(target, ctx.areas, (a) => a.name));
      if (found) {
        area = found.item;
        use(found.length, 'area');
      }
    } else {
      const known = marker === '@' ? ctx.contexts : ctx.tags;
      const found = whole(knownAt(target, known, (k) => (k.startsWith(marker) ? k.slice(1) : k)));
      const typed = name ?? LABEL.exec(rest)?.[0];
      const value = found?.item ?? (typed && makeNew ? marker + typed : undefined);
      if (!value) continue;
      const list = marker === '@' ? contexts : tags;
      if (!list.includes(value)) list.push(value);
      use(found?.length ?? typed!.length, marker === '@' ? 'context' : 'tag');
    }
  }

  let title = '';
  let at = 0;
  for (const s of spans) {
    title += text.slice(at, s.start);
    at = s.end;
    if (/[,.;:!?]/.test(text[at] ?? '')) title = title.trimEnd();
  }
  title = (title + text.slice(at)).trim();
  if (spans.length) title = title.replace(/\s+/g, ' ');

  // A project already says its area; typed together, the area is where a new project goes.
  const currentArea = before.projectId ? ctx.projects.find((p) => p.id === before.projectId)?.areaId : before.areaId;
  const newArea = area?.id ?? (ctx.areas.some((a) => a.id === currentArea) ? currentArea : undefined);
  const place: Place | undefined = project
    ? { projectId: project.id }
    : newProject
      ? { newProject, ...(newArea ? { areaId: newArea } : {}) }
      : area && !(before.projectId && area.id === currentArea) // its project is in that area already
        ? { areaId: area.id }
        : undefined;
  return { title, contexts, tags, place, newProject, highlights: spans };
}
