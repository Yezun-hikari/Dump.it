import type { Command, EngineContext, Entity, EntityType, ErrorCode, ID, Project, SyncRequest, SyncResponse } from '@dumpit/shared';
import { knownUsers, parseStatus, present, type UserRow, VISIBLE_SQL, visibleParams, visibleScopes } from './access.ts';
import type { AppContext } from './context.ts';
import { type EntityRow, now } from './db.ts';
import { invalid } from './errors.ts';
import { notify } from './notify.ts';

export const MAX_COMMANDS = 100;
type Result = SyncResponse['results'][ID];
const INTERNAL: Result = { ok: false, code: 'invalid', message: 'Internal error' };
const ENGINE_CODES: string[] = ['not_found', 'forbidden', 'invalid', 'limit', 'conflict', 'unknown_command'] satisfies ErrorCode[];

/** SQLite result codes that say nothing about the command (busy, no memory, read-only, I/O, corrupt, disk full, cannot open). */
const STORAGE_FAILURE = new Set([5, 6, 7, 8, 10, 11, 13, 14]);

function validate(body: unknown): SyncRequest {
  const { sync_token, commands = [] } = (body ?? {}) as Partial<SyncRequest>;
  if (typeof sync_token !== 'string') throw invalid('sync_token is required');
  if (!Array.isArray(commands)) throw invalid('commands must be a list');
  if (commands.length > MAX_COMMANDS) throw invalid(`At most ${MAX_COMMANDS} commands per request`);
  for (const c of commands as (Partial<Command> | null)[]) {
    if (typeof c?.uuid !== 'string' || !/^[\w-]{8,64}$/.test(c.uuid)) throw invalid('Every command needs a uuid');
    if (typeof c.type !== 'string' || typeof c.args !== 'object' || c.args === null || Array.isArray(c.args)) throw invalid(`Command ${c.uuid} needs type and args`);
    if (c.at !== undefined && (typeof c.at !== 'string' || Number.isNaN(Date.parse(c.at)) || new Date(c.at).toISOString() !== c.at)) throw invalid(`Command ${c.uuid} has an invalid time`);
  }
  return { sync_token, commands };
}

/**
 * A task written offline must not get lost because its place is gone, moved, completed, archived or no longer allowed, or
 * because the assignee has left. Other arguments to try, best first: with the parent, in the section, in the project, in the Inbox.
 */
function fallbacks(app: AppContext, user_id: ID, { type, args }: Command): Command['args'][] {
  if (type !== 'task_add') return [];
  const { project_id, section_id, parent_id, assignee_id, ...task } = args;
  const places = [
    { project_id, section_id, parent_id }, ...(parent_id ? [{ parent_id }] : []), ...(section_id ? [{ section_id }] : []),
    ...(project_id ? [{ project_id }] : []), { project_id: inboxOf(app, user_id).id },
  ];
  return places.flatMap((place) => [...(assignee_id ? [{ ...task, ...place, assignee_id }] : []), { ...task, ...place }]).slice(1);
}

export function inboxOf(app: AppContext, user_id: ID): Project {
  const inbox = app.store.list('project', { owner_id: user_id, is_inbox: true })[0];
  if (!inbox) throw new Error(`User ${user_id} has no inbox`);
  return inbox;
}

function runCommand(app: AppContext, user_id: ID, client: EngineContext['client'], original: Command): Result {
  const earlier = app.db.get<{ result: string }>('SELECT result FROM command_log WHERE user_id = ? AND uuid = ?', user_id, original.uuid);
  if (earlier) return JSON.parse(earlier.result);
  const remember = (result: Result) =>
    app.db.run('INSERT INTO command_log (user_id, uuid, result, created_at) VALUES (?, ?, ?, ?)', user_id, original.uuid, JSON.stringify(result), now());

  const attempt = (args: Command['args'], rescued: boolean): Result => {
    try {
      app.run(user_id, client, [{ ...original, args }], () => {
        const task = rescued && app.store.get('task', args.id as ID);
        if (task) notify(app, user_id, 'sync_notice', { project_id: task.project_id, task_id: task.id, text: task.content });
        remember({ ok: true });
      });
      return { ok: true };
    } catch (error) {
      const { code, message, errcode } = error as { code?: string; message: string; errcode?: number };
      if (errcode !== undefined && STORAGE_FAILURE.has(errcode & 0xff)) throw error; // 500: the client keeps its queue and tries again
      if (code !== undefined && ENGINE_CODES.includes(code)) return { ok: false, code: code as ErrorCode, message };
      app.log.error(error, `Command ${original.type} failed`);
      return INTERNAL;
    }
  };
  const result = attempt(original.args, false);
  if (result.ok || result === INTERNAL) return result;
  for (const args of fallbacks(app, user_id, original)) if (attempt(args, true).ok) return { ok: true };
  remember(result);
  return result;
}

