import { beforeEach, describe, expect, test } from 'vitest';
import type { Due, Task } from '../types.ts';
import { baseViewOptions } from './defaults.ts';
import { COMMANDS, execute, inverse, MemoryStore } from './index.ts';
import { World } from './world.ts';

const timed: Due = { date: '2026-12-28T09:00:00', timezone: null, string: '28 Dec 09:00', lang: 'en', is_recurring: false };
const daily: Due = { date: '2026-12-25', timezone: null, string: 'every day', lang: 'en', is_recurring: true };

let w: World;
beforeEach(() => {
  w = new World('ann', 'bob', 'cleo');
  ann('project_add', { id: 'p', name: 'Project' });
});
const ann = (type: string, args: object) => w.run('ann', type, args);
const bob = (type: string, args: object) => w.run('bob', type, args);
const add = (id: string, args: object = {}) => ann('task_add', { id, content: id, project_id: 'p', ...args });
const task = (id: string) => w.get('task', id);
const code = (run: () => unknown) => {
  const before = w.dump();
  try { run(); } catch (e) {
    expect(w.dump()).toBe(before);
    return (e as { code: string }).code;
  }
  return 'ok';
};
const open = (...ids: string[]) => ids.map((id) => !task(id).checked);
/** root > a > b, plus c below root */
const tree = () => { add('root'); add('a', { parent_id: 'root' }); add('b', { parent_id: 'a' }); add('c', { parent_id: 'root' }); };

describe('arguments', () => {
  test.each<[string, string, object, string?]>([
    ['unknown field', 'task_add', { id: 'x', content: 'x', admin: true }],
    ['prototype key', 'task_add', JSON.parse('{"id":"x","content":"x","__proto__":{"a":1}}')],
    ['prototype id', 'task_add', { id: '__proto__', content: 'x' }],
    ['prototype emoji', 'comment_react', { id: 'c', emoji: '__proto__' }],
    ['prototype map', 'task_duplicate', { id: 't', new_ids: JSON.parse('{"__proto__":"x"}') }],
    ['missing content', 'task_add', { id: 'x' }],
    ['blank content', 'task_add', { id: 'x', content: '  ' }],
    ['long content', 'task_add', { id: 'x', content: 'x'.repeat(501) }, 'limit'],
    ['id with colon', 'task_add', { id: 'x:y', content: 'x' }],
    ['taken id', 'task_add', { id: 't', content: 'x' }, 'conflict'],
    ['priority', 'task_update', { id: 't', priority: 5 }],
    ['priority as text', 'task_update', { id: 't', priority: '1' }],
    ['labels', 'task_update', { id: 't', labels: 'x' }],
    ['label length', 'task_update', { id: 't', labels: ['x'.repeat(61)] }, 'limit'],
    ['label count', 'task_update', { id: 't', labels: Array.from({ length: 101 }, String) }, 'limit'],
    ['order key', 'task_update', { id: 't', order_key: 'a1' }],
    ['order key format', 'task_reorder', { items: [{ id: 't', order_key: 'a0' }] }],
    ['server fields', 'task_update', { id: 't', checked: true }],
    ['impossible date', 'task_update', { id: 't', due: { ...timed, date: '2026-02-30' } }],
    ['impossible time', 'task_update', { id: 't', due: { ...timed, date: '2026-02-20T25:00:00' } }],
    ['fixed without zone', 'task_update', { id: 't', due: { ...timed, date: '2026-02-20T08:00:00Z' } }],
    ['zone without fixed', 'task_update', { id: 't', due: { ...timed, timezone: 'Europe/Berlin' } }],
    ['unknown zone', 'task_update', { id: 't', due: { ...timed, date: '2026-02-20T08:00:00Z', timezone: 'Mars/Base' } }],
    ['broken rule', 'task_update', { id: 't', due: { ...daily, string: 'gibberish' } }],
    ['deadline', 'task_update', { id: 't', deadline: { date: '2026-02-20T10:00:00', lang: 'en' } }, 'limit'],
    ['duration', 'task_update', { id: 't', duration: { amount: 0, unit: 'minute' } }],
    ['args no object', 'task_add', []],
    ['empty comment', 'comment_add', { id: 'x', task_id: 't', content: ' ' }],
    ['two comment targets', 'comment_add', { id: 'x', task_id: 't', project_id: 'p', content: 'x' }],
    ['creator role', 'project_member_update', { id: 'p', user_id: 'bob', role: 'creator' }],
    ['colour', 'project_update', { id: 'p', color: 'pink' }],
    ['view key', 'view_options_set', { view: 'nowhere', layout: 'list' }],
    ['nested view value', 'view_options_set', { view: 'today', filter: { evil: 1 } }],
    ['settings value', 'settings_update', { week_start: 0 }],
    ['settings id', 'settings_update', { user_id: 'bob' }],
    ['public without token', 'project_update', { id: 'p', access: 'public' }],
    ['guessable token', 'project_update', { id: 'p', access: 'public', public_token: 'short' }],
  ])('%s', (_name, type, args, expected = 'invalid') => {
    add('t');
    ann('comment_add', { id: 'c', task_id: 't', content: 'x' });
    expect(code(() => ann(type, args))).toBe(expected);
  });

  test('unknown commands, also inherited names', () => {
    for (const type of ['nothing', 'constructor', '__proto__']) expect(code(() => ann(type, {}))).toBe('unknown_command');
    expect(() => execute(w.store, { uuid: 'a b', type: 'task_add', args: {} }, w.ctx('ann'))).toThrow('uuid');
    expect(COMMANDS).toContain('task_add');
  });
});

