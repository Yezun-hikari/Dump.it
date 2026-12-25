import type { FastifyBaseLogger } from 'fastify';
import { execute, type Command, type DomainEvent, type EngineContext, type ID } from '@dumpit/shared';
import type { Config, RegistrationMode } from './config.ts';
import { type Db, now, SqliteStore } from './db.ts';
import { onEvents } from './events.ts';
import { checkCommand } from './guard.ts';
import { dropInvitations } from './invitations.ts';

export interface AdminSettings { registration: RegistrationMode; public_projects: boolean }

/** Everything a route or a background job needs. Available as `app.ctx`. */
export class AppContext {
  readonly config: Config;
  readonly db: Db;
  readonly store: SqliteStore;
  readonly log: FastifyBaseLogger;
  /** Replaced by ws.ts: tells the clients of these scopes to sync. */
  notify: (scopes: string[]) => void = () => {};

  constructor(config: Config, db: Db, log: FastifyBaseLogger) {
    this.config = config;
    this.db = db;
    this.store = new SqliteStore(db);
    this.log = log;
  }

  /** Every write to entities goes through here (or run), so that clients hear about it. */
  transaction<T>(fn: () => T): T {
    try {
      const result = this.db.transaction(fn);
      this.notify(this.store.takeTouched());
      return result;
    } catch (error) {
      this.store.takeTouched();
      throw error;
    }
  }

  /** Executes commands as one unit. The uuid must be unique, the engine derives ids of new rows from it. `record` runs in the
   *  same transaction. */
  run(user_id: ID, client: EngineContext['client'], commands: Command[], record?: () => void): DomainEvent[] {
    const batches: { events: DomainEvent[]; ctx: EngineContext }[] = [];
    this.transaction(() => {
      for (const command of commands) {
        const current = now();
        // An offline command keeps its own time, but nobody can act in the future.
        const ctx: EngineContext = { user_id, client, now: command.at && command.at < current ? command.at : current };
        checkCommand(this, user_id, command);
        batches.push({ ctx, events: execute(this.store, command, ctx).events });
        dropInvitations(this, user_id, command);
      }
      record?.();
    });
    for (const { events, ctx } of batches) {
      try {
        onEvents(events, { ...ctx, app: this });
      } catch (error) {
        this.log.error(error, 'onEvents failed');
      }
    }
    return batches.flatMap((b) => b.events);
  }

  adminSettings(): AdminSettings {
    const row = this.db.get<{ value: string }>(`SELECT value FROM meta WHERE key = 'admin_settings'`);
    return { registration: this.config.registration, public_projects: this.config.publicProjects, ...(row && JSON.parse(row.value)) };
  }
}
