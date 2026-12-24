import { describe, expect, it } from 'vitest';
import type { Area, Project, Task } from '../types';
import { placeOptions } from './places';

const areas = [{ id: 'w', name: 'Work' }, { id: 'h', name: 'Home' }] as Area[];
const projects = [
  { id: 'conf', title: 'Conference', status: 'active', order: 0, areaId: 'w' },
  { id: 'old', title: 'Old work', status: 'archived', order: 1, areaId: 'w' },
  { id: 'cafe', title: 'Café corner', status: 'active', order: 0, areaId: 'h' },
  { id: 'loose', title: 'Loose ends', status: 'someday', order: 0 },
] as Project[];
const task = (t: Partial<Task>) => ({ id: 't', title: 'T', ...t }) as Task;
const keys = (t: Partial<Task>, q = '', recent: string[] = []) => placeOptions(task(t), projects, areas, q, recent).map((o) => o.key);

describe('places for a task', () => {
  it('lists areas with their open projects, then projects without an area', () => {
    expect(keys({})).toEqual(['a:w', 'p:conf', 'a:h', 'p:cafe', 'p:loose']);
  });
  it('offers "neither" only when there is something to take away, and marks where it is', () => {
    expect(keys({ projectId: 'conf' }).at(-1)).toBe('none');
    expect(placeOptions(task({ projectId: 'conf' }), projects, areas, '', []).filter((o) => o.current).map((o) => o.key)).toEqual(['p:conf']);
  });
  it('puts the last used first, without the current one or ones that are gone', () => {
    expect(keys({ projectId: 'conf' }, '', ['p:conf', 'p:gone', 'p:old', 'a:h', 'p:cafe']).slice(0, 3)).toEqual(['last:a:h', 'last:p:cafe', 'a:w']);
  });
  it('finds without accents, best match first, and offers a new project in the same area', () => {
    expect(keys({}, 'cafe')).toEqual(['p:cafe', 'new']);
    expect(keys({}, 'co')).toEqual(['p:conf', 'p:cafe', 'new']);
    expect(placeOptions(task({ projectId: 'cafe' }), projects, areas, 'Balcony', [])[0].place).toEqual({ newProject: 'Balcony', areaId: 'h' });
    expect(keys({}, 'conference')).toEqual(['p:conf']); // already there: no second one
    expect(keys({}, '!')).toEqual(['p:cafe', 'p:conf', 'p:loose']);
    expect(keys({}, '!!ho')).toEqual(['a:h']);
    expect(keys({}, 'work')).toEqual(['a:w', 'new']);
  });
});
