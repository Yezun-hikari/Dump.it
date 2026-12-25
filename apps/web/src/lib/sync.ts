import { ApiError } from './api.ts';
import { memoryDb, type Changes, type Db, type FailedCommand, type Meta, type QueueItem } from './db.ts';
import { createValue } from './store.ts';
import {
  CommandError, execute, inverse, MemoryStore,
  type Command, type EngineContext, type Entity, type EntityMap, type EntityType, type ID, type Store, type SyncRequest, type SyncResponse,
} from '@dumpit/shared';

/** Pending commands write here; reads fall through to the confirmed state. Dropping the overlay undoes them all. */
export class OverlayStore implements Store {
  private readonly over = new Map<EntityType, Map<ID, Entity | null>>();
  readonly touched = new Set<EntityType>();
  private readonly base: Store;
  constructor(base: Store) { this.base = base; }

  get<T extends EntityType>(type: T, id: ID): EntityMap[T] | undefined {
    const own = this.over.get(type)?.get(id);
    return own === undefined ? this.base.get(type, id) : ((own ?? undefined) as EntityMap[T] | undefined);
  }
  list<T extends EntityType>(type: T, where: Partial<EntityMap[T]>): EntityMap[T][] {
    const own = this.over.get(type);
    const rows = this.base.list(type, where);
    if (!own?.size) return rows;
    const fields = Object.entries(where).filter(([, v]) => v !== undefined);
    const result = rows.filter((r) => !own.has(r.id));
    for (const e of own.values()) {
      if (e && fields.every(([k, v]) => (e as unknown as Record<string, unknown>)[k] === v)) result.push(e as EntityMap[T]);
    }
    return result;
  }
  put<T extends EntityType>(type: T, entity: EntityMap[T]): void { this.write(type, entity.id, entity); }
  remove(type: EntityType, id: ID): void { this.write(type, id, null); }
  private write(type: EntityType, id: ID, value: Entity | null) {
    let map = this.over.get(type);
    if (!map) this.over.set(type, (map = new Map()));
    map.set(id, value);
    this.touched.add(type);
  }
  clear(): void {
    for (const type of this.over.keys()) this.touched.add(type);
    this.over.clear();
  }
}

export interface SyncStatus {
  ready: boolean; // there is data to show
  online: boolean;
  syncing: boolean;
  error: string | null; // code of the last failed sync, null after a good one
  pending: number;
  failed: FailedCommand[];
  last_sync: number | null;
}

type Message =
  | { kind: 'queue' } // the stored queue or failed list changed
  | { kind: 'synced'; prev: string; full: boolean; changes: Changes; meta: Meta };

export interface SyncOptions {
  user_id: ID;
  db: Db;
  client: EngineContext['client'];
  send(body: SyncRequest): Promise<SyncResponse>;
  /** Runs `body` while no other tab of this account does the same. */
  lock?<T>(body: () => Promise<T>): Promise<T>;
  channel?: { postMessage(message: unknown): void; close(): void; onmessage: ((e: MessageEvent) => void) | null };
  now?(): string;
}

const BATCH = 100;
/**
 * `not_found` is no error for these: only the server knows projects one is not a member of, and an occurrence that was
 * completed on another device first has nothing to restore.
 */
const MAY_BE_MISSING = new Set(['project_join', 'restore_occurrence']);
const REJECTED = [400, 413, 422];

export class SyncClient {
  readonly user_id: ID;
  /** Confirmed state plus pending commands. Read-only for the UI; change data with `dispatch`. */
  readonly store: OverlayStore;
  meta: Meta = { token: '*', user: null, users: [] };
  status: SyncStatus = { ready: false, online: true, syncing: false, error: null, pending: 0, failed: [], last_sync: null };

  private base = new MemoryStore();
  private pending: QueueItem[] = [];
  private readonly opts: SyncOptions;
  private db: Db;
  private batch = BATCH;
  private epoch = 0; // raised with every applied server answer
  private writes: Promise<unknown> = Promise.resolve();
  private running: Promise<void> | null = null;
  private again = false;
  private closed = false;
  private degraded = false;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private attempts = 0;
  private readonly versions = new Map<EntityType, number>();
  private readonly listeners = new Set<() => void>();

