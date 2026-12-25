import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, Client, share } from './helpers.ts';
import { httpStub, pass, setTime, startMessaging } from './messaging-helpers.ts';
import { checkUrl, isPublic, request, resolver } from '../src/features/messaging/net.ts';

let s: Awaited<ReturnType<typeof startMessaging>>;
let hub: Awaited<ReturnType<typeof httpStub>>;
let ann: Client, bob: Client;
beforeAll(async () => {
  setTime('2026-06-01T08:00:00.000Z');
  hub = await httpStub();
  s = await startMessaging();
  [ann, bob] = [await Client.register(s.app, 'Ann'), await Client.register(s.app, 'Bob')];
  s.verify(bob.id);
});
afterAll(async () => { vi.useRealTimers(); await s.stop(); hub.close(); });
beforeEach(() => { hub.requests.length = 0; hub.answer = () => ({}); });
const create = async (c: Client, path: string, events: string[]) => (await c.api('POST', '/webhooks', { url: `${hub.url}/${path}`, events })).body as { id: string; secret: string };

describe('webhooks', () => {
  it('delivers signed events to everybody who sees the object, and to nobody else', async () => {
    const mine = await create(ann, 'ann', ['task.added', 'task.updated']);
    await create(bob, 'bob', ['task.added', 'label.added']);
    const p = await ann.project('Shared');
    await share(ann, p, bob);
    const secret = await ann.task('secret');
    const task = await ann.task('common', { project_id: p });
    await ann.do('label_add', { id: 'l1', name: 'private' });
    await ann.do('task_update', { id: task, content: 'new' });
    await s.settle();
    const got = hub.requests.map((r) => ({ path: r.path, ...JSON.parse(r.body.toString()) }));
    expect(got.filter((g) => g.path === '/bob').map((g) => g.event_data.content)).toEqual(['common']);
    expect(got.filter((g) => g.path === '/ann').map((g) => [g.event_name, g.event_data.id]).sort()).toEqual([['task.added', secret], ['task.added', task], ['task.updated', task]].sort());
    expect(got.find((g) => g.event_name === 'task.updated')).toMatchObject({ event_data: { content: 'new' }, event_data_extra: { old: { content: 'common' } }, initiator: { id: ann.id, name: 'Ann' }, user_id: ann.id, version: '1' });
    const req = hub.requests.find((r) => r.path === '/ann')!;
    expect(req.headers['x-dumpit-hmac-sha256']).toBe(createHmac('sha256', mine.secret).update(req.body).digest('base64'));
    expect(JSON.stringify((await ann.api('GET', '/webhooks')).body)).not.toContain(mine.secret);
  });

  it('repeats 3 times after 15 minutes with the same id, keeps a log, and gives up after days', async () => {
    const hook = await create(ann, 'broken', ['section.added']);
    hub.answer = () => ({ status: 302, headers: { location: `${hub.url}/elsewhere` } });
    const p = await ann.project('Q');
    await ann.do('section_add', { id: 's1', project_id: p, name: 'S' });
    await s.settle();
    pass(14);
    await s.settle();
    expect(hub.requests).toHaveLength(1);
    for (let i = 0; i < 6; i++) { pass(15); await s.settle(); }
    expect(hub.requests).toHaveLength(4);
    expect(new Set(hub.requests.map((r) => r.headers['x-dumpit-delivery-id'])).size).toBe(1);
    expect(hub.requests.every((r) => r.path === '/broken')).toBe(true);
    expect((await ann.api('GET', `/webhooks/${hook.id}/deliveries`)).body.results).toMatchObject([{ event: 'section.added', state: 'failed', attempts: 4, status: 302, next_at: null }]);
    pass(3 * 1440);
    await ann.do('section_add', { id: 's2', project_id: p, name: 'S' });
    await s.settle();
    const status = async () => (await ann.api('GET', '/webhooks')).body.results.find((w: { id: string }) => w.id === hook.id);
    expect(await status()).toMatchObject({ is_active: false });
    expect((await ann.api('PATCH', `/webhooks/${hook.id}`, { is_active: true })).body).toMatchObject({ is_active: true, failing_since: null });
    hub.answer = () => ({ status: 204 });
    await ann.do('section_add', { id: 's3', project_id: p, name: 'S' });
    await s.settle();
    expect((await ann.api('GET', `/webhooks/${hook.id}/deliveries`)).body.results[0]).toMatchObject({ state: 'delivered', attempts: 1, status: 204 });
  });

  it('reports a fired reminder', async () => {
    await create(ann, 'fired', ['reminder.fired']);
    const at = new Date(Date.now() + 60_000).toISOString();
    await ann.task('T', { due: { date: at, timezone: 'Europe/Berlin', string: '', lang: 'en', is_recurring: false } });
    pass(1);
    await s.settle();
    expect(JSON.parse(hub.requests.find((r) => r.path === '/fired')!.body.toString())).toMatchObject({ event_name: 'reminder.fired', event_data: { type: 'relative', fired_at: at }, event_data_extra: { task: { content: 'T' } } });
  });

  it('refuses bad input and strangers', async () => {
    for (const body of [{ url: 'file:///etc/passwd', events: ['task.added'] }, { url: hub.url, events: ['nope'] }, { url: hub.url, events: [] }, { url: hub.url }]) {
      expect((await ann.api('POST', '/webhooks', body)).status).toBe(400);
    }
    const { id } = await create(ann, 'x', ['task.added']);
    expect((await bob.api('PATCH', `/webhooks/${id}`, { is_active: false })).status).toBe(404);
    expect((await bob.api('DELETE', `/webhooks/${id}`)).status).toBe(404);
    expect((await bob.api('GET', `/webhooks/${id}/deliveries`)).status).toBe(404);
    expect((await ann.api('DELETE', `/webhooks/${id}`)).status).toBe(204);
  });
});

