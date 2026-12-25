import { expect, test } from 'vitest';
import type { NowContext } from './dates.ts';
import { MemoryStore } from './engine/store.ts';
import type { FilterEnv } from './filter.ts';
import type { Due, EntityMap, EntityType, Task, ViewOptions } from './types.ts';
import { arrange, defaultViewOptions, todayTasks, upcomingTasks } from './view.ts';

const ctx: NowContext = { now: '2026-12-25T12:00:00', tz: 'Europe/Berlin', week_start: 1, next_week: 1, weekend: 6, date_format: 'DMY' };
const store = new MemoryStore();
const put = <T extends EntityType>(type: T, entity: Partial<EntityMap[T]>) => store.put(type, entity as EntityMap[T]);
const env: FilterEnv = {
  store, user_id: 'me', ctx,
  users: [['me', 'Tim'], ['zoe', 'Zoe'], ['adam', 'Ädam']].map(([id, name]) => ({ id: id!, name: name!, email: '', avatar_file_id: null, is_deleted: false, status: null })),
};
const project = (id: string, order_key: string, parent_id: string | null = null, extra: Partial<EntityMap['project']> = {}) => {
  put('project', { id, name: id, owner_id: 'me', is_inbox: false, is_archived: false, workspace_id: null, folder_id: null, order_key, ...extra });
  put('project_member', { id: `${id}:me`, project_id: id, user_id: 'me', role: 'admin' });
  put('project_pref', { id: `${id}:me`, project_id: id, user_id: 'me', parent_id, order_key, is_archived: id === 'hidden' });
};
put('workspace', { id: 'ws', name: 'Team' });
project('team', 'Z1', null, { workspace_id: 'ws' });
project('b', 'a2');
project('a', 'a1');
project('a-child', 'a9', 'a');
project('inbox', 'z', null, { is_inbox: true });
project('old', 'a1', null, { is_archived: true });
project('hidden', 'a1');
put('section', { id: 's2', project_id: 'a', name: 'two', order_key: 'a2' });
put('section', { id: 's1', project_id: 'a', name: 'one', order_key: 'a1' });
put('label', { id: 'l1', user_id: 'me', name: 'zz', order_key: 'a1' });
put('label', { id: 'l2', user_id: 'me', name: 'mine', order_key: 'a2' });

const due = (date: string): Due => ({ date, timezone: date.endsWith('Z') ? 'UTC' : null, string: '', lang: 'en', is_recurring: false });
const deadline = (date: string) => ({ date, lang: 'en' as const });
let created = 0;
const task = (id: string, extra: Partial<Task> = {}): Task => {
  const created_at = `2026-06-01T10:00:${String(created++ % 60).padStart(2, '0')}.000Z`;
  const t: Task = {
    id, project_id: 'inbox', section_id: null, parent_id: null, content: id, description: '', priority: 4, labels: [], due: null, deadline: null,
    duration: null, assignee_id: null, assigned_by_id: null, created_by_id: 'me', order_key: 'a1', is_collapsed: false, checked: false,
    completed_at: null, completed_by_id: null, comment_count: 0, postponed_count: 0, completed_count: 0, created_at, updated_at: created_at, ...extra,
  };
  store.put('task', t);
  return t;
};
const show = (tasks: Task[], view: string, options: Partial<ViewOptions> = {}, e = env) =>
  arrange(tasks, { ...defaultViewOptions(view, 'me'), ...options }, e).map((g) => `${g.key}: ${g.tasks.map((t) => t.id).join(' ')}`);
const ids = (tasks: Task[]) => tasks.map((t) => t.id).join(' ');

test('default options', () => {
  expect(defaultViewOptions('project:x', 'me')).toMatchObject({ id: 'project:x:me', project_id: 'x', user_id: 'me', layout: 'list', sort_by: 'manual' });
  expect(defaultViewOptions('today', 'me')).toMatchObject({ id: 'today:me', project_id: null, sort_by: 'smart', group_by: 'none' });
});