  constructor(opts: SyncOptions) {
    this.opts = opts;
    this.user_id = opts.user_id;
    this.db = opts.db;
    // The base is swapped on reload, so the overlay reads it through this indirection.
    this.store = new OverlayStore({
      get: (t, id) => this.base.get(t, id), list: (t, w) => this.base.list(t, w),
      put: (t, e) => this.base.put(t, e), remove: (t, id) => this.base.remove(t, id),
    });
    if (opts.channel) opts.channel.onmessage = (e) => { void this.receive(e.data as Message); };
  }

  // ---------- observing ----------
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  version(type: EntityType): number { return this.versions.get(type) ?? 0; }
  private notify(status: Partial<SyncStatus> = {}) {
    for (const t of this.store.touched) this.versions.set(t, this.version(t) + 1);
    this.store.touched.clear();
    this.status = { ...this.status, pending: this.pending.length, ...status };
    for (const l of [...this.listeners]) l();
  }

  // ---------- local changes ----------
  /**
   * Runs the commands at once and queues them. All or nothing: throws CommandError when one is invalid.
   * Returns the commands that undo them, or [] when that is impossible.
   */
  dispatch(input: Pick<Command, 'type' | 'args'>[]): Command[] {
    const at = this.opts.now?.() ?? new Date().toISOString();
    const commands = input.map(({ type, args }): Command => ({ uuid: crypto.randomUUID(), type, args: this.complete(type, args), at }));
    const undo: Command[][] = [];
    try {
      for (const c of commands) {
        undo.unshift(inverse(this.store, c, this.context(c)));
        try { execute(this.store, c, this.context(c)); } catch (e) {
          if (!(e instanceof CommandError && e.code === 'not_found' && MAY_BE_MISSING.has(c.type))) throw e;
        }
      }
    } catch (e) {
      this.rebase();
      this.notify();
      throw e;
    }
    const items: QueueItem[] = commands.map((command) => ({ command }));
    this.pending.push(...items);
    this.writes = this.writes.then(async () => {
      if (!this.pending.includes(items[0]!)) return; // already taken over by degrade()
      try {
        const seqs = await this.db.enqueue(commands);
        items.forEach((item, i) => { item.seq = seqs[i]; });
        this.post({ kind: 'queue' });
      } catch (e) { await this.degrade(e); }
    });
    this.notify();
    void this.sync();
    return undo.every((u) => u.length) ? undo.flat() : [];
  }

  /** Tells the server which occurrence was ticked, so that two devices do not complete two of them. */
  private complete(type: string, args: Command['args']): Command['args'] {
    if (type !== 'task_complete' || args.due_date !== undefined) return args;
    return { ...args, due_date: this.store.get('task', args.id as ID)?.due?.date ?? null };
  }

  /** Resolves when all changes are safe in the local storage. After that the window may be closed. */
  persisted(): Promise<unknown> { return this.writes; }

  private context(c: Command): EngineContext {
    return { user_id: this.user_id, now: c.at!, client: this.opts.client };
  }

  private rebase() {
    this.store.clear();
    for (const { command } of this.pending) {
      // A command that no longer fits is judged by the server; its answer explains the reason.
      try { execute(this.store, command, this.context(command)); } catch { /* see above */ }
    }
  }

  /** Makes entities known that a sync leaves out (completed tasks loaded through REST), so commands can act on them. */
  remember<T extends EntityType>(type: T, entities: EntityMap[T][]): void {
    for (const e of entities) {
      const known = this.base.get(type, e.id);
      if (!known || (known.rev ?? 0) < (e.rev ?? 0)) { this.base.put(type, e); this.store.touched.add(type); }
    }
    if (!this.store.touched.size) return;
    this.rebase();
    this.notify();
  }

  // ---------- persistence and other tabs ----------
  async load(): Promise<void> {
    let snapshot, epoch;
    do { // an answer that was applied while reading makes the read outdated
      epoch = this.epoch;
      try { snapshot = await this.db.load(); } catch (e) { await this.degrade(e); snapshot = await this.db.load(); }
    } while (epoch !== this.epoch);
    this.epoch++;
    const { token, user, users } = snapshot;
    this.meta = { token, user, users };
    for (const t of new Set(snapshot.entities.map((e) => e.type))) this.store.touched.add(t);
    for (const t of this.versions.keys()) this.store.touched.add(t); // types that are empty now
    this.base = new MemoryStore();
    for (const e of snapshot.entities) this.base.put(e.type, e.data as never);
    this.pending = this.merge(snapshot.queue);
    this.rebase();
    this.notify({ failed: snapshot.failed, ready: token !== '*' || this.status.ready });
  }

