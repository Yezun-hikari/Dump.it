import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CommandError, defaultSettings, execute, keyBetween, MemoryStore,
  type Command, type Entity, type EntityType, type ID, type Project, type SyncRequest, type SyncResponse, type Task,
} from '@dumpit/shared';
import { ApiError } from './api.ts';
import { memoryDb, type Db } from './db.ts';
import { SyncClient, watchServer, type SyncOptions } from './sync.ts';

const ME = 'user-1';
const NOW = '2026-12-25T09:00:00.000Z';
const base = { created_at: NOW, updated_at: NOW };
const INBOX = 'inbox-1';

/** The real engine behind the protocol of apps/server/src/sync.ts, for one user. */
class FakeServer {
  rev = 0;
  rows = new Map<string, { type: EntityType; id: ID; rev: number; data: Entity | null }>();
  store = new MemoryStore((type, id) => {
    const data = this.store.get(type, id) ?? null;
    this.rows.set(`${type} ${id}`, { type, id, rev: ++this.rev, data: data && { ...data, rev: this.rev } });
  });
  log = new Map<string, SyncResponse['results'][string]>();
  requests: SyncRequest[] = [];
  fail: ((r: SyncRequest) => Error | undefined) | null = null;
  loseAnswer = false;

  constructor() {
    this.store.put('user_settings', defaultSettings(ME, 'en', 'UTC'));
    this.store.put('project', {
      ...base, id: INBOX, name: 'Inbox', color: 'charcoal', icon: null, description: '', owner_id: ME, is_inbox: true, workspace_id: null, folder_id: null,
      order_key: keyBetween(null, null), is_archived: false, access: 'restricted', public_token: null, hide_collaborator_details: false,
      disable_duplication: false, status: null, collaborator_role_default: 'read_write',
    } satisfies Project);
    this.store.put('project_member', { ...base, id: `${INBOX}:${ME}`, project_id: INBOX, user_id: ME, role: 'creator' });
    this.store.put('project_pref', { ...base, id: `${INBOX}:${ME}`, project_id: INBOX, user_id: ME, parent_id: null, order_key: 'a1', is_favorite: false, is_collapsed: false, is_archived: false });
  }
  run(type: string, args: Record<string, unknown>) {
    execute(this.store, { uuid: crypto.randomUUID(), type, args }, { user_id: ME, now: NOW, client: 'web' });
  }
  send = async (body: SyncRequest): Promise<SyncResponse> => {
    await Promise.resolve();
    this.requests.push(structuredClone(body));
    const error = this.fail?.(body);
    if (error) throw error;
    const results: SyncResponse['results'] = {};
    for (const c of body.commands ?? []) results[c.uuid] = this.execute(c);
    if (this.loseAnswer) { this.loseAnswer = false; throw new ApiError(0, 'network', 'lost'); }
    const since = body.sync_token === '*' ? null : Number(body.sync_token);
    return structuredClone({
      sync_token: String(this.rev), full_sync: since === null, results, users: [],
      user: { id: ME, email: 'a@example.org', name: 'A', avatar_file_id: null, status: null, is_server_admin: true },
      changes: [...this.rows.values()].filter((r) => (since === null ? r.data : r.rev > since)).map(({ type, id, data }) => ({ type, id, data })),
    });
  };
  private execute(c: Command): SyncResponse['results'][string] {
    const known = this.log.get(c.uuid);
    if (known) return known;
    let result: SyncResponse['results'][string] = { ok: true };
    try { execute(this.store, c, { user_id: ME, now: c.at!, client: 'web' }); } catch (e) {
      if (!(e instanceof CommandError)) throw e;
      result = { ok: false, code: e.code, message: e.message };
    }
    this.log.set(c.uuid, result);
    return result;
  }
}

const open: SyncClient[] = [];
async function client(server: FakeServer, options: Partial<SyncOptions> = {}, db: Db = memoryDb()): Promise<SyncClient> {
  const c = new SyncClient({ user_id: ME, db, client: 'web', send: server.send, ...options });
  open.push(c);
  await c.load();
  return c;
}
const add = (id: ID, content = id) => ({ type: 'task_add', args: { id, content, project_id: INBOX } });
const names = (c: SyncClient | FakeServer) => (c.store.list('task', {}) as Task[]).map((t) => t.content).sort();

