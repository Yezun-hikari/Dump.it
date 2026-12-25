import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { call, Client, PASSWORD, share, startServer } from './helpers.ts';

let app: FastifyInstance;
let stop: () => Promise<void>;
let ann: Client;
let bob: Client;
beforeAll(async () => {
  ({ app, stop } = await startServer());
  ann = await Client.register(app, 'Ann');
  bob = await Client.register(app, 'Bob');
});
afterAll(() => stop());

/** An incrementally synced client must hold the same as a fresh one. */
async function expectConsistent(client: Client) {
  await client.sync();
  const fresh = client.device();
  await fresh.sync();
  const active = [...client.data].filter(([key, e]) => !key.startsWith('completion ') && !('checked' in e && e.checked)).sort(([a], [b]) => (a < b ? -1 : 1));
  expect(active).toEqual([...fresh.data].sort(([a], [b]) => (a < b ? -1 : 1)));
}

describe('commands', () => {
  it('runs a repeated uuid once and returns the earlier result, also for failures', async () => {
    const add = { uuid: randomUUID(), type: 'task_add', args: { id: randomUUID(), content: 'Once' } };
    const bad = { uuid: randomUUID(), type: 'task_update', args: { id: randomUUID(), content: 'x' } };
    const first = await ann.sync(add, bad);
    expect(first.results[add.uuid]).toEqual({ ok: true });
    expect(first.results[bad.uuid]).toMatchObject({ ok: false, code: 'not_found' });
    const again = await ann.sync(add, bad);
    expect(again.results).toEqual(first.results);
    expect(again.changes).toEqual([]);
    expect(ann.all('task').filter((t) => t.content === 'Once')).toHaveLength(1);
  });
  it('continues after a failing command', async () => {
    const { results } = await ann.sync({ type: 'nonsense', args: {} }, { type: 'task_add', args: { id: randomUUID(), content: 'After' } });
    expect(Object.values(results).map((r) => r.ok)).toEqual([false, true]);
  });
  it('rejects malformed and oversized requests as a whole', async () => {
    const command = () => ({ uuid: randomUUID(), type: 'task_add', args: { id: randomUUID(), content: 'x' } });
    for (const body of [{}, { sync_token: 1 }, { sync_token: '*', commands: {} }, { sync_token: '*', commands: [null] }, { sync_token: '*', commands: [{ ...command(), uuid: undefined }] },
      { sync_token: '*', commands: [{ ...command(), at: 'yesterday' }] }, { sync_token: '*', commands: Array.from({ length: 101 }, command) }]) {
      expect((await ann.api('POST', '/sync', body)).status).toBe(400);
    }
  });
  it('keeps the time of offline work but never a future one', async () => {
    const [past, future] = [randomUUID(), randomUUID()];
    await ann.sync({ type: 'task_add', at: '2026-01-02T03:04:05.000Z', args: { id: past, content: 'a' } }, { type: 'task_add', at: '2999-01-01T00:00:00.000Z', args: { id: future, content: 'b' } });
    expect(ann.get('task', past).created_at).toBe('2026-01-02T03:04:05.000Z');
    expect(ann.get('task', future).created_at < '2999').toBe(true);
  });
  it('answers an unknown or future token with a full sync', async () => {
    for (const sync_token of ['garbage', '999999999', '-1']) expect((await ann.api('POST', '/sync', { sync_token })).body.full_sync).toBe(true);
  });
});

it('two devices converge', async () => {
  const [a, b] = [ann.device(), ann.device()];
  await a.sync(); await b.sync();
  const project = await a.project('Both');
  const task = await a.task('From A', { project_id: project });
  await b.sync();
  await b.do('task_update', { id: task, content: 'From B' });
  await a.do('task_update', { id: task, priority: 1 });
  await b.do('task_add', { id: randomUUID(), content: 'Child', parent_id: task });
  await a.do('task_complete', { id: task });
  await b.sync();
  expect(a.get('task', task)).toMatchObject({ content: 'From B', priority: 1, checked: true });
  await a.sync(); await b.sync();
  expect(new Map([...a.data].sort())).toEqual(new Map([...b.data].sort()));
  await expectConsistent(a);
});