  /** Stored queue first, then own commands whose write has not finished. */
  private merge(stored: QueueItem[]): QueueItem[] {
    const known = new Set(stored.map((q) => q.command.uuid));
    return [...stored, ...this.pending.filter((p) => p.seq === undefined && !known.has(p.command.uuid))];
  }

  private post(m: Message) { if (!this.closed) this.opts.channel?.postMessage(m); }

  private async receive(m: Message) {
    if (this.closed) return;
    if (this.degraded) return void this.sync(); // nothing is shared with other tabs any more
    try {
      if (m.kind === 'synced' && m.prev === this.meta.token) this.apply(m.full, m.changes, m.meta, []);
      else if (m.kind === 'synced' && m.meta.token !== this.meta.token) return await this.load();
      let epoch;
      do { // as in load()
        epoch = this.epoch;
        const { queue, failed } = await this.db.load();
        if (epoch !== this.epoch) continue;
        this.pending = this.merge(queue);
        this.rebase();
        this.notify({ failed });
      } while (epoch !== this.epoch);
      // The other window may have been closed before it could send, like the small Quick Add window.
      if (this.pending.length && !this.running) {
        clearTimeout(this.retry);
        this.retry = setTimeout(() => { void this.sync(); }, 3000);
      }
    } catch (e) { await this.degrade(e); }
  }

  /**
   * Storage is blocked, full or closed: go on in memory and load everything from the server again.
   * Commands left in the storage are sent again at the next start; the server ignores known uuids.
   */
  private async degrade(cause: unknown) {
    if (this.closed || this.degraded) return;
    this.degraded = true;
    console.error('Local storage failed, continuing in memory', cause);
    this.meta = { ...this.meta, token: '*' };
    this.db = memoryDb({ ...this.meta, queue: this.pending, failed: this.status.failed });
    this.pending = await this.db.queue();
  }

  async dismissFailed(): Promise<void> {
    this.notify({ failed: [] });
    await this.db.clearFailed();
    this.post({ kind: 'queue' });
  }

  /** Loads everything again; unsent changes stay. */
  async reset(): Promise<void> {
    await this.db.setToken('*');
    await this.sync();
  }

  // ---------- talking to the server ----------
  /** Resolves when the queue is empty or the attempt has failed (see `status`). Never rejects. */
  sync(): Promise<void> {
    this.again = true;
    this.running ??= this.run().finally(() => {
      this.running = null;
      if (this.again && !this.closed) void this.sync(); // asked for after the loop had ended
    });
    return this.running;
  }

  private async run() {
    clearTimeout(this.retry);
    this.notify({ syncing: true });
    try {
      let more = true;
      while ((more || this.again) && !this.closed) {
        this.again = false;
        more = await (this.opts.lock ? this.opts.lock(() => this.cycle()) : this.cycle());
      }
      this.attempts = 0;
      if (!this.closed) this.notify({ syncing: false, online: true, error: null, ready: true, last_sync: Date.now() });
    } catch (e) {
      this.again = false;
      if (this.closed) return;
      const status = e instanceof ApiError ? e.status : -1;
      if (status === -1) console.error('Sync failed', e);
      this.notify({ syncing: false, online: status !== 0, error: e instanceof ApiError ? e.code : 'internal' });
      if (status === 401) return; // the session layer asks for a new login
      const delay = Math.min(300_000, 1000 * 2 ** this.attempts++) * (0.75 + Math.random() / 2);
      this.retry = setTimeout(() => { void this.sync(); }, delay);
    }
  }