describe('completing', () => {
  test('a parent completes everything below, once', () => {
    tree();
    ann('task_complete', { id: 'c' });
    const events = ann('task_complete', { id: 'root' });
    expect(open('root', 'a', 'b', 'c')).toEqual([false, false, false, false]);
    expect(events.map((e) => [e.type, e.object_id])).toEqual([['task.completed', 'root'], ['task.completed', 'a'], ['task.completed', 'b']]);
    expect(w.store.list('completion', {})).toHaveLength(4);
    expect(ann('task_complete', { id: 'root' })).toEqual([]);
    expect(code(() => ann('task_update', { id: 'a', content: 'x' }))).toBe('conflict');
    expect(code(() => add('new', { parent_id: 'a' }))).toBe('conflict');
  });

  test('reopening restores ancestors at the end and removes the completions', () => {
    tree();
    add('other');
    ann('task_complete', { id: 'root' });
    ann('task_uncomplete', { id: 'b' });
    expect(open('root', 'a', 'b', 'c')).toEqual([true, true, true, false]);
    expect(task('root').order_key > task('other').order_key).toBe(true);
    expect(task('b')).toMatchObject({ completed_at: null, completed_by_id: null, completed_count: 0 });
    expect(w.store.list('completion', {}).map((c) => c.task_id)).toEqual(['c']);
  });

  test('uncompletable tasks', () => {
    add('root');
    add('star', { content: '* Star', parent_id: 'root' });
    expect(code(() => ann('task_complete', { id: 'star' }))).toBe('invalid');
    ann('task_complete', { id: 'root' });
    expect(task('star').checked).toBe(true);
  });

  test('completion time: never in the future', () => {
    add('t');
    add('u');
    ann('task_complete', { id: 't', completed_at: '2026-12-20T10:00:00Z' });
    ann('task_complete', { id: 'u', completed_at: '2030-01-01T10:00:00Z' });
    expect(task('t').completed_at).toBe('2026-12-20T10:00:00.000Z');
    expect(task('u').completed_at).toBe(new Date(w.now).toISOString());
  });

  test('an occurrence advances the date, leaves a completion and resets sub-tasks', () => {
    add('t', { due: daily });
    add('sub', { parent_id: 't' });
    add('deep', { parent_id: 'sub' });
    ann('task_complete', { id: 'sub' });
    const { events, completion } = w.complete('ann', 't');
    expect(task('t')).toMatchObject({ checked: false, completed_count: 1, due: { date: '2026-12-26', string: 'every day' } });
    expect(open('sub', 'deep')).toEqual([true, true]);
    expect(w.get('completion', completion)).toMatchObject({ is_occurrence: true, due: daily, task_id: 't', user_id: 'ann' });
    expect(events).toHaveLength(1);
    ann('task_complete', { id: 'sub' });
    ann('task_complete', { id: 't', reset_subtasks: false });
    expect(open('sub')).toEqual([false]);
    ann('settings_update', { reset_subtasks: false });
    ann('task_complete', { id: 't' });
    expect(open('sub')).toEqual([false]);
    ann('task_complete', { id: 't', forever: true });
    expect(task('t')).toMatchObject({ checked: true, due: { string: 'every day' } });
  });

  test('the same occurrence completed on two devices counts once', () => {
    add('t', { due: daily });
    const seen = { id: 't', due_date: '2026-12-25' };
    const undoFirst = w.undoable('ann', 'task_complete', seen);
    const before = w.dump();
    const late = w.command('task_complete', seen);
    expect(inverse(w.store, late, w.ctx('ann'))).toEqual([]);
    expect(execute(w.store, late, w.ctx('ann')).events).toEqual([]);
    expect(ann('task_complete', { id: 't', due_date: null })).toEqual([]);
    expect(w.dump()).toBe(before);
    undoFirst();
    expect(task('t')).toMatchObject({ due: daily, completed_count: 0 });
    // The second device undoes a completion that never took effect.
    expect(code(() => ann('restore_occurrence', { id: 't', completion_id: `${late.uuid}:t` }))).toBe('not_found');
    ann('task_complete', { ...seen, due_date: '2020-01-01', forever: true });
    expect(task('t').checked).toBe(true);
    add('once', { due: timed });
    ann('task_complete', { id: 'once', due_date: '2020-01-01' });
    expect(task('once').checked).toBe(true);
    expect(code(() => ann('task_complete', { id: 't', due_date: 'today' }))).toBe('invalid');
  });

  test('a late sync gives the date the device had', () => {
    add('t', { due: { ...daily, date: '2026-12-20' } });
    ann('task_complete', { id: 't', completed_at: '2026-12-20T10:00:00Z' });
    expect(task('t').due!.date).toBe('2026-12-21');
  });

  test('restore_occurrence only with an own completion of this task', () => {
    add('t', { due: daily });
    add('u', { due: daily });
    const { completion } = w.complete('ann', 't');
    expect(code(() => ann('restore_occurrence', { id: 'u', completion_id: completion }))).toBe('not_found');
    w.member('p', 'bob', 'admin');
    expect(code(() => bob('restore_occurrence', { id: 't', completion_id: completion }))).toBe('not_found');
    ann('restore_occurrence', { id: 't', completion_id: completion, due: { ...daily, date: '2020-01-01' } });
    expect(task('t').due).toEqual(daily);
  });
});

