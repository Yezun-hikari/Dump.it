import { execute, MemoryStore, defaultSettings, type EngineContext } from '@dumpit/shared';
import { beforeEach, expect, test } from 'vitest';
import { archiveProjects, moveProjects } from './bulk.ts';

let store: MemoryStore;
let n = 0;
const run = (type: string, args: object, user_id = 'ann') => execute(store, { uuid: `c${n++}`, type, args: args as Record<string, unknown> }, { user_id, now: '2026-12-25T09:00:00.000Z', client: 'web' } satisfies EngineContext);
const all = (commands: { type: string; args: object }[]) => commands.forEach((c) => run(c.type, c.args));
beforeEach(() => {
  store = new MemoryStore();
  store.put('user_settings', defaultSettings('ann', 'en', 'Europe/Berlin'));
  for (const id of ['T', 'U']) run('workspace_add', { id, name: id });
  run('folder_add', { id: 'F', workspace_id: 'T', name: 'F' });
  for (const id of ['a', 'b']) run('project_add', { id, name: id });
  run('project_add', { id: 'b1', name: 'b1', parent_id: 'b' });
  run('project_add', { id: 't', name: 't', workspace_id: 'T' });
  run('project_add', { id: 'u', name: 'u', workspace_id: 'U' });
});

test('moves several projects at once', () => {
  const { commands, skipped } = moveProjects(store, 'ann', ['a', 'b', 'b1', 't', 'u'], 'T', 'F');
  expect(skipped).toEqual(['u']);
  all(commands);
  expect(['a', 't'].map((id) => store.get('project', id)!.folder_id)).toEqual(['F', 'F']);
  const own = store.get('project', 'b')!.folder_id;
  expect(store.get('folder', own!)!.name).toBe('b');
  expect(store.get('project', 'b1')).toMatchObject({ workspace_id: 'T', folder_id: own });
  all(moveProjects(store, 'ann', ['a'], 'T', null).commands);
  expect(store.get('project', 'a')!.folder_id).toBeNull();
});

test('a sub-project moves on its own when the project above it belongs to somebody else', () => {
  store.put('project_member', { ...store.get('project_member', 'b:ann')!, role: 'read_write' });
  const { commands, skipped } = moveProjects(store, 'ann', ['b', 'b1'], 'T', null);
  expect([skipped, commands.map((c) => c.args.id)]).toEqual([['b'], ['b1']]);
});

test('archives several projects at once', () => {
  store.put('workspace_member', { ...store.get('workspace_member', 'U:ann')!, role: 'member' });
  store.put('project_member', { ...store.get('project_member', 'u:ann')!, role: 'read_write' });
  const { commands, skipped } = archiveProjects(store, 'ann', ['b', 'b1', 't', 'u']);
  expect([skipped, commands.map((c) => c.args.id)]).toEqual([['u'], ['b', 't']]);
  all(commands);
  expect(store.get('project_pref', 'b1:ann')!.is_archived).toBe(true);
  expect(store.get('project', 't')!.is_archived).toBe(true);
});