it('leaves completed tasks out of a full sync', async () => {
  const task = await ann.task('Done');
  await ann.do('task_complete', { id: task });
  expect(ann.all('completion').some((c) => c.task_id === task)).toBe(true);
  const fresh = ann.device();
  await fresh.sync();
  expect(fresh.get('task', task)).toBeUndefined();
  expect(fresh.all('completion')).toEqual([]);
});

describe('scopes', () => {
  it('sends a whole project when it is shared and takes it away afterwards', async () => {
    const project = await ann.project('Shared');
    const task = await ann.task('Old task', { project_id: project });
    await bob.sync();
    expect(bob.last.users.map((u) => u.id)).toEqual([bob.id]);
    await share(ann, project, bob);
    await bob.sync();
    expect(bob.last.full_sync).toBe(false);
    expect(bob.get('project', project).name).toBe('Shared');
    expect(bob.get('task', task).content).toBe('Old task');
    expect(bob.last.users.map((u) => u.id).sort()).toEqual([ann.id, bob.id].sort());
    await expectConsistent(bob);

    await ann.sync();
    await ann.do('project_member_remove', { id: project, user_id: bob.id });
    await bob.sync();
    expect(bob.get('project', project)).toBeUndefined();
    expect(bob.get('task', task)).toBeUndefined();
    expect(bob.last.users.map((u) => u.id)).toEqual([bob.id]);
    await expectConsistent(bob);

    // Added again without a sync in between, and with changes meanwhile.
    await ann.do('task_delete', { id: task });
    await share(ann, project, bob);
    await expectConsistent(bob);
    expect(bob.get('project', project)).toBeDefined();
    await ann.do('project_delete', { id: project });
    await expectConsistent(bob);
    expect(bob.get('project', project)).toBeUndefined();
  });
  it('removes a task that moved to a project the other person cannot see', async () => {
    const [shared, secret] = [await ann.project('S'), await ann.project('Secret')];
    const task = await ann.task('Moves', { project_id: shared });
    await share(ann, shared, bob);
    await bob.sync();
    expect(bob.get('task', task)).toBeDefined();
    await ann.do('task_move', { id: task, project_id: secret });
    await bob.sync();
    expect(bob.get('task', task)).toBeUndefined();
    await ann.do('task_move', { id: task, project_id: shared });
    await expectConsistent(bob);
    expect(bob.get('task', task)).toBeDefined();
  });
  it('shows guests of a team only workspace, the shared project and its folder', async () => {
    const [team, project, hidden] = [randomUUID(), randomUUID(), randomUUID()];
    await ann.do('workspace_add', { id: team, name: 'Team' });
    await ann.do('workspace_update', { id: team, invite_token: 'x'.repeat(40) });
    const [folder, other] = [randomUUID(), randomUUID()];
    await ann.do('folder_add', { id: folder, workspace_id: team, name: 'Folder' });
    await ann.do('folder_add', { id: other, workspace_id: team, name: 'Other' });
    await ann.do('filter_add', { id: randomUUID(), workspace_id: team, name: 'Team filter', query: 'p1' });
    await ann.do('project_add', { id: project, name: 'With guest', workspace_id: team, folder_id: folder });
    await ann.do('project_add', { id: hidden, name: 'Without guest', workspace_id: team, folder_id: other });
    const guest = await Client.register(app, 'Guest');
    await share(ann, project, guest);
    await guest.sync();
    expect(guest.get('workspace', team)).toMatchObject({ name: 'Team', invite_token: null });
    expect(guest.all('workspace_member')).toMatchObject([{ user_id: guest.id, role: 'guest' }]);
    expect(guest.all('filter')).toEqual([]);
    const folders = async () => { await expectConsistent(guest); return guest.all('folder').map((f) => f.name).sort(); };
    expect(await folders()).toEqual(['Folder']);
    await ann.do('folder_update', { id: other, name: 'Renamed' });
    expect(await folders()).toEqual(['Folder']);
    await ann.do('project_update', { id: project, folder_id: other });
    expect(await folders()).toEqual(['Renamed']);
    await ann.do('folder_delete', { id: other });
    expect(await folders()).toEqual([]);
    // A second project appears with its folder and goes with it.
    const second = randomUUID();
    await ann.do('project_add', { id: second, name: 'Second', workspace_id: team, folder_id: folder });
    await share(ann, second, guest);
    expect(await folders()).toEqual(['Folder']);
    await ann.do('project_member_remove', { id: second, user_id: guest.id });
    expect(await folders()).toEqual([]);
    expect(guest.get('project', hidden)).toBeUndefined();
    for (const path of ['projects', 'people', 'insights', 'invitations']) expect((await guest.api('GET', `/workspaces/${team}/${path}`)).status).toBe(404);
    expect((await guest.api('GET', `/projects/${hidden}/preview`)).status).toBe(404);
    // The invite link turns the guest into a member.
    expect((await guest.api('POST', '/workspaces/join', { token: 'x'.repeat(40) })).status).toBe(200);
    await expectConsistent(guest);
    expect(guest.all('filter')).toHaveLength(1);
  });
});