describe('dates and reminders', () => {
  const reminders = (task_id: string) => w.store.list('reminder', { task_id });
  test('automatic reminder', () => {
    ann('settings_update', { auto_reminder: 30 });
    add('t', { due: { ...timed, date: '2026-12-28' } });
    expect(reminders('t')).toEqual([]);
    ann('task_update', { id: 't', due: timed });
    expect(reminders('t')).toMatchObject([{ type: 'relative', minute_offset: 30, is_auto: true, user_id: 'ann' }]);
    ann('task_update', { id: 't', due: { ...timed, date: '2026-12-29T09:00:00' } });
    ann('task_update', { id: 't', due: null });
    ann('task_update', { id: 't', due: timed });
    expect(reminders('t')).toHaveLength(1);
    add('past', { due: { ...timed, date: '2026-12-25T12:10:00' } }); // 30 minutes before is over
    expect(reminders('past')).toEqual([]);
    ann('settings_update', { auto_reminder: null });
    add('off', { due: timed });
    expect(reminders('off')).toEqual([]);
  });

  test('reminder types', () => {
    add('t', { due: timed });
    add('allday', { due: { ...timed, date: '2026-12-28' } });
    const r = (args: object) => code(() => ann('reminder_add', { id: 'r', task_id: 't', ...args }));
    expect(r({ type: 'relative' })).toBe('invalid');
    expect(r({ type: 'relative', minute_offset: 5, due: timed })).toBe('invalid');
    expect(r({ type: 'relative', minute_offset: 5, task_id: 'allday' })).toBe('invalid');
    expect(r({ type: 'absolute', due: { ...timed, date: '2026-12-28' } })).toBe('invalid');
    expect(r({ type: 'absolute', due: timed, is_urgent: true })).toBe('ok');
    expect(code(() => ann('reminder_update', { id: 'r', minute_offset: 5 }))).toBe('invalid');
  });

  test('postpone', () => {
    const postponed = (due: Due) => {
      const id = `t${w.n}`;
      add(id, { due });
      ann('task_postpone', { id });
      expect(task(id).postponed_count).toBe(1);
      return task(id).due!.date;
    };
    expect(postponed({ ...timed, date: '2026-12-25' })).toBe('2026-12-26');
    expect(postponed({ ...timed, date: '2026-12-20T09:00:00' })).toBe('2026-12-26T09:00:00');
    expect(postponed(timed)).toBe('2026-12-29T09:00:00');
    expect(postponed({ ...timed, date: '2026-12-28T08:00:00.000Z', timezone: 'Europe/Berlin' })).toBe('2026-12-29T08:00:00.000Z');
    expect(postponed({ ...daily, date: '2026-12-20', string: 'every monday' })).toBe('2026-12-26'); // overdue: tomorrow
    expect(postponed({ ...daily, date: '2026-12-28', string: 'every monday' })).toBe('2027-01-04');
    add('none');
    expect(code(() => ann('task_postpone', { id: 'none' }))).toBe('invalid');
  });
});

describe('moving tasks', () => {
  test('depth and cycles', () => {
    tree();
    add('d3', { parent_id: 'b' });
    add('d4', { parent_id: 'd3' });
    expect(code(() => add('d5', { parent_id: 'd4' }))).toBe('limit');
    expect(code(() => ann('task_move', { id: 'c', parent_id: 'd4' }))).toBe('limit');
    expect(code(() => ann('task_move', { id: 'a', parent_id: 'd3' }))).toBe('invalid');
    expect(code(() => ann('task_move', { id: 'a', parent_id: 'a' }))).toBe('invalid');
    add('top');
    expect(code(() => ann('task_move', { id: 'root', parent_id: 'top' }))).toBe('limit');
    ann('task_move', { id: 'a', parent_id: 'top' });
    expect(task('a').parent_id).toBe('top');
  });

  test('into another project: subtree, attached rows and people', () => {
    ann('project_add', { id: 'p2', name: 'Two' });
    ann('section_add', { id: 's2', project_id: 'p2', name: 'S' });
    for (const user of ['bob', 'cleo']) w.member('p', user, 'read_write');
    w.member('p2', 'cleo', 'read_write');
    tree();
    ann('task_update', { id: 'root', assignee_id: 'cleo' });
    ann('task_update', { id: 'a', assignee_id: 'bob' });
    ann('task_update', { id: 'b', due: timed });
    bob('reminder_add', { id: 'r-bob', task_id: 'b', type: 'relative', minute_offset: 1 });
    ann('comment_add', { id: 'c1', task_id: 'b', content: 'x', notify_user_ids: ['bob', 'cleo'] });
    ann('task_move', { id: 'root', section_id: 's2' });
    for (const id of ['root', 'a', 'b', 'c']) expect(task(id)).toMatchObject({ project_id: 'p2', section_id: 's2' });
    expect(task('root').assignee_id).toBe('cleo');
    expect(task('a')).toMatchObject({ assignee_id: null, assigned_by_id: null, parent_id: 'root' });
    expect(w.has('reminder', 'r-bob')).toBe(false);
    expect(w.store.list('reminder', { task_id: 'b' })).toMatchObject([{ user_id: 'ann', project_id: 'p2' }]);
    expect(w.get('comment', 'c1')).toMatchObject({ project_id: 'p2', notify_user_ids: ['cleo'] });
  });

  test('not out of a team', () => {
    ann('workspace_add', { id: 'ws', name: 'Team' });
    ann('project_add', { id: 'tp', name: 'T', workspace_id: 'ws' });
    ann('section_add', { id: 'ts', project_id: 'tp', name: 'T' });
    add('t', { project_id: 'tp' });
    expect(code(() => ann('task_move', { id: 't', project_id: 'p' }))).toBe('forbidden');
    expect(code(() => ann('section_move', { id: 'ts', project_id: 'p' }))).toBe('forbidden');
    add('mine');
    ann('task_move', { id: 'mine', project_id: 'tp' });
    expect(task('mine').project_id).toBe('tp');
  });

  test('assignees need a shared project', () => {
    add('t');
    expect(code(() => ann('task_update', { id: 't', assignee_id: 'ann' }))).toBe('invalid');
    w.member('p', 'bob', 'read_write');
    expect(ann('task_update', { id: 't', assignee_id: 'bob' }).map((e) => e.type)).toEqual(['task.updated', 'task.assigned']);
    expect(task('t').assigned_by_id).toBe('ann');
    ann('project_member_remove', { id: 'p', user_id: 'bob' });
    expect(task('t').assignee_id).toBe(null);
  });
});