test('Today and Upcoming contents', () => {
  const tasks = [
    task('overdue', { due: due('2026-12-20') }), task('today', { due: due('2026-12-25'), assignee_id: 'me' }),
    task('utc', { due: due('2026-12-25T23:30:00.000Z') }), // already the 26th in Berlin
    task('deadline', { deadline: deadline('2026-12-25') }), task('moved', { due: due('2026-12-27'), deadline: deadline('2026-12-25') }),
    task('zoe', { due: due('2026-12-25'), assignee_id: 'zoe' }), task('done', { due: due('2026-12-25'), checked: true }), task('none'),
    task('old', { due: due('2026-12-25'), project_id: 'old' }), task('hidden', { due: due('2026-12-25'), project_id: 'hidden' }),
    task('far', { due: due('2028-12-26') }),
  ];
  expect(ids(todayTasks(tasks, env))).toBe('overdue today deadline');
  expect(ids(upcomingTasks(tasks, env))).toBe('overdue today utc deadline moved');
  expect(show(upcomingTasks(tasks, env), 'upcoming')).toEqual(['overdue: overdue', '2026-12-25: deadline today', '2026-12-26: utc', '2026-12-27: moved']);
});

test('smart order: time, priority, deadline, personal order, creation', () => {
  const day = due('2026-12-25');
  const tasks = [
    task('new1', { due: day }), task('new2', { due: day }), task('sorted2', { due: day }), task('sorted1', { due: day }),
    task('dl', { due: day, deadline: deadline('2026-12-30') }), task('p1', { due: day, priority: 1 }),
    task('10h', { due: due('2026-12-25T10:00:00') }), task('9h', { due: due('2026-12-25T08:00:00.000Z') }), task('late', { due: due('2026-12-01') }),
  ];
  put('day_order', { id: 'sorted1:me', user_id: 'me', task_id: 'sorted1', order_key: 'a1' });
  put('day_order', { id: 'sorted2:me', user_id: 'me', task_id: 'sorted2', order_key: 'a2' });
  expect(show(tasks, 'today')).toEqual(['overdue: late', '2026-12-25: 9h 10h p1 dl sorted1 sorted2 new1 new2']);
  expect(show([...tasks].reverse(), 'today', { sort_by: 'manual' })).toEqual(['overdue: late', '2026-12-25: sorted1 sorted2 9h 10h p1 dl new1 new2']);
  expect(show(tasks.slice(0, 7), 'today', { sort_by: 'alphabetically', sort_dir: 'desc' })).toEqual(['2026-12-25: sorted2 sorted1 p1 new2 new1 dl 10h']);
});

test('project: manual order by section, sub-tasks after their parent', () => {
  const p = { project_id: 'a' };
  const tasks = [
    task('s2-1', { ...p, section_id: 's2' }), task('s1-2', { ...p, section_id: 's1', order_key: 'a2' }), task('s1-1', { ...p, section_id: 's1' }),
    task('x2', { ...p, order_key: 'a2' }), task('x1', { ...p, order_key: 'a1' }), task('x1-sub', { ...p, parent_id: 'x1', order_key: 'a7' }),
    task('x15', { ...p, order_key: 'a1V' }),
  ];
  expect(show(tasks, 'project:a')).toEqual([': x1 x1-sub x15 x2 s1-1 s1-2 s2-1']);
  expect(show([], 'project:a')).toEqual([': ']);
});

test('label and filter defaults', () => {
  const tasks = [
    task('b', { project_id: 'b' }), task('child', { project_id: 'a-child' }), task('a', { project_id: 'a', order_key: 'zz' }), task('team', { project_id: 'team' }),
    task('in'), task('dl', { deadline: deadline('2026-12-30') }), task('date', { due: due('2027-01-01') }), task('p2', { priority: 2 }),
  ];
  const label = [': p2 date dl in a child b team'];
  expect(show(tasks, 'label:x')).toEqual(label);
  put('filter', { id: 'plain', query: '##Work', lang: 'en' });
  put('filter', { id: 'dated', query: 'p1, (heute | überfällig)', lang: 'de' });
  put('filter', { id: 'broken', query: '((', lang: 'en' });
  expect(show(tasks, 'filter:plain')).toEqual(label);
  expect(show(tasks, 'filter:broken')).toEqual(label);
  expect(show(tasks, 'filter:dated')).toEqual([': dl date p2 b child a team in']);
});

