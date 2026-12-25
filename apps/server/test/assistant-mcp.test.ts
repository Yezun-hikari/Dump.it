import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { call, Client, share, startServer } from './helpers.ts';

const V = '2026-07-28';
let app: FastifyInstance;
let stop: () => Promise<void>;
let ann: Client;
let eve: Client;
let write: string;
let read: string;
let eveToken: string;
let project: string;
let secretTask: string;

const apiToken = async (user: Client, scope: string) => (await user.api('POST', '/auth/tokens', { name: scope, scope })).body.token as string;
beforeAll(async () => {
  ({ app, stop } = await startServer({ publicUrl: 'https://todo.example.org' }));
  ann = await Client.register(app, 'Ann');
  eve = await Client.register(app, 'Eve');
  [write, read, eveToken] = [await apiToken(ann, 'write'), await apiToken(ann, 'read'), await apiToken(eve, 'write')];
  project = await ann.project('Work');
  secretTask = await ann.task('TOPSECRET', { project_id: project });
});
afterAll(() => stop());

const meta = { 'io.modelcontextprotocol/protocolVersion': V, 'io.modelcontextprotocol/clientCapabilities': {} };
const rpc = (token: string | null, method: string, params: object = {}, headers: Record<string, string> = {}) =>
  call(app, token, 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method, params: { _meta: meta, ...params } },
    { 'mcp-protocol-version': V, 'mcp-method': method, ...('name' in params && { 'mcp-name': String(params.name) }), ...headers });
async function tool(token: string, name: string, args: object = {}) {
  const { status, body } = await rpc(token, 'tools/call', { name, arguments: args });
  expect(status, JSON.stringify(body)).toBe(200);
  const { content, isError } = body.result;
  return isError ? { error: content[0].text as string } : JSON.parse(content[0].text);
}