test('order: append, duplicate directly below, delete with everything attached', () => {
  add('t1');
  add('t2');
  add('sub', { parent_id: 't1', due: timed, description: 'text' });
  add('done', { parent_id: 't1' });
  ann('task_complete', { id: 'done' });
  ann('comment_add', { id: 'c', task_id: 't1', content: 'x' });
  ann('task_duplicate', { id: 't1', new_ids: { t1: 'copy' } });
  const uuid = `cmd-${w.n}`;
  expect([task('t1'), task('copy'), task('t2')].map((t) => t.order_key)).toEqual([task('t1'), task('copy'), task('t2')].map((t) => t.order_key).sort());
  expect(task('copy').comment_count).toBe(0);
  expect(w.store.list('task', { parent_id: 'copy' })).toMatchObject([{ id: `${uuid}:sub`, content: 'sub', description: 'text' }]);
  expect(w.store.list('comment', { task_id: 'copy' })).toEqual([]);
  expect(ann('task_delete', { id: 't1' }).map((e) => e.object_id).sort()).toEqual(['done', 'sub', 't1']);
  for (const type of ['comment', 'completion', 'reminder'] as const)
    expect(w.store.list(type, {}).filter((r) => ['t1', 'sub', 'done'].includes(r.task_id!))).toEqual([]);
});

describe('sections', () => {
  beforeEach(() => {
    ann('section_add', { id: 's', project_id: 'p', name: 'S' });
    add('t', { section_id: 's' });
    add('sub', { parent_id: 't' });
  });
  test('sub-tasks share the section', () => {
    expect(task('sub').section_id).toBe('s');
    ann('task_move', { id: 't', project_id: 'p' });
    expect(task('sub').section_id).toBe(null);
  });
  test('archive completes, unarchive does not reopen, reopening a task does unarchive', () => {
    ann('section_archive', { id: 's' });
    expect(open('t', 'sub')).toEqual([false, false]);
    expect(code(() => add('x', { section_id: 's' }))).toBe('conflict');
    ann('section_unarchive', { id: 's' });
    expect(open('t')).toEqual([false]);
    ann('section_archive', { id: 's' });
    ann('task_uncomplete', { id: 'sub' });
    expect(w.get('section', 's')).toMatchObject({ is_archived: false, archived_at: null });
    expect(open('t', 'sub')).toEqual([true, true]);
  });
  test('move, duplicate, delete', () => {
    ann('project_add', { id: 'p2', name: 'Two' });
    ann('section_move', { id: 's', project_id: 'p2' });
    expect(task('sub')).toMatchObject({ project_id: 'p2', section_id: 's' });
    ann('section_duplicate', { id: 's', new_ids: { s: 's-new', t: 't-new', sub: 'sub-new' } });
    expect(w.get('section', 's-new')).toMatchObject({ name: 'Copy of S', project_id: 'p2' });
    expect(task('sub-new')).toMatchObject({ parent_id: 't-new', section_id: 's-new' });
    ann('task_complete', { id: 't' });
    ann('section_delete', { id: 's' });
    expect(['t', 'sub'].map((id) => w.has('task', id))).toEqual([false, false]);
    expect(w.has('task', 't-new')).toBe(true);
  });
});

