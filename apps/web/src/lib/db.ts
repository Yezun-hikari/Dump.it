import type { Command, Entity, EntityType, ErrorCode, SyncResponse } from '@dumpit/shared';

export interface QueueItem { seq?: number; command: Command } // no seq = not yet stored
export interface FailedCommand { command: Command; code: ErrorCode | 'rejected'; message: string; at: string }
export type Changes = SyncResponse['changes'];
export interface Meta { token: string; user: SyncResponse['user'] | null; users: SyncResponse['users'] }
export interface Snapshot extends Meta {
  entities: { type: EntityType; id: string; data: Entity }[];
  queue: QueueItem[];
  failed: FailedCommand[];
}
export interface Commit { full: boolean; changes: Changes; meta: Meta; done: string[]; failed: FailedCommand[] }

/** Local persistence of one account. Every method is one transaction. */
export interface Db {
  load(): Promise<Snapshot>;
  token(): Promise<string>;
  queue(): Promise<QueueItem[]>;
  enqueue(commands: Command[]): Promise<number[]>;
  commit(c: Commit): Promise<void>;
  setToken(token: string): Promise<void>;
  clearFailed(): Promise<void>;
  destroy(): Promise<void>;
}

const EMPTY: Meta = { token: '*', user: null, users: [] };

const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });

export async function openIdb(name: string): Promise<Db> {
  const req = indexedDB.open(name, 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('entity', { keyPath: ['type', 'id'] });
    req.result.createObjectStore('queue', { keyPath: 'seq', autoIncrement: true });
    req.result.createObjectStore('failed', { keyPath: 'command.uuid' });
    req.result.createObjectStore('meta');
  };
  const db = await done(req);
  db.onversionchange = () => db.close(); // another tab logs out and deletes the database

  async function tx<T>(stores: string[], mode: IDBTransactionMode, body: (t: IDBTransaction) => Promise<T> | T): Promise<T> {
    const t = db.transaction(stores, mode);
    const end = new Promise<void>((ok, fail) => {
      t.oncomplete = () => ok();
      t.onabort = t.onerror = () => fail(t.error ?? new Error('IndexedDB transaction aborted'));
    });
    const [result] = await Promise.all([body(t), end]);
    return result;
  }
  const readMeta = async (t: IDBTransaction) => ((await done(t.objectStore('meta').get('meta'))) as Meta | undefined) ?? EMPTY;

  return {
    load: () => tx(['entity', 'queue', 'failed', 'meta'], 'readonly', async (t) => {
      const [meta, entities, queue, failed] = await Promise.all([
        readMeta(t), done(t.objectStore('entity').getAll()), done(t.objectStore('queue').getAll()), done(t.objectStore('failed').getAll()),
      ]);
      return { ...meta, entities, queue, failed };
    }),
    token: () => tx(['meta'], 'readonly', async (t) => (await readMeta(t)).token),
    queue: () => tx(['queue'], 'readonly', (t) => done(t.objectStore('queue').getAll())),
    enqueue: (commands) => tx(['queue'], 'readwrite', (t) =>
      Promise.all(commands.map((command) => done(t.objectStore('queue').add({ command })) as Promise<number>))),
    commit: (c) => tx(['entity', 'queue', 'failed', 'meta'], 'readwrite', async (t) => {
      const entity = t.objectStore('entity');
      if (c.full) entity.clear();
      for (const { type, id, data } of c.changes) {
        if (data) entity.put({ type, id, data });
        else entity.delete([type, id]);
      }
      for (const f of c.failed) t.objectStore('failed').put(f);
      t.objectStore('meta').put(c.meta, 'meta');
      if (!c.done.length) return;
      const queue = t.objectStore('queue');
      const gone = new Set(c.done);
      for (const item of (await done(queue.getAll())) as Required<QueueItem>[]) if (gone.has(item.command.uuid)) queue.delete(item.seq);
    }),
    setToken: (token) => tx(['meta'], 'readwrite', async (t) => {
      const meta = await readMeta(t);
      t.objectStore('meta').put({ ...meta, token }, 'meta');
    }),
    clearFailed: () => tx(['failed'], 'readwrite', (t) => { t.objectStore('failed').clear(); }),
    destroy: async () => { db.close(); await done(indexedDB.deleteDatabase(name)); },
  };
}

/** Used when IndexedDB is blocked or full, and in tests. */
export function memoryDb(initial: Partial<Snapshot> = {}): Db {
  let meta: Meta = { token: initial.token ?? '*', user: initial.user ?? null, users: initial.users ?? [] };
  let entities = new Map((initial.entities ?? []).map((e) => [`${e.type} ${e.id}`, e]));
  let queue = [...(initial.queue ?? [])];
  let failed = [...(initial.failed ?? [])];
  let seq = Math.max(0, ...queue.map((q) => q.seq ?? 0));
  queue = queue.map((q) => ({ command: q.command, seq: q.seq ?? ++seq }));
  return {
    load: async () => ({ ...meta, entities: [...entities.values()], queue: [...queue], failed: [...failed] }),
    token: async () => meta.token,
    queue: async () => [...queue],
    enqueue: async (commands) => commands.map((command) => { queue.push({ command, seq: ++seq }); return seq; }),
    async commit(c) {
      if (c.full) entities = new Map();
      for (const { type, id, data } of c.changes) {
        if (data) entities.set(`${type} ${id}`, { type, id, data });
        else entities.delete(`${type} ${id}`);
      }
      queue = queue.filter((q) => !c.done.includes(q.command.uuid));
      failed.push(...c.failed);
      meta = c.meta;
    },
    setToken: async (token) => { meta = { ...meta, token }; },
    clearFailed: async () => { failed = []; },
    destroy: async () => { entities.clear(); queue = []; failed = []; meta = EMPTY; },
  };
}