describe('protocol', () => {
  it('speaks the current version', async () => {
    expect((await rpc(write, 'server/discover')).body).toMatchObject({ jsonrpc: '2.0', id: 1, result: { resultType: 'complete', supportedVersions: expect.arrayContaining([V]), capabilities: { tools: {} }, cacheScope: 'private', _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'dumpit' } } } });
    expect(await rpc(write, 'nope')).toMatchObject({ status: 404, body: { id: 1, error: { code: -32601 } } });
    expect(await rpc(write, 'initialize')).toMatchObject({ status: 404 });
    expect((await rpc(write, 'tools/call', { name: 'nope' })).body.error.code).toBe(-32602);
    expect((await rpc(write, 'tools/call', { name: 'constructor' })).body.error.code).toBe(-32602);
    expect((await rpc(write, 'tools/call', { name: 'get_overview' }, { 'mcp-name': '=?base64?Z2V0X292ZXJ2aWV3?=' })).status).toBe(200);
  });
  it('checks metadata and headers', async () => {
    for (const [headers, params, code] of [
      [{ 'mcp-method': 'x' }, {}, -32020], [{ 'mcp-protocol-version': '2025-11-25' }, {}, -32020], [{ 'mcp-name': 'x' }, { name: 'get_overview' }, -32020],
      [{}, { _meta: {} }, -32602], [{ 'mcp-protocol-version': '1900-01-01' }, { _meta: {} }, -32022],
      [{}, { _meta: { ...meta, 'io.modelcontextprotocol/protocolVersion': '1900-01-01' } }, -32022],
    ] as const) expect(await rpc(write, 'tools/call', params, headers as Record<string, string>)).toMatchObject({ status: 400, body: { error: { code } } });
  });
  it('serves older clients', async () => {
    const old = (method: string, params?: object, id: unknown = 1) => call(app, write, 'POST', '/mcp', { jsonrpc: '2.0', ...(id !== undefined && { id }), method, ...(params && { params }) }, method === 'initialize' ? {} : { 'mcp-protocol-version': '2025-06-18' });
    expect((await old('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {} })).body.result).toMatchObject({ protocolVersion: '2025-06-18', serverInfo: { name: 'dumpit' } });
    expect((await old('initialize', { protocolVersion: '1999-01-01' })).body.result.protocolVersion).toBe('2025-11-25');
    expect(await call(app, write, 'POST', '/mcp', { jsonrpc: '2.0', method: 'notifications/initialized' })).toEqual({ status: 202, body: '' });
    expect((await old('ping')).body.result).toEqual({});
    expect((await old('tools/list')).body.result.tools.length).toBeGreaterThan(10);
    expect(await old('nope')).toMatchObject({ status: 200, body: { error: { code: -32601 } } });
    for (const method of ['GET', 'DELETE']) expect((await call(app, write, method, '/mcp')).status).toBe(405);
  });
  it('refuses malformed messages, foreign origins and missing tokens', async () => {
    expect(await call(app, write, 'POST', '/mcp', '{', { 'content-type': 'application/json' })).toMatchObject({ status: 400, body: { error: { code: -32700 } } });
    for (const bad of [[], {}, { jsonrpc: '2.0', id: null, method: 'ping' }, { jsonrpc: '2.0', id: 1, method: 5 }, { jsonrpc: '2.0', id: 1, method: 'ping', params: [] }])
      expect((await call(app, write, 'POST', '/mcp', bad)).body.error.code, JSON.stringify(bad)).toBe(-32600);
    for (const origin of ['https://evil.example', 'null', 'http://todo.example.org']) expect((await rpc(write, 'tools/list', {}, { origin })).status).toBe(403);
    expect((await rpc(write, 'tools/list', {}, { origin: 'https://todo.example.org' })).status).toBe(200);
    expect((await rpc(null, 'tools/list')).status).toBe(401);
    expect((await rpc('da_wrong', 'tools/list')).status).toBe(401);
  });
});

describe('tools', () => {
  it('adds, finds, changes, completes and deletes', async () => {
    const section = (await tool(write, 'add_section', { project_id: project, name: 'Bills' })).section.id;
    const { added, failed } = await tool(write, 'add_tasks', { tasks: [
      { text: 'Pay rent tomorrow 9:00 #Work /Bills @money p1', lang: 'en' },
      { content: 'Call #Work today', due_string: 'every monday 9:00', lang: 'en', deadline: '2099-01-01', duration_minutes: 15, labels: ['a'], project_id: project },
      { text: 'x', content: 'y' }, { content: 'z', project_id: randomUUID() }, { content: 'z', color: 'red' },
    ] });
    expect(added).toMatchObject([{ content: 'Pay rent', section_id: section, labels: ['money'], priority: 1 }, { content: 'Call #Work today', due: { is_recurring: true }, deadline: '2099-01-01', duration: { amount: 15 } }]);
    expect(failed.map((f: { index: number }) => f.index)).toEqual([2, 3, 4]);
    const [rent, callTask] = added;
    expect((await tool(write, 'find_tasks', { query: 'p1 & #Work, @money', lang: 'en' }))).toMatchObject({ total: 1, tasks: [{ id: rent.id }] });
    expect(await tool(write, 'find_tasks', { query: 'view all', limit: 1 })).toMatchObject({ total: 3, tasks: [{}] });
    expect((await tool(write, 'update_task', { id: rent.id, content: 'Rent', deadline: '2099-02-02', priority: 2 })).task).toMatchObject({ content: 'Rent', deadline: '2099-02-02', priority: 2, labels: ['money'] });
    expect((await tool(write, 'update_task', { id: rent.id, deadline: null })).task.deadline).toBeUndefined();
    expect((await tool(write, 'move_task', { id: rent.id, project_id: ann.inbox })).task.project_id).toBe(ann.inbox);
    await tool(write, 'add_comment', { task_id: rent.id, content: 'first' });
    await tool(write, 'add_comment', { task_id: rent.id, content: 'second' });
    expect((await tool(write, 'get_task', { id: rent.id })).comments.map((c: { content: string }) => c.content)).toEqual(['first', 'second']);
    expect((await tool(write, 'complete_task', { id: rent.id })).task.completed_at).toBeTruthy();
    expect((await tool(write, 'complete_task', { id: callTask.id })).task.completed_at).toBeUndefined();
    const { completed } = await tool(write, 'get_completed_tasks', {});
    expect(completed).toHaveLength(2);
    expect((await tool(write, 'get_activity', { task_id: rent.id, event: 'task.completed,task.moved' })).results).toMatchObject([{ event: 'task.completed', name: 'Rent' }, { event: 'task.moved' }]);
    expect((await tool(write, 'get_completed_tasks', { limit: 1 })).next_cursor).toBeTruthy();
    expect(await tool(write, 'delete_task', { id: rent.id })).toEqual({ deleted: rent.id });
    expect((await tool(write, 'get_task', { id: rent.id })).error).toContain('not_found');
    const sub = (await tool(write, 'add_project', { name: 'Sub', parent_id: project })).project.id;
    const overview = await tool(write, 'get_overview');
    expect(overview.projects).toContainEqual({ id: sub, name: 'Sub', parent_id: project });
    expect(overview).toMatchObject({ sections: [{ id: section }], labels: ['money'], people: [{ name: 'Ann', is_me: true }] });
  });
  it('reschedules without losing repetition, time or time zone', async () => {
    const at = async (due: object | null, date: string) => {
      const id = await ann.task('r', { due });
      return (await tool(write, 'reschedule_task', { id, date, lang: 'en' })).task.due;
    };
    const base = { timezone: null, lang: 'en', is_recurring: false };
    expect(await at({ ...base, date: '2099-01-05T09:00:00', string: 'every monday 9:00', is_recurring: true }, '2099-01-07')).toMatchObject({ date: '2099-01-07T09:00:00', string: 'every monday 9:00', is_recurring: true });
    expect((await at({ ...base, date: '2099-01-05T09:00:00', string: 'x' }, '2099-01-07 15:00')).date).toBe('2099-01-07T15:00:00');
    expect((await at({ ...base, date: '2099-01-05', string: 'x' }, '2099-01-07')).date).toBe('2099-01-07');
    // 9:00 in New York stays 9:00 across the change to daylight saving time.
    expect(await at({ ...base, date: '2099-01-05T14:00:00.000Z', timezone: 'America/New_York', string: 'x' }, '2099-07-06')).toMatchObject({ date: '2099-07-06T13:00:00.000Z', timezone: 'America/New_York' });
    expect((await at(null, 'every friday')).is_recurring).toBe(true);
    expect((await tool(write, 'reschedule_task', { id: secretTask, date: 'blargh' })).error).toContain('not understood');
  });
  it('reports wrong arguments as tool results', async () => {
    for (const [name, args] of [
      ['find_tasks', {}], ['find_tasks', { query: 'today &' }], ['find_tasks', { query: 'p1', limit: 0 }], ['find_tasks', { query: 'p1', limit: '5' }], ['get_task', { id: '../auth/tokens' }],
      ['get_task', { id: secretTask, extra: 1 }], ['add_tasks', { tasks: [] }], ['add_tasks', { tasks: [{}] }], ['move_task', { id: secretTask }], ['update_task', { id: secretTask, priority: 9 }], ['add_comment', { content: 'x' }],
    ] as const) expect((await tool(write, name, args)).error, `${name} ${JSON.stringify(args)}`).toMatch(/^(invalid|not_found|limit): /);
  });
});

describe('access', () => {
  it('gives read tokens only reading tools', async () => {
    const list = async (token: string) => (await rpc(token, 'tools/list')).body.result.tools as { name: string; annotations: { readOnlyHint: boolean } }[];
    const [all, some] = [await list(write), await list(read)];
    expect(some.map((t) => t.name)).toEqual(['get_overview', 'find_tasks', 'get_task', 'get_completed_tasks', 'get_activity']);
    expect((await tool(read, 'get_task', { id: secretTask })).task.content).toBe('TOPSECRET');
    for (const t of all.filter((x) => !x.annotations.readOnlyHint)) expect((await tool(read, t.name, { id: secretTask })).error, t.name).toContain('read-only');
    expect((await tool(write, 'get_task', { id: secretTask })).task.content).toBe('TOPSECRET');
  });
  it('gives a stranger nothing', async () => {
    const id = secretTask;
    for (const [name, args] of [
      ['get_task', { id }], ['update_task', { id, content: 'x' }], ['move_task', { id, project_id: eve.inbox }], ['reschedule_task', { id, date: 'today' }], ['complete_task', { id }], ['delete_task', { id }],
      ['add_comment', { task_id: id, content: 'x' }], ['add_section', { project_id: project, name: 'x' }], ['add_tasks', { tasks: [{ content: 'x', project_id: project }] }], ['add_tasks', { tasks: [{ content: 'x', parent_id: id }] }],
    ] as const) expect((await tool(eveToken, name, args)).error, name).toContain('not found');
    for (const [name, args] of [['find_tasks', { query: 'view all' }], ['get_overview', {}], ['get_completed_tasks', { project_id: project }], ['get_activity', {}]] as const) {
      const text = JSON.stringify(await tool(eveToken, name, args));
      for (const secret of ['TOPSECRET', 'Work', 'Ann']) expect(text, name).not.toContain(secret);
    }
    expect((await tool(write, 'get_task', { id })).task).toMatchObject({ content: 'TOPSECRET', project_id: project });
  });
  it('respects the role in a shared project', async () => {
    await share(ann, project, eve, 'complete_only');
    expect((await tool(eveToken, 'get_task', { id: secretTask })).task.content).toBe('TOPSECRET');
    expect((await tool(eveToken, 'delete_task', { id: secretTask })).error).toContain('forbidden');
  });
  it('limits the number of calls', async () => {
    const user = await Client.register(app, 'Fast');
    const results = await Promise.all(Array.from({ length: 121 }, () => call(app, user.token, 'POST', '/mcp', { jsonrpc: '2.0', id: 1, method: 'ping' })));
    expect(results.filter((r) => r.status === 429)).toHaveLength(1);
    expect((await rpc(eveToken, 'tools/list')).status).toBe(200);
  });
});