describe('projects', () => {
  test('tree: depth, cycles, archive with descendants, unarchive alone', () => {
    ann('project_add', { id: 'p2', name: '2', parent_id: 'p' });
    ann('project_add', { id: 'p3', name: '3', parent_id: 'p2' });
    expect(code(() => ann('project_add', { id: 'p4', name: '4', parent_id: 'p3' }))).toBe('limit');
    expect(code(() => ann('project_pref_update', { id: 'p', parent_id: 'p3' }))).toBe('invalid');
    ann('project_add', { id: 'q', name: 'q' });
    expect(code(() => ann('project_pref_update', { id: 'p', parent_id: 'q' }))).toBe('limit');
    ann('project_pref_update', { id: 'p2', parent_id: 'q' });
    ann('project_pref_update', { id: 'p2', parent_id: 'p' });
    ann('project_archive', { id: 'p' });
    const archived = () => ['p', 'p2', 'p3'].map((id) => w.get('project_pref', `${id}:ann`).is_archived);
    expect(archived()).toEqual([true, true, true]);
    expect(code(() => add('x'))).toBe('conflict');
    ann('project_unarchive', { id: 'p2' });
    expect(archived()).toEqual([true, false, true]);
    expect(w.get('project_pref', 'p2:ann').parent_id).toBe(null);
  });

  test('archiving a shared personal project is private', () => {
    w.member('p', 'bob', 'read_write');
    bob('project_archive', { id: 'p' });
    expect(w.get('project', 'p').is_archived).toBe(false);
    expect(code(() => add('x'))).toBe('ok');
  });

  test('delete removes own descendants, keeps those of others', () => {
    ann('project_add', { id: 'child', name: 'c', parent_id: 'p' });
    bob('project_add', { id: 'foreign', name: 'f' });
    w.member('foreign', 'ann', 'read_write');
    ann('project_pref_update', { id: 'foreign', parent_id: 'p' });
    add('t', { due: timed });
    ann('comment_add', { id: 'c', project_id: 'p', content: 'x' });
    ann('view_options_set', { view: 'project:p', layout: 'board' });
    ann('project_delete', { id: 'p' });
    expect(w.has('project', 'child')).toBe(false);
    expect(w.get('project_pref', 'foreign:ann').parent_id).toBe(null);
    for (const type of ['task', 'comment', 'reminder', 'view_options'] as const) expect(w.store.list(type, {})).toEqual([]);
  });

  test('the Inbox stays', () => {
    for (const [type, args] of [
      ['project_delete', {}], ['project_archive', {}], ['project_update', { name: 'x' }], ['project_duplicate', { new_ids: { 'inbox-ann': 'x' } }],
      ['project_update', { access: 'public', public_token: 'x'.repeat(32) }],
    ] as const) expect(code(() => ann(type, { id: 'inbox-ann', ...args }))).toBe('forbidden');
    ann('workspace_add', { id: 'ws', name: 'T' });
    expect(code(() => ann('project_move_to_workspace', { id: 'inbox-ann', workspace_id: 'ws' }))).toBe('forbidden');
    expect(code(() => ann('project_leave', { id: 'inbox-ann' }))).toBe('conflict');
    ann('task_add', { id: 'x', content: 'x' });
    expect(task('x').project_id).toBe('inbox-ann');
  });

  test('duplicate', () => {
    ann('section_add', { id: 's', project_id: 'p', name: 'S' });
    add('t', { section_id: 's' });
    add('done');
    ann('task_complete', { id: 'done' });
    ann('view_options_set', { view: 'project:p', layout: 'board' });
    ann('settings_update', { lang: 'de' });
    ann('project_duplicate', { id: 'p', new_ids: { p: 'q', s: 'qs', t: 'qt' } });
    expect(w.get('project', 'q')).toMatchObject({ name: 'Kopie von Project', owner_id: 'ann' });
    expect(w.get('project_member', 'q:ann').role).toBe('creator');
    expect(w.store.list('task', { project_id: 'q' })).toMatchObject([{ id: 'qt', section_id: 'qs' }]);
    expect(w.get('view_options', 'project:q:ann')).toMatchObject({ view: 'project:q', project_id: 'q', layout: 'board' });
  });

  test('leaving passes the project on', () => {
    expect(code(() => ann('project_leave', { id: 'p' }))).toBe('conflict');
    w.member('p', 'bob', 'edit_only');
    w.member('p', 'cleo', 'admin');
    ann('project_leave', { id: 'p' });
    expect(w.get('project', 'p').owner_id).toBe('cleo');
    expect(w.get('project_member', 'p:cleo').role).toBe('creator');
    expect(w.has('project_pref', 'p:ann')).toBe(false);
  });

  test('public token', () => {
    const token = 'a'.repeat(36);
    ann('project_update', { id: 'p', access: 'public', public_token: token });
    expect(code(() => bob('project_add', { id: 'b', name: 'b', access: 'public', public_token: token }))).toBe('conflict');
    ann('project_update', { id: 'p', name: 'x' });
    expect(w.get('project', 'p').public_token).toBe(token);
    ann('project_update', { id: 'p', access: 'restricted' });
    expect(w.get('project', 'p').public_token).toBe(null);
  });
});

describe('teams', () => {
  beforeEach(() => {
    ann('workspace_add', { id: 'ws', name: 'Team' });
    w.teamMember('ws', 'cleo', 'member');
  });
  test('moving a tree makes a folder and guests, and back', () => {
    ann('project_add', { id: 'child', name: 'Child', parent_id: 'p' });
    w.member('p', 'bob', 'read_write');
    ann('project_move_to_workspace', { id: 'p', workspace_id: 'ws' });
    const [folder] = w.store.list('folder', {});
    expect(folder).toMatchObject({ name: 'Project', workspace_id: 'ws' });
    for (const id of ['p', 'child']) expect(w.get('project', id)).toMatchObject({ workspace_id: 'ws', folder_id: folder!.id, access: 'team' });
    expect(w.get('project_pref', 'child:ann').parent_id).toBe(null);
    expect(w.get('workspace_member', 'ws:bob').role).toBe('guest');
    ann('folder_delete', { id: folder!.id });
    expect(w.get('project', 'p').folder_id).toBe(null);
    ann('project_move_to_personal', { id: 'p' });
    expect(w.get('project', 'p')).toMatchObject({ workspace_id: null, access: 'restricted' });
    expect(w.has('workspace_member', 'ws:bob')).toBe(false);
  });
  test('no guests allowed', () => {
    w.member('p', 'bob', 'read_write');
    ann('workspace_update', { id: 'ws', allow_guests: false });
    expect(code(() => ann('project_move_to_workspace', { id: 'p', workspace_id: 'ws' }))).toBe('conflict');
  });
  test('default collaborators, last admin, removal', () => {
    ann('workspace_update', { id: 'ws', default_collaborator_ids: ['cleo'] });
    ann('project_add', { id: 'tp', name: 'T', workspace_id: 'ws' });
    expect(w.get('project_member', 'tp:cleo').role).toBe('read_write');
    w.run('cleo', 'project_add', { id: 'own', name: 'Own', workspace_id: 'ws', access: 'restricted' });
    add('t', { project_id: 'tp', assignee_id: 'cleo' });
    expect(code(() => ann('workspace_leave', { id: 'ws' }))).toBe('conflict');
    expect(code(() => ann('workspace_member_update', { id: 'ws', user_id: 'ann', role: 'member' }))).toBe('conflict');
    ann('workspace_update', { id: 'ws', invite_token: 'i'.repeat(40) });
    ann('workspace_member_remove', { id: 'ws', user_id: 'cleo' });
    expect(w.get('workspace', 'ws').invite_token).toBe(null); // cleo knows the link
    expect(task('t').assignee_id).toBe(null);
    expect(w.get('project', 'own').owner_id).toBe('ann'); // nobody else was in it
    expect(w.get('workspace', 'ws').default_collaborator_ids).toEqual([]);
    const [event] = ann('workspace_delete', { id: 'ws' });
    expect(event).toMatchObject({ type: 'project.deleted' });
    expect(w.has('project', 'tp')).toBe(false);
  });
});

