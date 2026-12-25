import { describe, expect, test } from 'vitest';
import type { ProjectRole } from '../types.ts';
import { can, COMMANDS, CommandError } from './index.ts';
import { World } from './world.ts';

const timed = { date: '2026-12-28T09:00:00', timezone: null, string: '28 Dec 09:00', lang: 'en', is_recurring: false };

/**
 * ann owns everything named p*, t*, s*, c* and the team ws. bob owns only his own objects (bob-*).
 * `project` is the personal project that is shared in the role tests, `tp` a team project.
 */
function world(role?: ProjectRole) {
  const w = new World('ann', 'bob', 'cleo');
  const ann = (type: string, args: object) => w.run('ann', type, args);
  ann('project_add', { id: 'p', name: 'Project' });
  ann('project_add', { id: 'p-sub', name: 'Sub', parent_id: 'p' });
  ann('project_add', { id: 'p2', name: 'Other' });
  ann('section_add', { id: 's', project_id: 'p', name: 'Section' });
  ann('task_add', { id: 't', project_id: 'p', content: 'Task', due: timed, labels: ['x'] });
  ann('task_add', { id: 't-done', project_id: 'p', content: 'Done' });
  ann('task_add', { id: 't-daily', project_id: 'p', content: 'Daily', due: { ...timed, date: '2026-12-25', string: 'every day', is_recurring: true } });
  const { completion } = w.complete('ann', 't-daily');
  ann('task_complete', { id: 't-done' });
  ann('comment_add', { id: 'c', task_id: 't', content: 'Hello' });
  ann('reminder_add', { id: 'r', task_id: 't', type: 'relative', minute_offset: 10 });
  ann('label_add', { id: 'l', name: 'x' });
  ann('filter_add', { id: 'f', name: 'Filter', query: 'today' });
  ann('template_add', { id: 'tpl', name: 'Template', csv: 'TYPE,CONTENT' });
  ann('workspace_add', { id: 'ws', name: 'Team', default_access: 'restricted' });
  w.teamMember('ws', 'cleo', 'member');
  ann('project_add', { id: 'tp', name: 'Team project', workspace_id: 'ws' });
  ann('project_add', { id: 'tp-old', name: 'Old', workspace_id: 'ws' });
  ann('project_archive', { id: 'tp-old' });
  ann('folder_add', { id: 'fo', workspace_id: 'ws', name: 'Folder' });
  ann('filter_add', { id: 'tf', name: 'Team filter', query: 'today', workspace_id: 'ws' });
  ann('template_add', { id: 'ttpl', name: 'Team template', csv: 'TYPE,CONTENT', workspace_id: 'ws' });
  w.notification('n', 'ann');
  w.run('bob', 'project_add', { id: 'bob-p', name: 'Bob' });
  w.run('bob', 'section_add', { id: 'bob-s', project_id: 'bob-p', name: 'Bob' });
  w.run('bob', 'task_add', { id: 'bob-t', project_id: 'bob-p', content: 'Bob', due: timed });
  w.run('bob', 'workspace_add', { id: 'bob-ws', name: 'Bob' });
  if (role) w.member('p', 'bob', role);
  return { w, completion };
}

type Row = [type: string, args: (completion: string) => object];
const row = (type: string, args: object): Row => [type, () => args];

