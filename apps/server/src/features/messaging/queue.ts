import { randomUUID } from 'node:crypto';
import type { ID } from '@dumpit/shared';
import type { AppContext } from '../../context.ts';
import { now } from '../../db.ts';

/** Persistent queue for everything that leaves the server because of an event. */
export const QUEUE_SQL = `
  CREATE TABLE delivery (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, channel TEXT NOT NULL CHECK (channel IN ('mail', 'push', 'webhook')),
    target TEXT NOT NULL, -- webhook or push device; the user for mail
    event TEXT NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'sending', 'delivered', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 0, next_at INTEGER NOT NULL, status INTEGER, error TEXT, created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX delivery_due ON delivery (channel, next_at) WHERE state = 'pending';
  CREATE INDEX delivery_target ON delivery (target, created_at);
`;

export type Channel = 'mail' | 'push' | 'webhook';
export interface Delivery { id: ID; user_id: ID; channel: Channel; target: ID; event: string; payload: string; attempts: number; next_at: number; created_at: string }
/** `gone`: there is nobody to send it to any more, no further attempt. */
export type Outcome = { ok: boolean; status?: number | null; error?: string; gone?: boolean };
export type Sender = (app: AppContext, delivery: Delivery, signal: AbortSignal) => Promise<Outcome>;

const MINUTE = 60_000;
const RETRIES: Record<Channel, number[]> = {
  mail: [MINUTE, 10 * MINUTE, 60 * MINUTE], push: [MINUTE, 5 * MINUTE, 30 * MINUTE], webhook: [15 * MINUTE, 15 * MINUTE, 15 * MINUTE],
};
const PARALLEL = 8;
const LOG_ENTRIES = 100;

/** Sent after the surrounding transaction has been committed. */
export function enqueue(app: AppContext, user_id: ID, channel: Channel, target: ID, event: string, payload: object): void {
  app.db.run('INSERT INTO delivery (id, user_id, channel, target, event, payload, next_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    randomUUID(), user_id, channel, target, event, JSON.stringify(payload), Date.now(), now());
}

export class Queue {
  readonly #app: AppContext;
  readonly #senders: Record<Channel, Sender>;
  readonly #active: Record<Channel, Set<Promise<void>>> = { mail: new Set(), push: new Set(), webhook: new Set() };
  readonly #abort = new AbortController();

  constructor(app: AppContext, senders: Record<Channel, Sender>) {
    this.#app = app;
    this.#senders = senders;
    // Interrupted by the end of the process. Receivers recognise a repetition by the delivery id or the tag.
    app.db.run(`UPDATE delivery SET state = 'pending' WHERE state = 'sending'`);
  }

  /** Starts whatever is due. The channels do not wait for each other. */
  pump(): void {
    for (const [channel, active] of Object.entries(this.#active) as [Channel, Set<Promise<void>>][]) {
      while (active.size < PARALLEL && !this.#abort.signal.aborted) {
        const next = this.#app.db.get<Delivery>(
          `UPDATE delivery SET state = 'sending', attempts = attempts + 1 WHERE id = (
             SELECT id FROM delivery WHERE state = 'pending' AND channel = ? AND next_at <= ? ORDER BY next_at, rowid LIMIT 1) RETURNING *`, channel, Date.now());
        if (!next) break;
        const work = this.#send(next).catch((error) => this.#app.log.error(error, 'Delivery failed')).finally(() => {
          active.delete(work);
          this.pump();
        });
        active.add(work);
      }
    }
  }

  async #send(d: Delivery): Promise<void> {
    const { db } = this.#app;
    let result: Outcome;
    try {
      result = await this.#senders[d.channel](this.#app, d, this.#abort.signal);
    } catch (error) {
      result = { ok: false, error: (error as Error).message };
    }
    if (this.#abort.signal.aborted) return; // the database is closed, the next start tries again
    const wait = result.ok || result.gone ? undefined : RETRIES[d.channel][d.attempts - 1];
    if (d.channel !== 'webhook' && wait === undefined) {
      if (!result.ok && !result.gone) this.#app.log.warn({ channel: d.channel, event: d.event, reason: result.error }, 'Message given up');
      return void db.run('DELETE FROM delivery WHERE id = ?', d.id);
    }
    db.run('UPDATE delivery SET state = ?, next_at = ?, status = ?, error = ? WHERE id = ?',
      wait !== undefined ? 'pending' : result.ok ? 'delivered' : 'failed', Date.now() + (wait ?? 0), result.status ?? null, result.error ?? null, d.id);
    if (wait === undefined) {
      db.run(`DELETE FROM delivery WHERE target = ?1 AND state IN ('delivered', 'failed') AND id NOT IN (
        SELECT id FROM delivery WHERE target = ?1 ORDER BY created_at DESC, rowid DESC LIMIT ${LOG_ENTRIES})`, d.target);
    }
  }

  nextAt = () => this.#app.db.get<{ at: number | null }>(`SELECT min(next_at) AS at FROM delivery WHERE state = 'pending'`)!.at ?? Infinity;

  /** Until nothing is being sent any more. */
  async idle(): Promise<void> {
    for (let all = this.#all(); all.length; all = this.#all()) await Promise.all(all);
  }
  #all = () => Object.values(this.#active).flatMap((set) => [...set]);

  stop = () => this.#abort.abort();
}