test('sorting criteria and direction', () => {
  const tasks = [
    task('Öl', { priority: 2, due: due('2026-12-27'), assignee_id: 'zoe', labels: ['b'] }),
    task('* Zug', { priority: 1, assignee_id: 'adam', project_id: 'team' }),
    task('Ofen 10', { due: due('2026-12-26'), deadline: deadline('2026-12-26'), project_id: 'b', labels: ['c', 'a'] }),
    task('Ofen 9', { due: due('2026-12-26T10:00:00') }),
  ];
  const order = (sort_by: ViewOptions['sort_by'], sort_dir: 'asc' | 'desc' = 'asc') => show(tasks, 'label:x', { sort_by, sort_dir })[0]!.slice(2);
  expect(order('alphabetically')).toBe('Ofen 9 Ofen 10 Öl * Zug');
  expect(order('due_date')).toBe('Ofen 9 Ofen 10 Öl * Zug');
  expect(order('due_date', 'desc')).toBe('* Zug Öl Ofen 10 Ofen 9'); // undated first
  expect(order('priority')).toBe('* Zug Öl Ofen 9 Ofen 10');
  expect(order('priority', 'desc')).toBe('Ofen 9 Ofen 10 Öl * Zug'); // ties keep their direction
  expect(order('deadline')).toBe('Ofen 10 * Zug Öl Ofen 9');
  expect(order('assignee')).toBe('* Zug Öl Ofen 9 Ofen 10');
  expect(order('label')).toBe('Ofen 10 Öl * Zug Ofen 9');
  expect(order('project')).toBe('Öl Ofen 9 Ofen 10 * Zug');
  expect(order('workspace', 'desc')).toBe('* Zug Öl Ofen 9 Ofen 10');
  expect(order('added_date', 'desc')).toBe('Ofen 9 Ofen 10 * Zug Öl');
});

test('grouping', () => {
  const tasks = [
    task('1', { due: due('2026-12-24'), labels: ['mine', 'zz'], assignee_id: 'zoe', project_id: 'team', created_at: '2026-06-02T23:00:00.000Z' }),
    task('2', { due: due('2026-12-26'), labels: ['shared'], priority: 1, project_id: 'b' }),
    task('3', { deadline: deadline('2026-12-26'), assignee_id: 'adam', project_id: 'a' }),
  ];
  const by = (group_by: ViewOptions['group_by']) => show(tasks, 'label:x', { group_by });
  expect(by('due_date')).toEqual(['overdue: 1', '2026-12-26: 2', ': 3']);
  expect(by('deadline')).toEqual(['2026-12-26: 3', ': 2 1']);
  expect(by('label')).toEqual(['zz: 1', 'mine: 1', 'shared: 2', ': 3']);
  expect(by('priority')).toEqual(['1: 2', '4: 1 3']);
  expect(by('assignee')).toEqual(['adam: 3', 'zoe: 1', ': 2']);
  expect(by('project')).toEqual(['a: 3', 'b: 2', 'team: 1']);
  expect(by('workspace')).toEqual([': 2 3', 'ws: 1']);
  expect(by('added_date')).toEqual(['2026-06-03: 1', '2026-06-01: 2 3']);
  expect(arrange(tasks, { ...defaultViewOptions('label:x', 'me'), group_by: 'assignee' }, env)[0]!.title).toBe('Ädam');
});

test('display filters and completed tasks', () => {
  const tasks = [
    task('done', { checked: true, priority: 1, assignee_id: 'me' }), task('mine', { assignee_id: 'me', labels: ['a'], due: due('2026-12-25') }),
    task('zoe', { assignee_id: 'zoe', priority: 2, deadline: deadline('2026-12-20') }), task('free', { project_id: 'team', due: due('2026-12-20') }),
  ];
  const filtered = (filter: ViewOptions['filter'], show_completed = false) => show(tasks, 'label:x', { filter, show_completed })[0]!.slice(2);
  expect(filtered({})).toBe('zoe free mine');
  expect(filtered({}, true)).toBe('zoe free mine done');
  expect(filtered({ assignee: ['me'] }, true)).toBe('mine done');
  expect(filtered({ assignee: null })).toBe('free');
  expect(filtered({ assignee: ['me', ''] })).toBe('free mine');
  expect(filtered({ priority: [1, 2] })).toBe('zoe');
  expect(filtered({ label: ['a', 'b'] })).toBe('mine');
  expect(filtered({ workspace: ['ws'] })).toBe('free');
  expect(filtered({ workspace: [''], priority: [4] })).toBe('mine');
  expect(filtered({ due: 'today' })).toBe('mine');
  expect(filtered({ due: 'overdue' })).toBe('free');
  expect(filtered({ due: 'no date' })).toBe('zoe');
  expect(filtered({ deadline: 'overdue' })).toBe('zoe');
  expect(filtered({ deadline: 'no deadline' })).toBe('free mine');
});