test('ending the editing of a template keeps projects that were moved below it', () => {
  ann('template_add', { id: 'tpl', name: 'T', csv: 'TYPE,CONTENT\n' });
  ann('project_add', { id: 'edit', name: 'T', template_id: 'tpl' });
  ann('project_add', { id: 'real', name: 'Real', parent_id: 'edit' });
  ann('project_delete', { id: 'edit' });
  expect(w.has('project', 'edit')).toBe(false);
  expect(w.get('project_pref', 'real:ann').parent_id).toBe(null);
});

describe('labels, filters, comments', () => {
  test('rename and delete reach the tasks', () => {
    ann('label_add', { id: 'l', name: 'home' });
    expect(code(() => ann('label_add', { id: 'l2', name: 'home' }))).toBe('conflict');
    expect(code(() => ann('label_add', { id: 'l2', name: 'Home' }))).toBe('ok');
    add('t', { labels: ['a', 'home', 'home'] });
    ann('view_options_set', { view: 'label:home', layout: 'board' });
    ann('label_update', { id: 'l', name: 'house' });
    expect(task('t').labels).toEqual(['a', 'house']);
    expect(w.get('view_options', 'label:house:ann').view).toBe('label:house');
    ann('label_delete', { id: 'l', cascade: false });
    expect(task('t').labels).toEqual(['a', 'house']);
    ann('label_rename_shared', { name: 'house', new_name: 'a' });
    expect(task('t').labels).toEqual(['a']);
    ann('label_delete_shared', { name: 'a' });
    expect(task('t').labels).toEqual([]);
  });
  test('unreadable filter queries are rejected', () => {
    expect(code(() => ann('filter_add', { id: 'f', name: 'f', query: 'today &' }))).toBe('invalid');
    ann('filter_add', { id: 'f', name: 'f', query: 'heute', lang: 'de' });
    expect(code(() => ann('filter_update', { id: 'f', query: '(p1' }))).toBe('invalid');
    expect(code(() => ann('filter_update', { id: 'f', query: 'p1 | überfällig' }))).toBe('ok');
  });
  test('a new label name reaches filters and settings, undo restores them exactly', () => {
    ann('label_add', { id: 'l', name: 'home' });
    ann('filter_add', { id: 'f', name: 'f', query: '(@home | %Home ) & !@home*, @house' });
    ann('filter_add', { id: 'g', name: 'g', query: 'search: @home & #home' });
    bob('filter_add', { id: 'b', name: 'b', query: '@home' });
    ann('settings_update', { home_view: 'workspace:w1', nav_bar: ['workspace:w1', 'browse'] });
    expect(() => ann('view_options_set', { view: 'workspace:w1', layout: 'board' })).toThrow();
    ann('settings_update', { home_view: 'label:home', nav_bar: ['today', 'label:home', 'browse'] });
    ann('view_options_set', { view: 'label:home', layout: 'board' });
    const state = () => w.dump('filter', 'label', 'user_settings', 'view_options');
    const before = state();
    const undo = w.undoable('ann', 'label_update', { id: 'l', name: 'house' });
    expect(w.get('filter', 'f').query).toBe('(@house | %house ) & !@home*, @house');
    expect(w.get('filter', 'g').query).toBe('search: @home & #home');
    expect(w.get('filter', 'b').query).toBe('@home');
    expect(w.get('user_settings', 'ann')).toMatchObject({ home_view: 'label:house', nav_bar: ['today', 'label:house', 'browse'] });
    undo();
    expect(state()).toBe(before);
    ann('label_add', { id: 'l2', name: 'Home' }); // "@home" still finds this one
    ann('label_update', { id: 'l', name: 'house' });
    expect(w.get('filter', 'f').query).toContain('(@home |');
  });
  test('a new project name reaches filters', () => {
    ann('filter_add', { id: 'f', name: 'f', query: '#project & !##Project, @project' });
    const undo = w.undoable('ann', 'project_update', { id: 'p', name: 'A & B' });
    expect(w.get('filter', 'f').query).toBe('#A \\& B & !##A \\& B, @project');
    undo();
    expect(w.get('filter', 'f').query).toBe('#project & !##Project, @project');
    ann('project_add', { id: 'twin', name: 'Project' });
    ann('project_update', { id: 'p', name: 'Other' });
    expect(w.get('filter', 'f').query).toBe('#project & !##Project, @project');
  });
  test('labels of others in foreign projects are untouched', () => {
    bob('task_add', { id: 'b', content: 'b', labels: ['home'] });
    ann('label_add', { id: 'l', name: 'home' });
    ann('label_delete', { id: 'l' });
    expect(task('b').labels).toEqual(['home']);
  });
  test('team filter favourites are personal', () => {
    ann('workspace_add', { id: 'ws', name: 'T' });
    w.teamMember('ws', 'bob', 'member');
    ann('filter_add', { id: 'f1', name: 'f', query: 'today', workspace_id: 'ws' });
    ann('filter_add', { id: 'f2', name: 'f', query: 'today', workspace_id: 'ws' });
    expect(w.get('filter', 'f2').order_key < w.get('filter', 'f1').order_key).toBe(true);
    bob('filter_update', { id: 'f1', is_favorite: true });
    expect(w.get('filter', 'f1')).toMatchObject({ is_favorite: false, favorite_user_ids: ['bob'] });
  });
  test('comments: counter, author, reactions, recipients', () => {
    add('t');
    w.member('p', 'bob', 'read_write');
    ann('comment_add', { id: 'c', task_id: 't', content: 'x', notify_user_ids: ['ann', 'bob', 'cleo'] });
    expect(w.get('comment', 'c').notify_user_ids).toEqual(['bob']);
    expect(task('t').comment_count).toBe(1);
    expect(code(() => bob('comment_delete', { id: 'c' }))).toBe('forbidden');
    for (let i = 0; i < 2; i++) bob('comment_react', { id: 'c', emoji: '1️⃣' });
    expect(w.get('comment', 'c').reactions).toEqual({ '1️⃣': ['bob'] });
    ann('comment_unreact', { id: 'c', emoji: '1️⃣' });
    bob('comment_unreact', { id: 'c', emoji: '1️⃣' });
    expect(w.get('comment', 'c').reactions).toEqual({});
    ann('comment_delete', { id: 'c' });
    expect(task('t').comment_count).toBe(0);
  });
});

