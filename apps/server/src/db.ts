import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite';
import type { EntityMap, EntityType, ID, Store } from '@dumpit/shared';
import { ApiError } from './errors.ts';
import { FEATURES } from './features.ts';

/** Append only: PRAGMA user_version counts the applied entries. */
const MIGRATIONS = [
  `
  CREATE TABLE meta (key TEXT PRIMARY KEY, value ANY) STRICT;
  INSERT INTO meta VALUES ('rev', 0);

  CREATE TABLE entity (
    type TEXT NOT NULL, id TEXT NOT NULL, scope TEXT NOT NULL,
    project_id TEXT, parent_id TEXT, task_id TEXT, user_id TEXT,
    checked INTEGER NOT NULL DEFAULT 0, rev INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL,
    PRIMARY KEY (type, id)
  ) STRICT;
  CREATE INDEX entity_scope ON entity (scope, rev);
  CREATE INDEX entity_project ON entity (type, project_id) WHERE project_id IS NOT NULL;
  CREATE INDEX entity_parent ON entity (type, parent_id) WHERE parent_id IS NOT NULL;
  CREATE INDEX entity_task ON entity (type, task_id) WHERE task_id IS NOT NULL;
  CREATE INDEX entity_user ON entity (type, user_id) WHERE user_id IS NOT NULL;
  CREATE INDEX entity_section ON entity (type, json_extract(data, '$.section_id')) WHERE type = 'task';
  CREATE INDEX entity_completed ON entity (json_extract(data, '$.completed_at')) WHERE type = 'completion' AND deleted = 0;

  -- An entity that moved to another scope: whoever only sees the old scope must drop it.
  CREATE TABLE scope_exit (type TEXT NOT NULL, id TEXT NOT NULL, scope TEXT NOT NULL, rev INTEGER NOT NULL) STRICT;
  CREATE INDEX scope_exit_scope ON scope_exit (scope, rev);

  CREATE TABLE user (
    id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, email_verified INTEGER NOT NULL DEFAULT 0,
    name TEXT NOT NULL, password TEXT NOT NULL, avatar_file_id TEXT, status TEXT,
    is_admin INTEGER NOT NULL DEFAULT 0, is_disabled INTEGER NOT NULL DEFAULT 0, is_deleted INTEGER NOT NULL DEFAULT 0,
    totp_secret TEXT, totp_pending TEXT, totp_last INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE recovery_code (user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE, hash TEXT NOT NULL, PRIMARY KEY (user_id, hash)) STRICT;
  CREATE TABLE token (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('session', 'read', 'write', 'reset', 'email')),
    hash TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT, expires_at TEXT
  ) STRICT;
  CREATE INDEX token_user ON token (user_id);
  CREATE TABLE command_log (
    user_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE, uuid TEXT NOT NULL, result TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (user_id, uuid)
  ) STRICT;
  CREATE TABLE invitation (
    id TEXT PRIMARY KEY, project_id TEXT, workspace_id TEXT, email TEXT NOT NULL COLLATE NOCASE, role TEXT NOT NULL,
    secret_hash TEXT NOT NULL, inviter_id TEXT NOT NULL REFERENCES user(id) ON DELETE CASCADE,
    state TEXT NOT NULL DEFAULT 'invited', user_id TEXT, created_at TEXT NOT NULL,
    CHECK ((project_id IS NULL) <> (workspace_id IS NULL))
  ) STRICT;
  CREATE INDEX invitation_email ON invitation (email);
  CREATE INDEX invitation_project ON invitation (project_id);
  CREATE INDEX invitation_workspace ON invitation (workspace_id);
  `,
  ...FEATURES.map((f) => f.sql ?? ''),
];
export const MIGRATION_COUNT = MIGRATIONS.length;