/** Commands on the shared project, with the lowest role that may run them ('creator' also for owner-only things). */
const PROJECT: [ProjectRole, ...Row][] = [
  ['read_write', ...row('task_add', { id: 'new', project_id: 'p', content: 'x' })],
  ['read_write', ...row('task_add', { id: 'new', section_id: 's', content: 'x' })],
  ['read_write', ...row('task_add', { id: 'new', parent_id: 't', content: 'x' })],
  ['edit_only', ...row('task_update', { id: 't', content: 'x' })],
  ['edit_only', ...row('task_update', { id: 't', assignee_id: 'ann' })],
  ['edit_only', ...row('task_move', { id: 't', section_id: 's' })],
  ['read_write', ...row('task_move', { id: 't', project_id: 'bob-p' })],
  ['read_write', ...row('task_move', { id: 'bob-t', project_id: 'p' })],
  ['read_write', ...row('task_move', { id: 'bob-t', section_id: 's' })],
  ['read_write', ...row('task_move', { id: 'bob-t', parent_id: 't' })],
  ['edit_only', ...row('task_reorder', { items: [{ id: 'bob-t', order_key: 'a5' }, { id: 't', order_key: 'a5' }] })],
  ['complete_only', ...row('task_day_reorder', { items: [{ id: 't', order_key: 'a5' }] })],
  ['complete_only', ...row('task_complete', { id: 't' })],
  ['complete_only', ...row('task_uncomplete', { id: 't-done' })],
  ['edit_only', ...row('task_postpone', { id: 't' })],
  ['edit_only', ...row('restore_occurrence', { id: 't', due: timed })],
  ['read_write', ...row('task_delete', { id: 't' })],
  ['read_write', ...row('task_duplicate', { id: 't', new_ids: { t: 'new' } })],
  ['read_write', ...row('section_add', { id: 'new', project_id: 'p', name: 'x' })],
  ['read_write', ...row('section_update', { id: 's', name: 'x' })],
  ['edit_only', ...row('section_update', { id: 's', is_collapsed: true })],
  ['read_write', ...row('section_move', { id: 's', project_id: 'bob-p' })],
  ['read_write', ...row('section_move', { id: 'bob-s', project_id: 'p' })],
  ['read_write', ...row('section_reorder', { items: [{ id: 's', order_key: 'a5' }] })],
  ['read_write', ...row('section_archive', { id: 's' })],
  ['read_write', ...row('section_unarchive', { id: 's' })],
  ['read_write', ...row('section_delete', { id: 's' })],
  ['read_write', ...row('section_duplicate', { id: 's', new_ids: { s: 'new' } })],
  ['read_write', ...row('project_update', { id: 'p', name: 'x' })],
  ['read_write', ...row('project_update', { id: 'p', access: 'public', public_token: 'x'.repeat(32) })],
  ['complete_only', ...row('project_pref_update', { id: 'p', is_favorite: true })],
  ['complete_only', ...row('project_pref_update', { id: 'bob-p', parent_id: 'p' })],
  ['complete_only', ...row('project_archive', { id: 'p' })],
  ['complete_only', ...row('project_unarchive', { id: 'p' })],
  ['creator', ...row('project_delete', { id: 'p' })],
  ['complete_only', ...row('project_duplicate', { id: 'p', new_ids: { p: 'new' } })],
  ['creator', ...row('project_move_to_workspace', { id: 'p', workspace_id: 'bob-ws' })],
  ['complete_only', ...row('project_leave', { id: 'p' })],
  ['read_write', ...row('project_member_update', { id: 'p', user_id: 'bob', role: 'admin' })],
  ['complete_only', ...row('comment_add', { id: 'new', task_id: 't', content: 'x' })],
  ['complete_only', ...row('comment_add', { id: 'new', project_id: 'p', content: 'x' })],
  ['creator', ...row('comment_update', { id: 'c', content: 'x' })], // only the author
  ['creator', ...row('comment_delete', { id: 'c' })],
  ['complete_only', ...row('comment_react', { id: 'c', emoji: '👍' })],
  ['complete_only', ...row('comment_unreact', { id: 'c', emoji: '👍' })],
  ['complete_only', ...row('reminder_add', { id: 'new', task_id: 't', type: 'relative', minute_offset: 5 })],
  ['complete_only', ...row('view_options_set', { view: 'project:p', layout: 'board' })],
  ['read_write', ...row('view_options_set', { view: 'project:p', everyone: true, layout: 'board' })],
  ['complete_only', ...row('view_options_reset', { view: 'project:p' })],
];