test('view options start from the project default', () => {
  ann('view_options_set', { view: 'project:p', everyone: true, layout: 'board' });
  ann('view_options_set', { view: 'project:p', group_by: 'label' });
  expect(w.get('view_options', 'project:p:ann')).toMatchObject({ layout: 'board', group_by: 'label', user_id: 'ann' });
  expect(w.get('view_options', 'project:p:default')).toMatchObject({ group_by: 'none', user_id: null });
  expect(baseViewOptions('today').calendar.color_by).toBe('priority');
  expect(baseViewOptions('assigned')).toMatchObject({ layout: 'board', group_by: 'project' });
  expect(baseViewOptions('today').group_by).toBe('none');
});

describe('undo restores the state', () => {
  const setup = () => {
    ann('project_add', { id: 'p2', name: 'Two' });
    ann('section_add', { id: 's', project_id: 'p', name: 'S' });
    ann('section_add', { id: 's2', project_id: 'p', name: 'S2' });
    w.member('p', 'bob', 'read_write');
    tree();
    add('after');
    add('star', { parent_id: 'root', content: '* star' });
    ann('task_update', { id: 'a', assignee_id: 'bob' });
    add('daily', { due: daily });
    add('step', { parent_id: 'daily' });
    ann('task_complete', { id: 'step' });
    add('timed', { due: timed, section_id: 's' });
    add('gone');
    add('gone-sub', { parent_id: 'gone' });
    ann('task_complete', { id: 'gone' });
    ann('label_add', { id: 'l', name: 'x' });
    ann('task_update', { id: 'after', labels: ['x'] });
    ann('view_options_set', { view: 'today', layout: 'board' });
    ann('task_day_reorder', { items: [{ id: 'after', order_key: 'a3' }] });
    ann('project_pref_update', { id: 'p2', parent_id: 'p' });
  };
  test.each<[string, object]>([
    ['task_complete', { id: 'root' }],
    ['task_complete', { id: 'b' }],
    ['task_complete', { id: 'daily' }],
    ['task_complete', { id: 'daily', forever: true }],
    ['task_uncomplete', { id: 'gone-sub' }],
    ['task_move', { id: 'root', project_id: 'p2' }],
    ['task_move', { id: 'a', section_id: 's' }],
    ['task_move', { id: 'after', parent_id: 'b' }],
    ['task_move', { id: 'timed', project_id: 'p' }],
    ['task_reorder', { items: [{ id: 'root', order_key: 'z9' }, { id: 'after', order_key: 'a01' }] }],
    ['task_day_reorder', { items: [{ id: 'after', order_key: 'a9' }, { id: 'root', order_key: 'a8' }] }],
    ['task_update', { id: 'a', content: 'new', priority: 1, due: { ...timed, date: '2026-12-30' }, assignee_id: null, labels: ['y'] }],
    ['task_postpone', { id: 'timed' }],
    ['task_postpone', { id: 'daily' }],
    ['section_move', { id: 's', project_id: 'p2' }],
    ['section_reorder', { items: [{ id: 's', order_key: 'z9' }] }],
    ['section_update', { id: 's', name: 'n' }],
    ['project_update', { id: 'p', name: 'n', access: 'public', public_token: 'x'.repeat(32) }],
    ['project_pref_update', { id: 'p2', parent_id: null }],
    ['label_update', { id: 'l', name: 'z', color: 'red' }],
    ['settings_update', { theme: 'kale', daily_goal: 9 }],
    ['view_options_set', { view: 'today', layout: 'list', group_by: 'label' }],
    ['view_options_set', { view: 'upcoming', layout: 'calendar' }],
    ['view_options_reset', { view: 'today' }],
  ])('%s %o', (type, args) => {
    setup();
    const normal = () => {
      const completions = w.store.list('completion', {}).map((c) => [c.task_id, c.completed_at, c.is_occurrence, c.user_id]).sort();
      return w.dump('task', 'section', 'project', 'project_pref', 'label', 'view_options', 'day_order', 'user_settings', 'reminder') + JSON.stringify(completions);
    };
    const before = normal();
    const undo = w.undoable('ann', type, args);
    expect(normal()).not.toBe(before);
    expect(undo()).toBeGreaterThan(0);
    expect(normal()).toBe(before);
  });
  test('nothing to undo', () => {
    add('t');
    const command = w.command('task_delete', { id: 't' });
    expect(inverse(w.store, command, w.ctx('ann'))).toEqual([]);
    expect(inverse(w.store, w.command('task_move', { id: 'missing', project_id: 'p' }), w.ctx('ann'))).toEqual([]);
  });
});

