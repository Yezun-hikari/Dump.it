import { expect, test } from 'vitest';
import { defaultViewOptions, execute, MemoryStore, nowContext, defaultSettings, type FilterEnv, type Task } from '@dumpit/shared';
import { setLang } from '../../i18n/index.ts';
import { byOrder } from '../../lib/order.ts';
import { buildBlocks, buildRows, childMap, dayOrderCommands, insertKeys, land, moveCommands, regroup, rootsOf, subtree, type Block } from './model.ts';
import { printDetails } from './print.ts';
import { firstAfter } from './window.ts';

setLang('en');
const NOW = '2026-03-10T09:00:00.000Z';
const ME = 'me';
function world() {
  const store = new MemoryStore();
  let n = 0;
  const run = (type: string, args: object) => execute(store, { type, args, uuid: `c${n++}` } as never, { user_id: ME, now: NOW } as never);
  const base = { created_at: NOW, updated_at: NOW };
  store.put('user_settings', { ...defaultSettings(ME, 'en', 'UTC') });
  store.put('project', { ...base, id: 'p', name: 'P', owner_id: ME, workspace_id: null, folder_id: null, is_inbox: false, is_archived: false, order_key: 'a' } as never);
  store.put('project_member', { ...base, id: `p:${ME}`, project_id: 'p', user_id: ME, role: 'creator' } as never);
  store.put('project_pref', { ...base, id: `p:${ME}`, project_id: 'p', user_id: ME, parent_id: null, order_key: 'a', is_favorite: false, is_archived: false } as never);
  run('section_add', { id: 's', project_id: 'p', name: 'Section' });
  const add = (id: string, more: object = {}) => run('task_add', { id, project_id: 'p', content: id, ...more });
  const env: FilterEnv = { store, user_id: ME, users: [], ctx: nowContext(NOW, defaultSettings(ME, 'en', 'UTC')) } as FilterEnv;
  const tasks = () => store.list('task', { checked: false });
  const outline = (section_id: string | null = null, parent_id: string | null = null): string =>
    store.list('task', { section_id, parent_id, checked: false }).sort(byOrder).map((x) => { const below = outline(section_id, x.id); return below ? `${x.id}(${below})` : x.id; }).join(' ');
  return { store, run, add, env, tasks, outline };
}
const options = defaultViewOptions('project:p', ME);
const context = { view: 'project:p', project_id: 'p' };
const all = { isOpen: () => true, isBlockOpen: () => true, editor: null, sectionEditor: null, headers: true, add: true, sections: false } as const;
const treeRows = (blocks: Block[]) => buildRows(blocks, { ...all, tree: true, children: new Map() });

test('drops move whole subtrees to the wanted level', () => {
  const w = world();
  w.add('a'); w.add('b', { parent_id: 'a' }); w.add('c'); w.add('d', { parent_id: 'c' }); w.add('e'); w.add('x', { section_id: 's', project_id: undefined });
  const drop = (id: string, over: string, side: 'before' | 'after', depth: number) => {
    const blocks = buildBlocks([{ title: '', tasks: w.tasks() }], options, context, w.env, 'en');
    const rows = treeRows(blocks);
    const roots = rootsOf([id], w.store);
    const { ids, levels } = subtree([id], childMap(w.tasks()));
    const i = rows.findIndex((r) => (r.type === 'task' ? r.task.id : r.key) === over);
    const place = land(rows, i, side, ids, true, depth, levels)!;
    for (const c of moveCommands(roots, { project_id: 'p', section_id: place.block.section?.id ?? null, ...place }, w.store)) w.run(c.type, c.args);
  };
  expect(w.outline()).toBe('a(b) c(d) e');
  drop('e', 'b', 'after', 1);
  expect(w.outline()).toBe('a(b e) c(d)');
  drop('e', 'b', 'before', 0); // between a and its sub-task only level 1 is possible
  expect(w.outline()).toBe('a(e b) c(d)');
  drop('c', 'b', 'after', 2);
  expect(w.outline()).toBe('a(e b(c(d)))');
  drop('c', '0:s', 'after', 0);
  expect([w.outline(), w.outline('s')]).toEqual(['a(e b)', 'c(d) x']);
  drop('a', 'x', 'after', 0);
  expect([w.outline(), w.outline('s')]).toEqual(['', 'c(d) x a(e b)']);
});

