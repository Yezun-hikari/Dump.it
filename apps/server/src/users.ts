import { randomUUID } from 'node:crypto';
import { type Command, defaultSettings, type EntityType, type ID, keyBetween, type Lang, type ProjectRole, type WorkspaceRole } from '@dumpit/shared';
import type { UserRow } from './access.ts';
import type { AppContext } from './context.ts';
import { now } from './db.ts';
import { ApiError, notFound } from './errors.ts';
import { FEATURES } from './features.ts';

export const getUser = (app: AppContext, id: ID) => app.db.get<UserRow>('SELECT * FROM user WHERE id = ? AND is_deleted = 0', id);
export const getUserByEmail = (app: AppContext, email: string) => app.db.get<UserRow>('SELECT * FROM user WHERE email = ? AND is_deleted = 0', email);
export const langOf = (app: AppContext, user_id: ID): Lang => app.store.get('user_settings', user_id)?.lang ?? 'en';

/** Inside a transaction. */
export function createUser(app: AppContext, u: { email: string; name: string; password: string; lang: Lang; timezone: string; is_admin: boolean; email_verified: boolean }): UserRow {
  if (app.db.get('SELECT 1 FROM user WHERE email = ?', u.email)) throw new ApiError('conflict', 'There is already an account with this email address');
  const id = randomUUID();
  const at = now();
  app.db.run('INSERT INTO user (id, email, email_verified, name, password, is_admin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id, u.email, Number(u.email_verified), u.name, u.password, Number(u.is_admin), at);
  app.store.put('user_settings', { ...defaultSettings(id, u.lang, u.timezone), created_at: at, updated_at: at });
  const project_id = randomUUID();
  app.store.put('project', {
    id: project_id, created_at: at, updated_at: at, name: u.lang === 'de' ? 'Eingang' : 'Inbox', color: 'charcoal', icon: null, description: '',
    owner_id: id, is_inbox: true, workspace_id: null, folder_id: null, order_key: keyBetween(null, null), is_archived: false,
    access: 'restricted', public_token: null, hide_collaborator_details: false, disable_duplication: false, status: null, collaborator_role_default: 'read_write',
  });
  joinProject(app, project_id, id, 'creator');
  return getUser(app, id)!;
}

/** Member row plus a place at the end of the personal project tree. */
export function joinProject(app: AppContext, project_id: ID, user_id: ID, role: ProjectRole): void {
  const { store } = app;
  const id = `${project_id}:${user_id}`;
  if (store.get('project_member', id)) return;
  const at = now();
  const last = store.list('project_pref', { user_id, parent_id: null }).map((p) => p.order_key).sort().at(-1) ?? null;
  store.put('project_member', { id, created_at: at, updated_at: at, project_id, user_id, role });
  store.put('project_pref', { id, created_at: at, updated_at: at, project_id, user_id, parent_id: null, order_key: keyBetween(last, null), is_favorite: false, is_collapsed: false, is_archived: false });
}

/** An existing membership keeps its role, only a guest is promoted. */
export function joinWorkspace(app: AppContext, workspace_id: ID, user_id: ID, role: WorkspaceRole): void {
  const id = `${workspace_id}:${user_id}`;
  const old = app.store.get('workspace_member', id);
  if (old && (old.role !== 'guest' || role === 'guest')) return;
  const at = now();
  app.store.put('workspace_member', { created_at: at, ...old, id, updated_at: at, workspace_id, user_id, role });
}

/**
 * Removes everything private at once and for good. Content in shared projects stays; the empty user row remains so that
 * its author can be recognised as deleted.
 */
export function deleteUser(app: AppContext, user_id: ID): void {
  const { db, store } = app;
  const user = getUser(app, user_id);
  if (!user) throw notFound('User');
  const others = db.get<{ admins: number; users: number }>('SELECT coalesce(sum(is_admin AND NOT is_disabled), 0) AS admins, count(*) AS users FROM user WHERE is_deleted = 0 AND id <> ?', user_id)!;
  if (user.is_admin && others.users > 0 && others.admins === 0) throw new ApiError('conflict', 'Make somebody else server admin first');

  // The engine refuses to remove the last admin of a team. Leaving a team includes its projects.
  const command = (type: string, id: ID): Command => ({ uuid: randomUUID(), type, args: { id } });
  const shared = store.list('project_member', { user_id }).map((m) => m.project_id)
    .filter((project_id) => !store.get('project', project_id)?.workspace_id && store.list('project_member', { project_id }).length > 1);
  const leave = [
    ...store.list('workspace_member', { user_id }).map((m) => command('workspace_leave', m.workspace_id)),
    ...shared.map((project_id) => command('project_leave', project_id)),
  ];
  app.run(user_id, 'server', leave, () => {
    // What is left has no other members, the inbox included.
    for (const { project_id } of store.list('project_member', { user_id })) {
      for (const { type, id } of db.all<{ type: EntityType; id: ID }>('SELECT type, id FROM entity WHERE scope = ? AND deleted = 0', `p:${project_id}`)) store.remove(type, id);
      db.run('DELETE FROM invitation WHERE project_id = ?', project_id);
    }
    db.run('DELETE FROM entity WHERE scope = ?', `u:${user_id}`);
    db.run('DELETE FROM scope_exit WHERE scope = ?', `u:${user_id}`);
    db.run('DELETE FROM invitation WHERE inviter_id = ? OR user_id = ? OR email = ?', user_id, user_id, user.email);
    for (const table of ['token', 'recovery_code', 'command_log']) db.run(`DELETE FROM ${table} WHERE user_id = ?`, user_id);
    for (const feature of FEATURES) feature.onUserDeleted?.(app, user_id);
    db.run(`UPDATE user SET email = ?, name = '', password = '', status = NULL, avatar_file_id = NULL, totp_secret = NULL, totp_pending = NULL, is_admin = 0, is_deleted = 1 WHERE id = ?`,
      `deleted:${user_id}`, user_id);
  });
}