export class Db {
  readonly raw: DatabaseSync;
  #statements = new Map<string, StatementSync>();
  #depth = 0;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.raw = new DatabaseSync(join(dataDir, 'dumpit.db'));
    this.raw.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000');
    // SQLite's own lower() only knows ASCII, so "Ä" would not find "ä".
    this.raw.function('fold', { deterministic: true }, (s) => String(s ?? '').toLowerCase());
    const { user_version } = this.get<{ user_version: number }>('PRAGMA user_version')!;
    if (user_version > MIGRATIONS.length) throw new Error('The database was created by a newer version of Dump.it');
    MIGRATIONS.slice(user_version).forEach((sql, i) =>
      this.transaction(() => this.raw.exec(`${sql}; PRAGMA user_version = ${user_version + i + 1}`)),
    );
  }

  #prepare(sql: string): StatementSync {
    let statement = this.#statements.get(sql);
    if (!statement) this.#statements.set(sql, (statement = this.raw.prepare(sql)));
    return statement;
  }
  get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
    return this.#prepare(sql).get(...params) as T | undefined;
  }
  all<T>(sql: string, ...params: SQLInputValue[]): T[] {
    return this.#prepare(sql).all(...params) as T[];
  }
  /** Returns the number of changed rows. */
  run(sql: string, ...params: SQLInputValue[]): number {
    return Number(this.#prepare(sql).run(...params).changes);
  }

  /** Synchronous on purpose: with one connection an await inside would let other requests into the transaction. */
  transaction<T>(fn: () => T): T {
    if (this.#depth > 0) return fn();
    this.raw.exec('BEGIN IMMEDIATE');
    this.#depth++;
    try {
      const result = fn();
      this.raw.exec('COMMIT');
      return result;
    } catch (error) {
      if (this.raw.isTransaction) this.raw.exec('ROLLBACK');
      throw error;
    } finally {
      this.#depth--;
    }
  }
}

export const now = () => new Date().toISOString();

export interface EntityRow { type: EntityType; id: ID; scope: string; rev: number; deleted: number; data: string }

export function scopeOf(type: EntityType, entity: object): string {
  const e = entity as Record<string, string | null | undefined>;
  switch (type) {
    case 'project': return `p:${e.id}`;
    case 'project_member': case 'section': case 'task': case 'comment': case 'completion': return `p:${e.project_id}`;
    case 'workspace': return `w:${e.id}`;
    case 'workspace_member': case 'folder': return `w:${e.workspace_id}`;
    case 'filter': case 'template': return e.workspace_id ? `w:${e.workspace_id}` : `u:${e.user_id}`;
    case 'view_options': return e.user_id ? `u:${e.user_id}` : `p:${e.project_id}`;
    case 'project_pref': case 'label': case 'reminder': case 'day_order': case 'notification': case 'user_settings': return `u:${e.user_id}`;
  }
}

export function parseRow<T extends EntityType>(row: { data: string; rev: number }): EntityMap[T] {
  return { ...JSON.parse(row.data), rev: row.rev };
}

const COLUMNS = new Set(['id', 'project_id', 'parent_id', 'task_id', 'user_id', 'checked']);

export class SqliteStore implements Store {
  /** Scopes changed since the last takeTouched(). */
  #touched = new Set<string>();
  readonly db: Db;
  constructor(db: Db) { this.db = db; }

  get<T extends EntityType>(type: T, id: ID): EntityMap[T] | undefined {
    const row = this.db.get<EntityRow>('SELECT data, rev FROM entity WHERE type = ? AND id = ? AND deleted = 0', type, id);
    return row && parseRow<T>(row);
  }

  list<T extends EntityType>(type: T, where: Partial<EntityMap[T]>): EntityMap[T][] {
    let sql = 'SELECT data, rev FROM entity WHERE type = ? AND deleted = 0';
    const params: SQLInputValue[] = [type];
    const { project_id, parent_id, task_id } = where as Record<string, unknown>;
    const narrow = project_id ?? parent_id ?? task_id;
    for (const [field, value] of Object.entries(where)) {
      if (value === undefined) continue;
      if (!/^\w+$/.test(field) || (typeof value === 'object' && value !== null)) throw new Error(`Cannot query ${type}.${field}`);
      // Not every type has every column value (a filter has no project_id), and those columns are then NULL like the field.
      // "= ?" and not "IS ?": only then SQLite uses the partial indexes, which leave out NULL. "+" keeps it from
      // choosing the index of the user, who may have thousands of rows, when a project or task is given.
      const column = COLUMNS.has(field) ? (field === 'user_id' && narrow ? '+user_id' : field) : `json_extract(data, '$.${field}')`;
      sql += ` AND ${column} ${value === null ? 'IS' : '='} ?`;
      params.push(typeof value === 'boolean' ? Number(value) : (value as SQLInputValue));
    }
    return this.db.all<EntityRow>(`${sql} ORDER BY rowid`, ...params).map(parseRow<T>);
  }

  put<T extends EntityType>(type: T, entity: EntityMap[T]): void {
    const e = entity as unknown as Record<string, SQLInputValue | undefined>;
    const { rev: _, ...data } = e;
    const scope = scopeOf(type, entity);
    const old = this.db.get<{ scope: string; deleted: number }>('SELECT scope, deleted FROM entity WHERE type = ? AND id = ?', type, entity.id);
    // The activity log keeps the id: whoever took it again would read the history of the deleted project.
    if (type === 'project' && old?.deleted) throw new ApiError('conflict', 'This id belonged to a deleted project');
    const rev = this.#nextRev();
    if (old && old.scope !== scope) {
      this.db.run('INSERT INTO scope_exit (type, id, scope, rev) VALUES (?, ?, ?, ?)', type, entity.id, old.scope, rev);
      this.#touched.add(old.scope);
    }
    this.db.run(
      `INSERT INTO entity (type, id, scope, project_id, parent_id, task_id, user_id, checked, rev, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (type, id) DO UPDATE SET scope = excluded.scope, project_id = excluded.project_id, parent_id = excluded.parent_id,
         task_id = excluded.task_id, user_id = excluded.user_id, checked = excluded.checked, rev = excluded.rev, deleted = 0, data = excluded.data`,
      type, entity.id, scope, e.project_id ?? null, e.parent_id ?? null, e.task_id ?? null, e.user_id ?? null,
      Number(e.checked ?? 0), rev, JSON.stringify(data),
    );
    this.#touch(type, scope, e.user_id);
  }

  remove(type: EntityType, id: ID): void {
    const row = this.db.get<{ scope: string; user_id: string | null }>(
      `UPDATE entity SET deleted = 1, data = 'null', rev = ? WHERE type = ? AND id = ? AND deleted = 0 RETURNING scope, user_id`,
      this.#nextRev(), type, id,
    );
    if (row) this.#touch(type, row.scope, row.user_id);
  }

  #nextRev(): number {
    return this.db.get<{ value: number }>(`UPDATE meta SET value = value + 1 WHERE key = 'rev' RETURNING value`)!.value;
  }
  #touch(type: EntityType, scope: string, user_id: unknown) {
    this.#touched.add(scope);
    // Somebody who just lost access is no longer found through the scope.
    if (type === 'project_member' || type === 'workspace_member') this.#touched.add(`u:${user_id}`);
  }
  takeTouched(): string[] {
    const scopes = [...this.#touched];
    this.#touched.clear();
    return scopes;
  }
}