test('nesting stops at the deepest level', () => {
  const w = world();
  for (let i = 0; i <= 4; i++) w.add(`t${i}`, i ? { parent_id: `t${i - 1}` } : {});
  w.add('x'); w.add('y', { parent_id: 'x' });
  const rows = treeRows(buildBlocks([{ title: '', tasks: w.tasks() }], options, context, w.env, 'en'));
  const at = rows.findIndex((r) => r.type === 'task' && r.task.id === 't4');
  expect(land(rows, at, 'after', new Set(['x', 'y']), true, 9, 2)!.depth).toBe(3);
  expect(land(rows, at, 'after', new Set(['z']), true, 9, 1)!.depth).toBe(4);
});

test('order keys: only the moved ones change, unless there is no room', () => {
  const list = [{ id: 'a', order_key: 'a1' }, { id: 'b', order_key: 'a2' }, { id: 'c', order_key: 'a3' }];
  expect(insertKeys(list, ['c'], { before: 'b' }).map((x) => x.id)).toEqual(['c']);
  expect(insertKeys(list, ['b'], { after: 'a' })).toEqual([]);
  const same = [{ id: 'a', order_key: 'a1' }, { id: 'b', order_key: 'a1' }, { id: 'c', order_key: 'a3' }];
  expect(insertKeys(same, ['c'], { after: 'a' }).map((x) => x.id)).toEqual(['a', 'c', 'b']);
});

test('days: overdue first, every day exists, dropping changes date and personal order', () => {
  const w = world();
  const due = (date: string) => ({ date, timezone: null, string: date, lang: 'en', is_recurring: false });
  w.add('old', { due: due('2026-03-01') }); w.add('a', { due: due('2026-03-10') }); w.add('b', { due: due('2026-03-10') }); w.add('later', { due: due('2026-03-12T15:00:00') });
  const day_options = defaultViewOptions('upcoming', ME);
  const blocks = buildBlocks([{ title: '', tasks: w.tasks() }], day_options, { view: 'upcoming' }, w.env, 'en');
  expect(blocks.slice(0, 4).map((b) => [b.value, b.tasks.map((x) => x.id)])).toEqual([['overdue', ['old']], ['2026-03-10', ['a', 'b']], ['2026-03-11', []], ['2026-03-12', ['later']]]);
  const moved = regroup(w.store.get('task', 'later') as Task, blocks[3], blocks[1]!, day_options, w.env, 'en')!;
  expect((moved[0]!.args as { due: { date: string } }).due.date).toBe('2026-03-10T15:00:00');
  expect(regroup(w.store.get('task', 'a') as Task, blocks[1], blocks[0]!, day_options, w.env, 'en')).toBeNull();
  for (const c of dayOrderCommands(blocks[1]!.tasks, ['b'], { before: 'a' }, w.env)) w.run(c.type, c.args);
  expect(buildBlocks([{ title: '', tasks: w.tasks() }], { ...day_options, sort_by: 'manual' }, { view: 'upcoming' }, w.env, 'en')[1]!.tasks.map((x) => x.id)).toEqual(['b', 'a']);
});

test('a filtered project keeps the parents of matching tasks', () => {
  const w = world();
  w.add('a'); w.add('b', { parent_id: 'a', priority: 1 }); w.add('c');
  const [first] = buildBlocks([{ title: '', tasks: w.tasks() }], { ...options, filter: { priority: [1] } }, context, w.env, 'en');
  expect(first!.tasks.map((x) => x.id)).toEqual(['a', 'b']);
});

test('firstAfter finds the visible range', () => {
  expect([0, 9, 10, 25, 99].map((x) => firstAfter([0, 10, 20, 30], x))).toEqual([1, 1, 2, 3, 4]);
});

test('on paper a task shows its description and its comments in order, as chosen', () => {
  const { store } = world();
  const comment = (id: string, author_id: string, created_at: string) => store.put('comment', { id, author_id, created_at, updated_at: NOW, project_id: 'p', task_id: 'x', content: id, file: null, notify_user_ids: [], reactions: {} } as never);
  comment('late', ME, '2026-03-02T00:00:00.000Z');
  comment('early', 'gone', '2026-03-01T00:00:00.000Z');
  const users = [{ id: ME, name: 'Me', is_deleted: false }, { id: 'gone', name: 'Gone', is_deleted: true }] as never;
  const task = { id: 'x', description: 'one\ntwo' } as Task;
  const shown = printDetails(store, users, task, { descriptions: true, comments: true });
  expect(shown.description).toBe('one\ntwo');
  expect(shown.comments.map((c) => [c.id, c.author])).toEqual([['early', undefined], ['late', 'Me']]);
  expect(printDetails(store, users, task, { descriptions: false, comments: false })).toEqual({ description: '', comments: [] });
});