/** Large and rarely needed, loaded through GET /completed instead. */
export const NOT_ARCHIVE = `type <> 'completion' AND NOT (type = 'task' AND checked = 1)`;

function readChanges(app: AppContext, user_id: ID, since: number | null): SyncResponse['changes'] {
  const { db } = app;
  const visible = visibleScopes(db, user_id);
  const show = (row: EntityRow) => ({ type: row.type, id: row.id, data: row.deleted ? null : present(row, visible) });
  if (since === null) {
    return db.all<EntityRow>(`SELECT * FROM entity WHERE deleted = 0 AND ${VISIBLE_SQL} AND ${NOT_ARCHIVE} ORDER BY rev`, ...visibleParams(visible)).map(show);
  }

  // Any change of the own membership row resends or removes its scope. That also covers "removed and added again".
  const memberships = db.all<{ scope: string; deleted: number }>(
    `SELECT scope, deleted FROM entity WHERE type IN ('project_member', 'workspace_member') AND user_id = ? AND rev > ?`, user_id, since);
  const gained = memberships.filter((m) => !m.deleted).map((m) => m.scope);
  const reduced = JSON.stringify(memberships.filter((m) => m.deleted || visible.guest.includes(m.scope)).map((m) => m.scope));

  const changes = new Map<string, { type: EntityType; id: ID; data: Entity | null }>();
  const gone = db.all<{ type: EntityType; id: ID }>(
    `SELECT type, id FROM entity WHERE scope IN (SELECT value FROM json_each(?1)) AND (deleted = 0 OR rev > ?2)
     UNION SELECT type, id FROM scope_exit WHERE rev > ?2 AND scope IN (SELECT value FROM json_each(?1) UNION SELECT value FROM json_each(?3))`,
    reduced, since, JSON.stringify([...visible.full, ...visible.guest]));
  for (const { type, id } of gone) changes.set(`${type} ${id}`, { type, id, data: null });
  // Still visible in another scope: the current state wins over the removal.
  // Two queries, because with OR SQLite would read all rows of the user every time.
  const present_ = db.all<EntityRow>(`SELECT * FROM entity WHERE ${VISIBLE_SQL} AND rev > ?`, ...visibleParams(visible), since);
  if (gained.length) present_.push(...db.all<EntityRow>(
    `SELECT * FROM entity WHERE ${VISIBLE_SQL} AND deleted = 0 AND ${NOT_ARCHIVE} AND scope IN (SELECT value FROM json_each(?))`,
    ...visibleParams(visible), JSON.stringify(gained)));
  for (const row of present_) changes.set(`${row.type} ${row.id}`, show(row));
  // A guest sees a folder because of the projects in it, so folders come and go without a change of their own.
  if (visible.guest.length && (memberships.length || db.get(`SELECT 1 FROM entity WHERE type = 'project' AND rev > ? AND scope IN (SELECT value FROM json_each(?))`, since, JSON.stringify(visible.full)))) {
    for (const row of db.all<EntityRow & { seen: number }>(
      `SELECT *, ${VISIBLE_SQL} AS seen FROM entity WHERE type = 'folder' AND scope IN (SELECT value FROM json_each(?)) AND (deleted = 0 OR rev > ?)`,
      ...visibleParams(visible), JSON.stringify(visible.guest), since)) changes.set(`folder ${row.id}`, row.seen ? show(row) : { type: 'folder', id: row.id, data: null });
  }
  return [...changes.values()];
}

export function sync(app: AppContext, user_id: ID, client: EngineContext['client'], body: unknown): SyncResponse {
  const { sync_token, commands = [] } = validate(body);
  const results: SyncResponse['results'] = {};
  for (const command of commands) results[command.uuid] = runCommand(app, user_id, client, command);

  const { value: rev } = app.db.get<{ value: number }>(`SELECT value FROM meta WHERE key = 'rev'`)!;
  // Restoring a backup raises the counter; tokens from before are then below min_sync_token and unusable.
  const { value: min } = app.db.get<{ value: number }>(`SELECT value FROM meta WHERE key = 'min_sync_token'`) ?? { value: 0 };
  const since = /^\d{1,15}$/.test(sync_token) && Number(sync_token) <= rev && Number(sync_token) >= min ? Number(sync_token) : null;
  return { sync_token: String(rev), full_sync: since === null, user: me(app, user_id), users: knownUsers(app.db, user_id), changes: readChanges(app, user_id, since), results };
}

export function me(app: AppContext, user_id: ID): SyncResponse['user'] {
  const u = app.db.get<UserRow>('SELECT * FROM user WHERE id = ?', user_id)!;
  return { id: u.id, email: u.email, name: u.name, avatar_file_id: u.avatar_file_id, status: parseStatus(u.status), is_server_admin: Boolean(u.is_admin) };
}
