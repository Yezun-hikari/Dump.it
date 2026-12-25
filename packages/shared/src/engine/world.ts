import type { EntityMap, EntityType, ID, ProjectRole, WorkspaceRole } from '../types.ts';
import { defaultSettings } from './defaults.ts';
import { execute, inverse } from './index.ts';
import { MemoryStore } from './store.ts';

const TYPES: EntityType[] = [
  'project', 'project_member', 'project_pref', 'section', 'task', 'comment', 'completion', 'workspace', 'workspace_member', 'folder',
  'label', 'filter', 'reminder', 'day_order', 'view_options', 'template', 'notification', 'user_settings',
];

/** Test helper: a store with users (settings and inbox) and an advancing clock. Friday 2026-12-25, 12:00 in Berlin. */
export class World {
  store = new MemoryStore();
  now = Date.parse('2026-12-25T11:00:00.000Z');
  n = 0;

  constructor(...users: ID[]) {
    for (const user of users) {
      this.store.put('user_settings', defaultSettings(user, 'en', 'Europe/Berlin'));
      this.run(user, 'project_add', { id: `inbox-${user}`, name: 'Inbox' });
      this.store.put('project', { ...this.get('project', `inbox-${user}`), is_inbox: true });
    }
  }

  ctx(user_id: ID) {
    return { user_id, now: new Date(this.now).toISOString(), client: 'web' as const };
  }
  command(type: string, args: object) {
    return { uuid: `cmd-${++this.n}`, type, args: args as Record<string, unknown> };
  }
  run(user: ID, type: string, args: object) {
    this.now += 1000;
    return execute(this.store, this.command(type, args), this.ctx(user)).events;
  }
  /** Runs a command and returns the function that undoes it. */
  undoable(user: ID, type: string, args: object) {
    this.now += 1000;
    const command = this.command(type, args);
    const undo = inverse(this.store, command, this.ctx(user));
    execute(this.store, command, this.ctx(user));
    return () => {
      this.now += 1000;
      for (const c of undo) execute(this.store, c, this.ctx(user));
      return undo.length;
    };
  }
  complete(user: ID, id: ID, args: object = {}) {
    const events = this.run(user, 'task_complete', { id, ...args });
    return { events, completion: `cmd-${this.n}:${id}` };
  }
  get<T extends EntityType>(type: T, id: ID): EntityMap[T] {
    const row = this.store.get(type, id);
    if (!row) throw new Error(`${type} ${id} does not exist`);
    return row;
  }
  has(type: EntityType, id: ID) {
    return this.store.get(type, id) !== undefined;
  }

  // Rows that only the server writes.
  member(project_id: ID, user_id: ID, role: ProjectRole) {
    const row = { id: `${project_id}:${user_id}`, project_id, user_id, created_at: new Date(this.now += 1000).toISOString(), updated_at: '' };
    this.store.put('project_member', { ...row, role });
    this.store.put('project_pref', { ...row, parent_id: null, order_key: 'z1', is_favorite: false, is_collapsed: false, is_archived: false });
  }
  teamMember(workspace_id: ID, user_id: ID, role: WorkspaceRole) {
    const created_at = new Date(this.now += 1000).toISOString();
    this.store.put('workspace_member', { id: `${workspace_id}:${user_id}`, workspace_id, user_id, role, created_at, updated_at: '' });
  }
  notification(id: ID, user_id: ID) {
    this.store.put('notification', {
      id, user_id, type: 'item_assigned', actor_id: null, is_unread: true, project_id: null, task_id: null, comment_id: null,
      workspace_id: null, invitation: null, text: '', created_at: '', updated_at: '',
    });
  }

  /** Everything in the store as text, without the fields that change with every write. */
  dump(...types: EntityType[]): string {
    return JSON.stringify((types.length ? types : TYPES).map((type) => [type, this.store.list(type, {})
      .map((row) => Object.entries({ ...row, created_at: '', updated_at: '' }).sort(([a], [b]) => (a < b ? -1 : 1)))
      .sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))]), null, 1);
  }
}