test('deleting labels can be undone', () => {
  ann('label_add', { id: 'l1', name: 'one', color: 'red', is_favorite: true });
  ann('label_add', { id: 'l2', name: 'two' });
  ann('view_options_set', { view: 'label:one', layout: 'board' });
  add('t', { labels: ['one', 'two', 'three'] });
  const undo = (['l1', 'l2'] as const).map((id) => {
    const command = w.command('label_delete', { id });
    const back = inverse(w.store, command, w.ctx('ann'));
    execute(w.store, command, w.ctx('ann'));
    return back;
  }).reverse().flat();
  expect(task('t').labels).toEqual(['three']);
  for (const c of undo) execute(w.store, c, w.ctx('ann'));
  expect(task('t').labels).toEqual(['one', 'two', 'three']);
  expect(w.store.list('label', { user_id: 'ann' }).find((l) => l.name === 'one')).toMatchObject({ color: 'red', is_favorite: true });
  expect(w.get('view_options', 'label:one:ann')).toMatchObject({ layout: 'board' });
  const shared = w.command('label_delete_shared', { name: 'three' });
  expect(inverse(w.store, shared, w.ctx('ann'))).toMatchObject([{ type: 'task_update', args: { id: 't', labels: ['one', 'two', 'three'] } }]);
});

test('same command, same result', () => {
  const other = new MemoryStore();
  tree();
  ann('project_add', { id: 'child', name: 'c', parent_id: 'p' });
  ann('workspace_add', { id: 'ws', name: 'T' });
  for (const type of ['project', 'project_member', 'project_pref', 'task', 'workspace', 'workspace_member', 'user_settings'] as const)
    for (const row of w.store.list(type, {}).reverse()) other.put(type, { ...row } as never);
  const twin = Object.assign(Object.create(World.prototype) as World, w, { store: other });
  for (const [type, args] of [
    ['project_duplicate', { id: 'p', new_ids: { p: 'q' } }], ['project_move_to_workspace', { id: 'p', workspace_id: 'ws' }], ['task_complete', { id: 'root' }],
  ] as const) {
    ann(type, args);
    twin.run('ann', type, args);
    expect(twin.dump()).toBe(w.dump());
  }
});

test('MemoryStore keeps its indexes and reports changes', () => {
  const changes: string[] = [];
  const store = new MemoryStore((type, id) => changes.push(`${type} ${id}`));
  const row = { id: 't', project_id: 'p', parent_id: null, checked: false } as Task;
  store.put('task', row);
  store.put('task', { ...row, project_id: 'q' });
  expect(store.list('task', { project_id: 'p' })).toEqual([]);
  expect(store.list('task', { project_id: 'q', checked: false })).toHaveLength(1);
  expect(store.list('task', { parent_id: null })).toHaveLength(1);
  store.remove('task', 't');
  store.remove('task', 't');
  expect(store.list('task', { project_id: 'q' })).toEqual([]);
  expect(changes).toEqual(['task t', 'task t', 'task t']);
});

test('a client reopens a completed sub-task whose completed parent it does not know', () => {
  add('root'); add('child', { parent_id: 'root' });
  ann('task_complete', { id: 'root' });
  w.store.remove('task', 'root'); // a client only has the completed tasks it has loaded
  expect(w.undoable('ann', 'task_uncomplete', { id: 'child' })()).toBe(0);
  expect(open('child')).toEqual([true]);
});

test('offers no undo that would be refused', () => {
  add('root');
  ann('workspace_add', { id: 'ws', name: 'Team' });
  ann('project_add', { id: 'team', name: 'Team project', workspace_id: 'ws' });
  expect(w.undoable('ann', 'task_move', { id: 'root', project_id: 'team' })()).toBe(0);
});

test('who may only complete tasks can undo reopening one', () => {
  add('root');
  ann('task_complete', { id: 'root' });
  w.member('p', 'bob', 'complete_only');
  expect(w.undoable('bob', 'task_uncomplete', { id: 'root' })()).toBe(1);
  expect(open('root')).toEqual([false]);
});