  /** One request. Returns true when there may be more to send. */
  private async cycle(): Promise<boolean> {
    await this.writes;
    if (this.closed) return false;
    let queue: QueueItem[];
    try {
      const token = await this.db.token();
      if (token !== this.meta.token) await this.load(); // another tab was faster, or reset()
      queue = this.merge(await this.db.queue());
    } catch (e) {
      await this.degrade(e);
      queue = [...this.pending];
    }
    const commands = queue.slice(0, this.batch).map((q) => q.command);
    const prev = this.meta.token;
    let res: SyncResponse | null = null;
    let done: string[];
    let failed: FailedCommand[];
    const at = new Date().toISOString();
    try {
      res = await this.opts.send({ sync_token: prev, commands });
      const { results } = res;
      const answered = commands.filter((c) => results[c.uuid]);
      done = answered.map((c) => c.uuid);
      failed = answered.flatMap((command) => {
        const r = results[command.uuid]!;
        return r.ok || (r.code === 'not_found' && command.type === 'restore_occurrence') ? [] : [{ command, code: r.code, message: r.message, at }];
      });
    } catch (e) {
      // The server refuses the request as a whole: find the command that causes it and take it out.
      if (!(e instanceof ApiError) || !REJECTED.includes(e.status) || !commands.length) throw e;
      if (commands.length > 1) { this.batch = Math.ceil(commands.length / 2); return true; }
      done = [commands[0]!.uuid];
      failed = [{ command: commands[0]!, code: 'rejected', message: e.message, at }];
    }
    if (this.closed) return false;
    this.batch = BATCH;
    const meta = res ? { token: res.sync_token, user: res.user, users: res.users } : this.meta;
    const full = res?.full_sync ?? false;
    const changes = res?.changes ?? [];
    this.apply(full, changes, meta, done);
    if (failed.length) this.notify({ failed: [...this.status.failed, ...failed] });
    try {
      await this.db.commit({ full, changes, meta, done, failed });
    } catch (e) { await this.degrade(e); }
    this.post({ kind: 'synced', prev, full, changes, meta });
    return done.length > 0 && queue.length > done.length;
  }

  private apply(full: boolean, changes: Changes, meta: Meta, done: string[]) {
    this.epoch++;
    const before = this.meta;
    this.meta = JSON.stringify([before.user, before.users]) === JSON.stringify([meta.user, meta.users])
      ? { ...before, token: meta.token } : meta; // keeps references stable for React
    if (full) {
      for (const t of this.versions.keys()) this.store.touched.add(t);
      this.base = new MemoryStore();
    }
    for (const { type, id, data } of changes) {
      if (data) this.base.put(type, data as never);
      else this.base.remove(type, id);
      this.store.touched.add(type);
    }
    if (done.length) {
      const gone = new Set(done);
      this.pending = this.pending.filter((p) => !gone.has(p.command.uuid));
    }
    if (changes.length || full || done.length) this.rebase();
    this.notify({ ready: true });
  }

  /** `erase` also deletes the local data (logout). */
  async close(erase = false): Promise<void> {
    this.closed = true;
    clearTimeout(this.retry);
    this.opts.channel?.close();
    this.listeners.clear();
    if (erase) await this.db.destroy().catch(() => {});
  }
}

/**
 * True in exactly one window per account. Only that one shows notifications and feeds badge, reminders and widget.
 * Without HTTPS there are no locks and every tab is one; equal notification tags then avoid doubles.
 */
export const leader = createValue(false);

/** Calls `onChanged` when the server reports changes. Only one tab per account keeps the socket open. */
export function watchServer(opts: { url: string; token: string; name: string; onChanged(): void }): { close(): void } {
  const stop = new AbortController();
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout>;
  let attempts = 0;

  const connect = () => {
    if (stop.signal.aborted) return;
    const again = () => {
      socket = null;
      if (!stop.signal.aborted) timer = setTimeout(connect, Math.min(60_000, 1000 * 2 ** attempts++) * (0.75 + Math.random() / 2));
    };
    let ws: WebSocket;
    try { ws = socket = new WebSocket(opts.url); } catch { return again(); }
    // The token is not in the URL because URLs end up in logs.
    ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token: opts.token }));
    // The first message is "ready": something may have changed while there was no connection.
    ws.onmessage = () => { attempts = 0; opts.onChanged(); };
    ws.onclose = (e) => {
      if (e.code === 4401) opts.onChanged(); // the session has ended: the answer to this sync leads to the login
      again();
    };
  };
  const wake = () => { if (document.visibilityState === 'visible') opts.onChanged(); };
  // Covers proxies without WebSocket support and tabs that are not the one with the socket.
  const poll = setInterval(() => { if (socket?.readyState !== WebSocket.OPEN) wake(); }, 60_000);
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);

  const locks = navigator.locks as LockManager | undefined; // missing without HTTPS
  if (locks) {
    void locks.request(`${opts.name}:socket`, { signal: stop.signal }, () => new Promise<void>((release) => {
      stop.signal.addEventListener('abort', () => release());
      leader.set(true);
      connect();
    })).catch(() => {}); // aborted while waiting
  } else {
    leader.set(true);
    connect();
  }

  return {
    close() {
      stop.abort();
      leader.set(false);
      clearTimeout(timer);
      clearInterval(poll);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      socket?.close();
    },
  };
}