describe('offline fallback', () => {
  it('puts tasks of a lost project into the inbox, keeps their hierarchy and tells the user', async () => {
    const project = await ann.project('Temporary');
    await share(ann, project, bob);
    await bob.sync();
    await ann.sync();
    await ann.do('project_delete', { id: project });
    const [parent, child] = [randomUUID(), randomUUID()];
    const { results } = await bob.sync(
      { type: 'task_add', args: { id: parent, content: 'Parent', project_id: project, assignee_id: ann.id } },
      { type: 'task_add', args: { id: child, content: 'Child', project_id: project, parent_id: parent } },
    );
    expect(Object.values(results)).toEqual([{ ok: true }, { ok: true }]);
    expect(bob.get('task', parent)).toMatchObject({ project_id: bob.inbox, assignee_id: null });
    expect(bob.get('task', child)).toMatchObject({ project_id: bob.inbox, parent_id: parent });
    expect(bob.all('notification').filter((n) => n.type === 'sync_notice').map((n) => n.text)).toEqual(['Parent', 'Child']);
  });
  it('keeps the project when only the section is gone', async () => {
    const project = await ann.project('Stays');
    const task = await ann.task('No section', { project_id: project, section_id: randomUUID() });
    expect(ann.get('task', task)).toMatchObject({ project_id: project, section_id: null });
  });

  it('keeps tasks whose place was completed, moved, archived or closed, or whose assignee has left', async () => {
    const [project, other] = [await ann.project('Here'), await ann.project('There')];
    await share(ann, project, bob, 'read_write');
    await share(ann, other, bob, 'read_write');
    const section = randomUUID();
    await ann.do('section_add', { id: section, project_id: project, name: 'Section' });
    const [done, moved, archived] = [await ann.task('Done', { project_id: project }), await ann.task('Moved', { project_id: project }), await ann.project('Archived')];
    await ann.do('task_complete', { id: done });
    await ann.do('task_move', { id: moved, project_id: other });
    await ann.do('section_archive', { id: section });
    await ann.do('project_archive', { id: archived });
    const add = async (client: Client, args: object) => {
      const id = randomUUID();
      expect(Object.values((await client.sync({ type: 'task_add', args: { id, content: 'Offline', ...args } })).results)).toEqual([{ ok: true }]);
      const { project_id, section_id, parent_id, assignee_id } = client.get('task', id);
      return { project_id, section_id, parent_id, assignee_id };
    };
    const at = (project_id: string, parent_id: string | null = null) => ({ project_id, section_id: null, parent_id, assignee_id: null });
    expect(await add(bob, { project_id: project, parent_id: done })).toEqual(at(project));
    expect(await add(bob, { project_id: project, parent_id: moved })).toEqual(at(other, moved));
    expect(await add(bob, { project_id: project, section_id: section })).toEqual(at(project));
    expect(await add(ann, { project_id: archived })).toEqual(at(ann.inbox));
    expect(await add(ann, { project_id: project, assignee_id: 'gone' })).toEqual(at(project));
    await ann.do('project_member_update', { id: project, user_id: bob.id, role: 'complete_only' });
    expect(await add(bob, { project_id: project })).toEqual(at(bob.inbox));
    expect(bob.all('notification').filter((n) => n.type === 'sync_notice' && n.text === 'Offline')).toHaveLength(4);
    const wrong = await bob.sync({ type: 'task_add', args: { id: randomUUID(), content: '', project_id: project } });
    expect(Object.values(wrong.results)).toMatchObject([{ ok: false, code: 'invalid' }]);
  });
});

