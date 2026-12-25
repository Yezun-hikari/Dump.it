import type { Entity, EntityMap, EntityType, ID, UserPublic, UserStatus } from '@dumpit/shared';
import { type Db, type EntityRow, parseRow } from './db.ts';

export interface UserRow {
  id: ID; email: string; email_verified: number; name: string; password: string; avatar_file_id: ID | null; status: string | null;
  is_admin: number; is_disabled: number; is_deleted: number;
  totp_secret: string | null; totp_pending: string | null; totp_last: number; created_at: string;
}

/** All reads for a user are limited by this. `guest` scopes only show workspace, own membership and the folders of the own projects. */
export interface Visible { user_id: ID; full: string[]; guest: string[] }

export function visibleScopes(db: Db, user_id: ID): Visible {
  const rows = db.all<{ scope: string; guest: number }>(
    `SELECT scope, type = 'workspace_member' AND json_extract(data, '$.role') = 'guest' AS guest FROM entity
     WHERE type IN ('project_member', 'workspace_member') AND user_id = ? AND deleted = 0`, user_id);
  return {
    user_id,
    full: [`u:${user_id}`, ...rows.filter((r) => !r.guest).map((r) => r.scope)],
    guest: rows.filter((r) => r.guest).map((r) => r.scope),
  };
}

/** Bind with `...visibleParams(v)`. */
export const VISIBLE_SQL = `(scope IN (SELECT value FROM json_each(?)) OR
  (scope IN (SELECT value FROM json_each(?)) AND (type = 'workspace' OR (type = 'workspace_member' AND user_id = ?) OR
    (type = 'folder' AND id IN (SELECT json_extract(p.data, '$.folder_id') FROM entity p WHERE p.type = 'project' AND p.deleted = 0 AND p.scope IN (SELECT value FROM json_each(?)))))))`;
export const visibleParams = (v: Visible) => [JSON.stringify(v.full), JSON.stringify(v.guest), v.user_id, JSON.stringify(v.full)];

/** Guests must not get the invite link, it would make them members. */
export function present(row: EntityRow, v: Visible): Entity {
  const entity = parseRow(row) as Entity;
  return row.type === 'workspace' && v.guest.includes(row.scope) ? { ...entity, invite_token: null } as Entity : entity;
}

export function getVisible<T extends EntityType>(db: Db, user_id: ID, type: T, id: ID): EntityMap[T] | undefined {
  const v = visibleScopes(db, user_id);
  const row = db.get<EntityRow>(`SELECT * FROM entity WHERE type = ? AND id = ? AND deleted = 0 AND ${VISIBLE_SQL}`, type, id, ...visibleParams(v));
  return row && (present(row, v) as EntityMap[T]);
}

export function parseStatus(json: string | null): UserStatus | null {
  const status = json ? (JSON.parse(json) as UserStatus) : null;
  return status && (!status.ends_at || status.ends_at > new Date().toISOString()) ? status : null;
}
export const toPublic = (u: UserRow): UserPublic => ({
  id: u.id, name: u.name, email: u.email, avatar_file_id: u.avatar_file_id, is_deleted: Boolean(u.is_deleted), status: parseStatus(u.status),
});

/** "+scope": the few members are found by type; the index of the scope would go through all tasks. */
const MEMBER_OF = `type IN ('project_member', 'workspace_member') AND deleted = 0 AND +scope IN`;

/** The user, everybody in the same projects and workspaces, and who has invited the user. */
export function knownUsers(db: Db, user_id: ID): UserPublic[] {
  return db.all<UserRow>(
    `SELECT * FROM user WHERE id = ? OR id IN (
       SELECT user_id FROM entity WHERE ${MEMBER_OF} (SELECT value FROM json_each(?))
       UNION SELECT json_extract(data, '$.actor_id') FROM entity
         WHERE type = 'notification' AND user_id = ? AND deleted = 0 AND json_extract(data, '$.invitation.state') = 'invited')`,
    user_id, JSON.stringify(visibleScopes(db, user_id).full), user_id).map(toPublic);
}

/** User ids behind changed scopes. */
export function usersOfScopes(db: Db, scopes: string[]): ID[] {
  return db.all<{ user_id: ID }>(
    `SELECT substr(value, 3) AS user_id FROM json_each(?1) WHERE value LIKE 'u:%' UNION
     SELECT user_id FROM entity WHERE ${MEMBER_OF} (SELECT value FROM json_each(?1))`,
    JSON.stringify(scopes)).map((r) => r.user_id);
}
