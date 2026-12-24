// Where a task can go in Mindwtr (a project or an area): the choices of the
// place picker, and the places used last.
import { AREA_MARKER, PROJECT_MARKER } from '../parser/text';
import { isSelectableProjectForTaskAssignment } from '../../vendor/mindwtr-core/src/project-utils';
import type { Area, Project, Task } from '../types';

/** `new`: a project to be made first. All empty: no project and no area. */
export type Place = { projectId: string } | { areaId: string } | { newProject: string; areaId?: string } | { none: true };

export interface PlaceOption {
  key: string;
  place: Place;
  label: string;
  color?: string;
  /** Under its area, in the full list. */
  indent?: boolean;
  /** The area a project is in, where the list doesn't show it. */
  hint?: string;
  current?: boolean;
  /** Starts a new part of the list. */
  divider?: boolean;
}

const keyOf = (p: Place) => ('projectId' in p ? `p:${p.projectId}` : 'newProject' in p ? 'new' : 'areaId' in p ? `a:${p.areaId}` : 'none');
const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** An open project with this name, if there is one. */
export const sameTitle = (projects: Project[], title: string) => projects.find((p) => isSelectableProjectForTaskAssignment(p) && fold(p.title.trim()) === fold(title.trim()));

/** The choices for this task: everything by area, or what matches the text (best first). */
export function placeOptions(task: Task, projects: Project[], areas: Area[], query: string, recent: string[]): PlaceOption[] {
  const open = projects.filter(isSelectableProjectForTaskAssignment).sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.title.localeCompare(b.title));
  const areaById = new Map(areas.map((a) => [a.id, a]));
  const currentKey = task.projectId ? `p:${task.projectId}` : task.areaId ? `a:${task.areaId}` : 'none';
  const withKey = (o: Omit<PlaceOption, 'key'>): PlaceOption => ({ ...o, key: keyOf(o.place), current: keyOf(o.place) === currentKey });
  const ofArea = (a: Area) => withKey({ place: { areaId: a.id }, label: a.name, color: a.color });
  const ofProject = (p: Project) => withKey({ place: { projectId: p.id }, label: p.title, color: p.color });
  const hinted = (p: Project) => ({ ...ofProject(p), hint: p.areaId ? areaById.get(p.areaId)?.name : undefined });

  // `!` only projects, `!!` only areas, as in quick add.
  const marker = /^\s*(!!?)/.exec(query)?.[1];
  const text = query.trim().replace(/^!!?\s*/, '');
  if (text || marker) {
    const q = fold(text);
    const rank = (label: string) => {
      const l = fold(label);
      return l === q ? 0 : l.startsWith(q) ? 1 : l.split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(q)) ? 2 : l.includes(q) ? 3 : 9;
    };
    const found = [...(marker === AREA_MARKER ? [] : open.map(hinted)), ...(marker === PROJECT_MARKER ? [] : areas.map(ofArea))]
      .map((o) => ({ o, r: rank(o.label) }))
      .filter((x) => x.r < 9)
      .sort((a, b) => a.r - b.r)
      .map((x) => x.o);
    if (!text || marker === AREA_MARKER || sameTitle(open, text)) return found;
    // A new project goes in the area the task is in now.
    const areaId = (task.projectId ? projects.find((p) => p.id === task.projectId)?.areaId : task.areaId) ?? undefined;
    const area = areaId ? areaById.get(areaId) : undefined;
    return [...found, withKey({ place: { newProject: text, ...(area ? { areaId: area.id } : {}) }, label: `New project “${text}”`, hint: area?.name, divider: found.length > 0 })];
  }

  const all: PlaceOption[] = [];
  for (const area of areas) all.push(ofArea(area), ...open.filter((p) => p.areaId === area.id).map((p) => ({ ...ofProject(p), indent: true })));
  const loose = open.filter((p) => !p.areaId || !areaById.has(p.areaId)).map(ofProject);
  if (loose.length) all.push({ ...loose[0], divider: all.length > 0 }, ...loose.slice(1));
  const last = recent
    .filter((k) => k !== currentKey)
    .map((k) => {
      const project = open.find((p) => `p:${p.id}` === k);
      const area = areas.find((a) => `a:${a.id}` === k);
      return project ? hinted(project) : area ? ofArea(area) : null;
    })
    .filter((o): o is PlaceOption => o !== null)
    .slice(0, 3)
    .map((o) => ({ ...o, key: `last:${o.key}` }));
  if (last.length && all.length) all[0] = { ...all[0], divider: true };
  const none = currentKey === 'none' ? [] : [withKey({ place: { none: true }, label: 'No project or area', divider: true })];
  return [...last, ...all, ...none];
}

const KEY = 'intendwtr.places';
export function recentPlaces(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
export function rememberPlace(key: string) {
  localStorage.setItem(KEY, JSON.stringify([key, ...recentPlaces().filter((k) => k !== key)].slice(0, 6)));
}
