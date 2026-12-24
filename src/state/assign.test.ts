import { describe, expect, it } from 'vitest';
import type { Area, Project, Task } from '../types';
import { parseAssign } from './assign';

const known = {
  areas: [{ id: 'h', name: 'Home' }, { id: 'w', name: 'Work' }] as Area[],
  projects: [
    { id: 'conf', title: 'Conference prep', status: 'active', areaId: 'w' },
    { id: 'con', title: 'Con', status: 'active' },
    { id: 'old', title: 'Old', status: 'archived' },
  ] as Project[],
  contexts: ['@phone', '@work/calls'],
  tags: ['#Slow'],
};
const parse = (text: string, before: Partial<Task> = {}, makeNew = true) => {
  const { title, contexts, tags, place } = parseAssign(text, { title: 'Call Sam', ...before }, known, makeNew);
  return { title, ...(contexts.length ? { contexts } : {}), ...(tags.length ? { tags } : {}), ...(place ? { place } : {}) };
};

describe('assigning while renaming', () => {
  it('takes all four out of the title', () => {
    expect(parse('Call Sam !con @phone #slow')).toEqual({ title: 'Call Sam', contexts: ['@phone'], tags: ['#Slow'], place: { projectId: 'con' } });
    expect(parse('Call !!home Sam, soon')).toEqual({ title: 'Call Sam, soon', place: { areaId: 'h' } });
  });
  it('reads names with spaces, quoted or not, and nested contexts', () => {
    expect(parse('Call Sam !Conference prep now').title).toBe('Call Sam now');
    expect(parse('Call Sam !"Conference prep" @work/calls')).toEqual({ title: 'Call Sam', contexts: ['@work/calls'], place: { projectId: 'conf' } });
  });
  it('leaves what was in the title before, numbers, and unknown names and a typed + alone', () => {
    expect(parse('Fix #slow C# at +49 30 #3 !soon !!soon wow !! +con a+b', { title: 'Fix #slow' })).toEqual({ title: 'Fix #slow C# at +49 30 #3 !soon !!soon wow !! +con a+b' });
  });
  it('keeps an old word when only the punctuation next to it changed', () => {
    expect(parse('Fix #slow, then test', { title: 'Fix #slow' })).toEqual({ title: 'Fix #slow, then test' });
    expect(parse('Ask @phone', { title: 'Ask @phone, @bob' })).toEqual({ title: 'Ask @phone' });
  });
  it('an area its project is in already does not take it out of the project', () => {
    expect(parse('Call Sam !!Work', { projectId: 'conf' })).toEqual({ title: 'Call Sam' });
    expect(parse('Call Sam !!Home', { projectId: 'conf' })).toEqual({ title: 'Call Sam', place: { areaId: 'h' } });
  });
  it('makes new ones only on Enter, a project in the area typed or the one it is in', () => {
    expect(parse('Call Sam !"Balcony" #new')).toEqual({ title: 'Call Sam', tags: ['#new'], place: { newProject: 'Balcony' } });
    expect(parse('Call Sam !"Balcony"', { projectId: 'conf' }).place).toEqual({ newProject: 'Balcony', areaId: 'w' });
    expect(parse('Call Sam !"Balcony" !!Home', { projectId: 'conf' }).place).toEqual({ newProject: 'Balcony', areaId: 'h' });
    expect(parse('Call Sam !"Balc" #ne @phone', {}, false)).toEqual({ title: 'Call Sam !"Balc" #ne', contexts: ['@phone'] });
  });
  it('gives no title when only assignments were typed', () => {
    expect(parse('!con')).toEqual({ title: '', place: { projectId: 'con' } });
  });
});