/** Things of ann that sharing the project does not open for bob. */
const PRIVATE: Row[] = [
  ['restore_occurrence', (completion) => ({ id: 't-daily', completion_id: completion })],
  row('task_add', { id: 'new', project_id: 'p2', content: 'x' }),
  row('task_move', { id: 'bob-t', project_id: 'p2' }),
  row('task_update', { id: 'bob-t', assignee_id: 'ann' }),
  row('project_add', { id: 'new', name: 'x', parent_id: 'p2' }),
  row('project_add', { id: 'new', name: 'x', workspace_id: 'ws' }),
  row('project_add', { id: 'new', name: 'x', workspace_id: 'bob-ws', folder_id: 'fo' }),
  row('project_move_to_workspace', { id: 'bob-p', workspace_id: 'ws' }),
  row('project_move_to_workspace', { id: 'bob-p', workspace_id: 'bob-ws', folder_id: 'fo' }),
  row('project_move_to_personal', { id: 'tp' }),
  row('project_join', { id: 'p2' }),
  row('project_join', { id: 'tp' }),
  row('project_delete', { id: 'tp-old' }),
  row('project_unarchive', { id: 'tp-old' }),
  row('project_member_add', { id: 'tp', user_id: 'bob' }),
  row('project_member_remove', { id: 'p2', user_id: 'ann' }),
  row('label_update', { id: 'l', name: 'y' }),
  row('label_delete', { id: 'l' }),
  row('label_rename_shared', { name: 'nowhere', new_name: 'y' }),
  row('label_delete_shared', { name: 'nowhere' }),
  row('filter_add', { id: 'new', name: 'x', query: 'x', workspace_id: 'ws' }),
  row('filter_update', { id: 'f', name: 'x' }),
  row('filter_update', { id: 'tf', name: 'x' }),
  row('filter_delete', { id: 'f' }),
  row('filter_delete', { id: 'tf' }),
  row('folder_add', { id: 'new', workspace_id: 'ws', name: 'x' }),
  row('folder_update', { id: 'fo', name: 'x' }),
  row('folder_delete', { id: 'fo' }),
  row('template_add', { id: 'new', name: 'x', csv: '', workspace_id: 'ws' }),
  row('template_update', { id: 'tpl', name: 'x' }),
  row('template_update', { id: 'ttpl', name: 'x' }),
  row('template_delete', { id: 'tpl' }),
  row('template_delete', { id: 'ttpl' }),
  row('reminder_add', { id: 'new', task_id: 'bob-t', type: 'relative', minute_offset: 5, user_id: 'ann' }),
  row('reminder_update', { id: 'r', minute_offset: 5 }),
  row('reminder_delete', { id: 'r' }),
  row('view_options_set', { view: 'filter:f', layout: 'board' }),
  row('view_options_set', { view: 'project:p2', layout: 'board' }),
  row('view_options_reset', { view: 'filter:tf' }),
  row('notification_read', { id: 'n' }),
  row('notification_unread', { id: 'n' }),
  row('workspace_update', { id: 'ws', name: 'x' }),
  row('workspace_update', { id: 'bob-ws', default_collaborator_ids: ['ann'] }),
  row('workspace_delete', { id: 'ws' }),
  row('workspace_member_update', { id: 'ws', user_id: 'cleo', role: 'admin' }),
  row('workspace_member_remove', { id: 'ws', user_id: 'cleo' }),
  row('workspace_leave', { id: 'ws' }),
];
/** Touch nothing but new or own things. */
const OWN = ['label_add', 'settings_update', 'notification_read_all', 'workspace_add'];

test('the tables cover every command', () => {
  const covered = new Set([...PROJECT.map((r) => r[1]), ...PRIVATE.map((r) => r[0]), ...OWN]);
  expect(COMMANDS.filter((c) => !covered.has(c))).toEqual([]);
});

function refused(w: World, user: string, type: string, args: object) {
  const before = w.dump();
  let error: unknown;
  try { w.run(user, type, args); } catch (e) { error = e; }
  expect(error).toBeInstanceOf(CommandError);
  expect(w.dump()).toBe(before);
  return (error as CommandError).code;
}
const NO_ACCESS = ['forbidden', 'not_found'];