describe('websocket', () => {
  const connect = async (token: unknown) => {
    const messages: string[] = [];
    let closed: number | undefined;
    const ws = await app.injectWS('/api/v1/ws', {}, {
      onInit: (socket) => {
        socket.on('message', (data: unknown) => messages.push(JSON.parse(String(data)).type));
        socket.on('close', (code: number) => { closed = code; });
      },
    });
    ws.send(JSON.stringify({ type: 'auth', token }));
    return { ws, messages, closed: () => closed };
  };
  const until = async (test: () => boolean) => { for (let i = 0; i < 100 && !test(); i++) await new Promise((r) => setTimeout(r, 10)); expect(test()).toBe(true); };

  it('tells everybody with access, nobody else, and drops revoked sessions', async () => {
    const eve = await Client.register(app, 'Eve');
    const project = await ann.project('Live');
    await share(ann, project, bob);
    const [b, e] = [await connect(bob.token), await connect(eve.token)];
    await until(() => b.messages.includes('ready') && e.messages.includes('ready'));
    await ann.task('Live task', { project_id: project });
    await until(() => b.messages.includes('changed'));
    b.messages.length = 0;
    await ann.do('project_member_remove', { id: project, user_id: bob.id });
    await until(() => b.messages.includes('changed'));
    expect(e.messages).toEqual(['ready']);
    await eve.api('POST', '/auth/logout');
    await until(() => e.closed() === 4401);
    b.ws.terminate();
  });
  it('closes the sockets of ended sessions at once and keeps the others', async () => {
    const kim = await Client.register(app, 'Kim');
    const login = async () => (await call(app, null, 'POST', '/auth/login', { email: kim.email, password: PASSWORD })).body.token as string;
    const tokens = [kim.token, await login(), await login()];
    const [own, phone, laptop] = [await connect(tokens[0]!), await connect(tokens[1]!), await connect(tokens[2]!)];
    await until(() => [own, phone, laptop].every((s) => s.messages.includes('ready')));
    const id = (await call(app, tokens[1]!, 'GET', '/auth/sessions')).body.results.find((s: { current: boolean }) => s.current).id;
    expect((await kim.api('DELETE', `/auth/sessions/${id}`)).status).toBe(204);
    await until(() => phone.closed() === 4401);
    expect([own.closed(), laptop.closed()]).toEqual([undefined, undefined]);
    expect((await kim.api('POST', '/auth/password', { password: PASSWORD, new_password: `${PASSWORD} 2` })).status).toBeLessThan(300);
    await until(() => laptop.closed() === 4401);
    expect(own.closed()).toBeUndefined();
    own.ws.terminate();
  });
  it('refuses a wrong token', async () => {
    const socket = await connect('wrong');
    await until(() => socket.closed() === 4401);
    expect(socket.messages).toEqual([]);
  });
});

it('finds rows through an index, however many there are', () => {
  const { store } = app.ctx;
  const { raw } = store.db;
  const prepare = raw.prepare.bind(raw);
  const plans: string[] = [];
  raw.prepare = (sql) => {
    if (sql.startsWith('SELECT data, rev')) plans.push((prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((x) => x.detail).join());
    return prepare(sql);
  };
  try {
    // The order of the fields makes the statements new, prepared ones are kept.
    store.list('task', { checked: false, priority: 4, project_id: 'x' });
    store.list('task', { checked: false, priority: 4, parent_id: 'x' });
    store.list('reminder', { is_urgent: true, user_id: 'x', task_id: 'x' });
  } finally { raw.prepare = prepare; }
  expect(plans).toEqual([expect.stringContaining('entity_project'), expect.stringContaining('entity_parent'), expect.stringContaining('entity_task')]);
});