it('every endpoint needs a login, and a read-only token changes nothing', async () => {
  const { token } = (await ann.api('POST', '/auth/tokens', { name: 'r', scope: 'read' })).body;
  for (const [method, path] of [
    ['POST', '/push/subscriptions'], ['DELETE', '/push/subscriptions'], ['POST', '/push/test'], ['GET', '/devices'], ['DELETE', '/devices/x'], ['GET', '/webhooks'], ['POST', '/webhooks'], ['PATCH', '/webhooks/x'],
    ['DELETE', '/webhooks/x'], ['GET', '/webhooks/x/deliveries'], ['GET', '/feeds'], ['POST', '/feeds'], ['DELETE', '/feeds/x'], ['GET', '/calendars'], ['POST', '/calendars'], ['PATCH', '/calendars/x'], ['DELETE', '/calendars/x'],
    ['GET', '/calendar-events'], ['GET', '/mail-addresses'], ['POST', '/mail-addresses'], ['DELETE', '/mail-addresses/x'],
  ] as const) {
    expect((await call(s.app, null, method, path)).status, path).toBe(401);
    if (method !== 'GET') expect((await call(s.app, token, method, path)).status, path).toBe(403);
  }
});

describe('private addresses', () => {
  const app = (allowPrivateUrls: boolean) => ({ config: { allowPrivateUrls } }) as never;
  it('knows them in every notation', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.31.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1', '64:ff9b::a00:1', '2002:a00:1::']) expect(isPublic(ip), ip).toBe(false);
    for (const ip of ['1.1.1.1', '172.32.0.1', '2606:4700::1111']) expect(isPublic(ip), ip).toBe(true);
    for (const url of ['http://127.1/', 'http://2130706433/', 'http://0x7f.0.0.1/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://0/', 'gopher://x', 'nonsense']) expect(() => checkUrl(app(false), url), url).toThrow();
    expect(checkUrl(app(false), 'https://example.org/x').href).toBe('https://example.org/x');
  });
  it('checks the address the connection really uses', async () => {
    const lookup = vi.spyOn(resolver, 'lookup');
    const { port } = new URL(hub.url);
    lookup.mockImplementation((_host, _options, done) => done(null, [{ address: '127.0.0.1', family: 4 }]));
    await expect(request(app(false), `http://rebind.example:${port}/`)).rejects.toThrow('private network');
    // One lookup only, so a second answer cannot differ from the checked one.
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(hub.requests).toEqual([]);
    lookup.mockRestore();
  });
  it('checks redirects, limits size and number of them', async () => {
    hub.answer = (r) => (r.path === '/loop' ? { status: 302, headers: { location: '/loop' } } : r.path === '/big' ? { body: 'x'.repeat(2000) } : { status: 302, headers: { location: 'file:///etc/passwd' } });
    await expect(request(app(true), `${hub.url}/big`, { maxBytes: 1000 })).rejects.toThrow('too large');
    expect((await request(app(true), `${hub.url}/loop`, { maxBytes: 1000, redirects: 3 })).status).toBe(302);
    expect(hub.requests.filter((r) => r.path === '/loop')).toHaveLength(4);
    await expect(request(app(true), `${hub.url}/file`, { redirects: 1 })).rejects.toThrow('http');
  });
  it('the API refuses them unless the server allows it', async () => {
    const strict = await startMessaging({ allowPrivateUrls: false });
    const c = await Client.register(strict.app, 'C');
    expect((await c.api('POST', '/webhooks', { url: 'http://192.168.0.1/', events: ['task.added'] })).status).toBe(400);
    expect((await c.api('POST', '/push/subscriptions', { endpoint: 'http://[::1]/', kind: 'unifiedpush' })).status).toBe(400);
    expect((await c.api('POST', '/calendars', { url: 'http://localhost:1/' })).status).toBe(400);
    await strict.stop();
  });
});