describe('an outsider', () => {
  const rows: Row[] = [...PROJECT.map(([, type, args]): Row => [type, args]), ...PRIVATE];
  test.each(rows.map(([type, args], i) => [i, type, args] as const))('%i %s', (_i, type, args) => {
    const { w, completion } = world();
    const values = args(completion);
    // Assigning to a stranger is an invalid value and not a hidden object.
    const allowed = type === 'task_update' && 'assignee_id' in values ? [...NO_ACCESS, 'invalid'] : NO_ACCESS;
    expect(allowed).toContain(refused(w, 'bob', type, values));
  });
});

describe.each(['complete_only', 'edit_only', 'read_write'] as const)('a member with role %s', (role) => {
  const rank = ['complete_only', 'edit_only', 'read_write', 'creator'];
  test.each(PROJECT.map(([needed, type, args], i) => [i, type, needed, args] as const))('%i %s needs %s', (_i, type, needed, args) => {
    const { w, completion } = world(role);
    if (rank.indexOf(role) >= rank.indexOf(needed)) expect(() => w.run('bob', type, args(completion))).not.toThrow();
    else expect(refused(w, 'bob', type, args(completion))).toBe('forbidden');
  });
  test.each(PRIVATE.map(([type, args], i) => [i, type, args] as const))('has no access to other things: %i %s', (_i, type, args) => {
    const { w, completion } = world(role);
    expect([...NO_ACCESS, 'invalid']).toContain(refused(w, 'bob', type, args(completion)));
  });
});

test('team rules', () => {
  const { w } = world();
  w.run('cleo', 'folder_update', { id: 'fo', name: 'New' });
  expect(refused(w, 'cleo', 'folder_update', { id: 'fo', order_key: 'a9' })).toBe('forbidden');
  expect(refused(w, 'cleo', 'project_join', { id: 'tp' })).toBe('not_found'); // restricted
  w.run('ann', 'project_update', { id: 'tp', access: 'team' });
  w.run('cleo', 'project_join', { id: 'tp' });
  expect(refused(w, 'cleo', 'project_archive', { id: 'tp' })).toBe('forbidden');
  expect(refused(w, 'cleo', 'project_update', { id: 'tp', order_key: 'a9' })).toBe('forbidden');
  expect(refused(w, 'cleo', 'project_member_remove', { id: 'tp', user_id: 'ann' })).toBe('forbidden');
  w.run('ann', 'project_member_update', { id: 'tp', user_id: 'cleo', role: 'admin' });
  expect(refused(w, 'cleo', 'project_update', { id: 'tp', access: 'public', public_token: 'x'.repeat(40) })).toBe('forbidden');
  expect(refused(w, 'cleo', 'project_member_remove', { id: 'tp', user_id: 'ann' })).toBe('forbidden'); // creator
  expect(refused(w, 'ann', 'project_delete', { id: 'tp' })).toBe('conflict'); // not archived yet
  w.teamMember('ws', 'dora', 'member');
  w.teamMember('ws', 'emil', 'guest');
  w.run('cleo', 'project_member_add', { id: 'tp', user_id: 'dora' });
  expect(w.get('project_member', 'tp:dora').role).toBe('read_write');
  expect(refused(w, 'dora', 'project_member_add', { id: 'tp', user_id: 'dora' })).toBe('forbidden');
  for (const user_id of ['emil', 'bob']) expect(refused(w, 'cleo', 'project_member_add', { id: 'tp', user_id })).toBe('invalid');
  expect(refused(w, 'cleo', 'template_delete', { id: 'ttpl' })).toBe('forbidden');
  expect(refused(w, 'cleo', 'workspace_update', { id: 'ws', name: 'x' })).toBe('forbidden');
});

test('can', () => {
  expect(can('complete_only', 'complete')).toBe(true);
  expect(can('complete_only', 'edit_task')).toBe(false);
  expect(can('edit_only', 'add_task')).toBe(false);
  expect(can('read_write', 'manage_members')).toBe(false);
  expect(can('admin', 'delete_project')).toBe(false);
  expect(can('creator', 'delete_project')).toBe(true);
});