beforeEach(() => { vi.useFakeTimers({ now: new Date(NOW) }); vi.spyOn(Math, 'random').mockReturnValue(0.5); });
afterEach(async () => {
  for (const c of open.splice(0)) await c.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('SyncClient', () => {
  it('loads everything, then only changes', async () => {
    const server = new FakeServer();
    const c = await client(server);
    expect(c.status.ready).toBe(false);
    await c.sync();
    expect(c.status).toMatchObject({ ready: true, online: true, pending: 0, error: null });
    expect(c.meta.user?.name).toBe('A');
    server.run('task_add', { id: 't1', content: 'from outside', project_id: INBOX });
    await c.sync();
    expect(names(c)).toEqual(['from outside']);
    expect(server.requests.map((r) => r.sync_token)).toEqual(['*', expect.stringMatching(/^\d+$/)]);
  });

  it('shows a change at once and sends it', async () => {
    const server = new FakeServer();
    const c = await client(server);
    await c.sync();
    c.dispatch([add('t1')]);
    expect(names(c)).toEqual(['t1']);
    expect(c.status.pending).toBe(1);
    await c.sync();
    expect(names(server)).toEqual(['t1']);
    expect(c.status.pending).toBe(0);
    expect(c.store.get('task', 't1')?.rev).toBeGreaterThan(0);
  });

  it('is all or nothing and queues no invalid command', async () => {
    const c = await client(new FakeServer());
    await c.sync();
    expect(() => c.dispatch([add('t1'), { type: 'task_update', args: { id: 'missing', content: 'x' } }])).toThrow(CommandError);
    expect(names(c)).toEqual([]);
    expect(c.status.pending).toBe(0);
  });

  it('sends project_join although the project is unknown here', async () => {
    const server = new FakeServer();
    const c = await client(server);
    await c.sync();
    c.dispatch([{ type: 'project_join', args: { id: 'elsewhere' } }]);
    await c.sync();
    expect([...server.log.values()]).toMatchObject([{ ok: false, code: 'not_found' }]);
  });

  it('completes an occurrence only once when two devices tick it', async () => {
    const server = new FakeServer();
    const due = { date: '2026-12-25', timezone: null, string: 'every day', lang: 'en', is_recurring: true };
    server.run('task_add', { id: 't1', content: 'a', project_id: INBOX, due });
    const [a, b] = [await client(server), await client(server)];
    await a.sync();
    await b.sync();
    a.dispatch([{ type: 'task_complete', args: { id: 't1' } }]);
    const undo = b.dispatch([{ type: 'task_complete', args: { id: 't1' } }]);
    await a.sync();
    await b.sync();
    expect(b.store.get('task', 't1')).toMatchObject({ completed_count: 1, due: { date: '2026-12-26' } });
    b.dispatch(undo); // the completion of this device never happened
    await b.sync();
    expect(b.status).toMatchObject({ pending: 0, failed: [] });
    expect(b.store.get('task', 't1')?.due?.date).toBe('2026-12-26');
  });

  it('returns commands that undo the change', async () => {
    const server = new FakeServer();
    const c = await client(server);
    await c.sync();
    c.dispatch([add('t1', 'old')]);
    const undo = c.dispatch([{ type: 'task_update', args: { id: 't1', content: 'new' } }, { type: 'task_update', args: { id: 't1', priority: 1 } }]);
    expect(c.store.get('task', 't1')).toMatchObject({ content: 'new', priority: 1 });
    c.dispatch(undo);
    await c.sync();
    expect(server.store.get('task', 't1')).toMatchObject({ content: 'old', priority: 4 });
  });

  it('keeps changes offline over a restart and applies them on top of newer server data', async () => {
    const server = new FakeServer();
    const db = memoryDb();
    const first = await client(server, {}, db);
    first.dispatch([]);
    await first.sync();
    server.run('task_add', { id: 't1', content: 'a', project_id: INBOX });
    await first.sync();

    server.fail = () => new ApiError(0, 'network', 'offline');
    first.dispatch([{ type: 'task_update', args: { id: 't1', priority: 2 } }]);
    await first.sync();
    expect(first.status).toMatchObject({ online: false, pending: 1, error: 'network' });
    await first.close();

    const second = await client(server, {}, db);
    expect(second.status).toMatchObject({ ready: true, pending: 1 });
    expect(second.store.get('task', 't1')?.priority).toBe(2);
    server.fail = null;
    server.run('task_update', { id: 't1', content: 'b' });
    await second.sync();
    expect(second.store.get('task', 't1')).toMatchObject({ content: 'b', priority: 2 });
    expect(server.store.get('task', 't1')).toMatchObject({ content: 'b', priority: 2 });
  });

  it('tries again by itself, with growing pauses', async () => {
    const server = new FakeServer();
    const c = await client(server);
    server.fail = () => new ApiError(503, 'http_503', 'down');
    await c.sync();
    expect(c.status).toMatchObject({ online: true, error: 'http_503' });
    await vi.advanceTimersByTimeAsync(1300);
    expect(server.requests.length).toBe(2);
    await vi.advanceTimersByTimeAsync(1300);
    expect(server.requests.length).toBe(2);
    server.fail = null;
    await vi.advanceTimersByTimeAsync(2000);
    expect(c.status).toMatchObject({ ready: true, error: null });
  });

  it('does not run a command twice when the answer got lost', async () => {
    const server = new FakeServer();
    const c = await client(server);
    await c.sync();
    server.loseAnswer = true;
    c.dispatch([add('t1')]);
    await c.sync();
    expect(c.status.pending).toBe(1);
    await c.sync();
    expect(c.status).toMatchObject({ pending: 0, failed: [] });
    expect(names(server)).toEqual(['t1']);
  });

  it('takes a refused command out of the queue, reverts it and goes on', async () => {
    const server = new FakeServer();
    const c = await client(server);
    server.run('task_add', { id: 't1', content: 'a', project_id: INBOX });
    await c.sync();
    server.run('task_delete', { id: 't1' });
    c.dispatch([{ type: 'task_update', args: { id: 't1', content: 'late' } }]);
    c.dispatch([add('t2')]);
    await c.sync();
    expect(c.status.failed).toMatchObject([{ code: 'not_found', command: { type: 'task_update' } }]);
    expect(names(c)).toEqual(['t2']);
    expect(c.status.pending).toBe(0);
    await c.dismissFailed();
    expect(c.status.failed).toEqual([]);
  });

  it('finds the command that makes the server refuse the whole request', async () => {
    const server = new FakeServer();
    const c = await client(server);
    await c.sync();
    server.fail = (r) => (r.commands?.some((x) => x.args.content === 'poison') ? new ApiError(400, 'invalid', 'bad') : undefined);
    c.dispatch([add('t1'), add('t2'), add('t3', 'poison'), add('t4')]);
    await c.sync();
    expect(names(server)).toEqual(['t1', 't2', 't4']);
    expect(names(c)).toEqual(['t1', 't2', 't4']);
    expect(c.status.failed).toMatchObject([{ code: 'rejected' }]);
  });

  it('sends long queues in parts and in order', async () => {
    const server = new FakeServer();
    const c = await client(server);
    await c.sync();
    c.dispatch(Array.from({ length: 230 }, (_, i) => add(`t${i}`)));
    await c.sync();
    expect(server.requests.slice(1).map((r) => r.commands!.length)).toEqual([100, 100, 30]);
    expect(names(server).length).toBe(230);
  });

  it('keeps unsent changes on a reset', async () => {
    const server = new FakeServer();
    const c = await client(server);
    await c.sync();
    server.fail = () => new ApiError(0, 'network', 'offline');
    c.dispatch([add('t1')]);
    await c.reset();
    expect(names(c)).toEqual(['t1']);
    server.fail = null;
    await c.sync();
    expect(server.requests.at(-1)?.sync_token).toBe('*');
    expect(names(server)).toEqual(['t1']);
  });

  it('stops and keeps the queue when the session has ended', async () => {
    const server = new FakeServer();
    const c = await client(server);
    await c.sync();
    server.fail = () => new ApiError(401, 'unauthorized', 'no');
    c.dispatch([add('t1')]);
    await c.sync();
    const n = server.requests.length;
    await vi.advanceTimersByTimeAsync(600_000);
    expect(server.requests.length).toBe(n);
    expect(c.status.pending).toBe(1);
  });

  it('goes on in memory when the storage fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const server = new FakeServer();
    const broken = memoryDb();
    const c = await client(server, {}, broken);
    await c.sync();
    const fail = async () => { throw new Error('QuotaExceededError'); };
    Object.assign(broken, { enqueue: fail, commit: fail, load: fail, token: fail, queue: fail });
    c.dispatch([add('t1')]);
    c.dispatch([add('t2')]);
    expect(names(c)).toEqual(['t1', 't2']);
    await c.sync();
    expect(names(server)).toEqual(['t1', 't2']);
    expect(names(c)).toEqual(['t1', 't2']);
    expect(c.status.pending).toBe(0);
  });

  it('keeps references of unchanged entities', async () => {
    const server = new FakeServer();
    const c = await client(server);
    c.dispatch([]);
    server.run('task_add', { id: 't1', content: 'a', project_id: INBOX });
    await c.sync();
    const before = c.store.get('task', 't1');
    const version = c.version('label');
    c.dispatch([add('t2')]);
    await c.sync();
    expect(c.store.get('task', 't1')).toBe(before);
    expect(c.version('label')).toBe(version);
  });

  describe('several tabs', () => {
    function tabs() {
      const channels = new Set<NonNullable<SyncOptions['channel']>>();
      const channel = () => {
        const own: NonNullable<SyncOptions['channel']> = {
          onmessage: null,
          postMessage(data) { for (const c of channels) if (c !== own) queueMicrotask(() => c.onmessage?.({ data: structuredClone(data) } as MessageEvent)); },
          close: () => { channels.delete(own); },
        };
        channels.add(own);
        return own;
      };
      let tail: Promise<unknown> = Promise.resolve();
      const lock = <T>(body: () => Promise<T>): Promise<T> => { const run = tail.then(body); tail = run.catch(() => {}); return run; };
      return () => ({ channel: channel(), lock });
    }
    const settle = () => vi.advanceTimersByTimeAsync(0);

    it('share changes, queue and results without own requests', async () => {
      const server = new FakeServer();
      const db = memoryDb();
      const tab = tabs();
      const a = await client(server, tab(), db);
      await a.sync();
      const b = await client(server, tab(), db);
      server.fail = () => new ApiError(0, 'network', 'offline');
      a.dispatch([add('t1')]);
      await a.sync();
      await settle();
      expect(names(b)).toEqual(['t1']);
      expect(b.status.pending).toBe(1);

      server.fail = null;
      await b.sync(); // sends the command of the other tab
      await settle();
      expect(a.status.pending).toBe(0);
      expect(a.store.get('task', 't1')?.rev).toBeGreaterThan(0);
      expect(server.log.size).toBe(1);
    });

    it('both write at the same time', async () => {
      const server = new FakeServer();
      const db = memoryDb();
      const tab = tabs();
      const a = await client(server, tab(), db);
      await a.sync();
      const b = await client(server, tab(), db);
      a.dispatch([add('t1')]);
      b.dispatch([add('t2')]);
      await Promise.all([a.sync(), b.sync()]);
      await settle();
      for (const x of [a, b, server]) expect(names(x)).toEqual(['t1', 't2']);
      expect(a.status.pending + b.status.pending).toBe(0);
      expect(server.log.size).toBe(2);
    });
  });
});

it('checks the session at once when the server ends it, not after an ordinary interruption', () => {
  vi.useFakeTimers();
  const sockets: { onclose(e: { code: number }): void; close(): void }[] = [];
  vi.stubGlobal('WebSocket', class { constructor() { sockets.push(this as never); } close() {} });
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('navigator', {});
  const onChanged = vi.fn();
  const watcher = watchServer({ url: 'ws://localhost/ws', token: 'x', name: 'x', onChanged });
  try {
    sockets[0]!.onclose({ code: 1006 });
    expect(onChanged).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    sockets[1]!.onclose({ code: 4401 });
    expect(onChanged).toHaveBeenCalledTimes(1);
  } finally {
    watcher.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
