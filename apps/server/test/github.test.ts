import { Readable } from 'node:stream';
import { existsSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import type { GithubNewIssue } from '@dumpit/shared';
import { afterEach, expect, it, vi } from 'vitest';
import type { Config } from '../src/config.ts';
import { createBackup } from '../src/features/content/backup.ts';
import { searchQuery } from '../src/features/github/items.ts';
import { poll, startPolling } from '../src/features/github/tasks.ts';
import { deleteUser } from '../src/users.ts';
import { call, Client, share, startServer } from './helpers.ts';
import { type Answer, httpStub, pass, type Received, setTime } from './messaging-helpers.ts';

const open: (() => unknown)[] = [];
afterEach(async () => { vi.useRealTimers(); for (const close of open.splice(0).reverse()) await close(); });

const TOKEN = 'ghp_very-secret-token';
const json = (value: unknown, status = 200, headers = {}): Answer => ({ status, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(value) });
const gqlError = (type: string, data: unknown = null) => json({ data, errors: [{ type, message: 'x' }] });
const none = { nodes: [] };
const group = (content: string, totalCount: number, viewerHasReacted = false) => ({ content, viewerHasReacted, reactors: { totalCount } });
const comment = (id: string, more: object = {}) => ({
  id, url: `https://github.com/c/${id}`, author: { login: 'bob' }, body: 'Hi', bodyHTML: '<p>Hi</p>', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', lastEditedAt: null,
  viewerDidAuthor: false, viewerCanUpdate: true, viewerCanDelete: true, reactionGroups: [group('HEART', 2, true), group('EYES', 0)], ...more,
});

/** Just enough of GitHub. A route in `routes` ("METHOD /path" or the start of it) goes first. */
async function fakeGithub() {
  const issue = { id: 'I_1', number: 7, title: 'Broken door', closed: false, more: {} as object, repo: { nameWithOwner: 'acme/home', isArchived: false, viewerPermission: 'WRITE' } as object, pr: false };
  const routes: Record<string, (req: Received) => Answer> = {};
  const users: Record<string, string> = { [TOKEN]: 'ann-gh', fresh: 'ann-gh', other: 'other-gh' };
  const ids: Record<string, number> = { 'ann-gh': 1, 'other-gh': 2 };
  const held: { match: (req: Received) => boolean; take: () => Promise<Answer> }[] = [];
  /** Keeps the answer to the next matching request back until `release`. */
  const hold = (match: (req: Received) => boolean) => {
    let release!: (answer: Answer) => void;
    const answer = new Promise<Answer>((done) => { release = done; });
    const asked = new Promise<void>((done) => held.push({ match, take: () => { done(); return answer; } }));
    return { asked, release };
  };
  const hub = await httpStub((req) => {
    const at = held.findIndex((h) => h.match(req));
    if (at >= 0) return held.splice(at, 1)[0]!.take();
    const own = Object.keys(routes).sort((a, b) => b.length - a.length).find((key) => `${req.method} ${req.path}`.startsWith(key));
    if (own) return routes[own]!(req);
    const token = req.headers.authorization?.replace('Bearer ', '');
    if (req.path === '/user') return users[token!] ? json({ id: ids[users[token!]!], login: users[token!] }) : json({ message: 'Bad credentials' }, 401);
    if (req.path === '/graphql') {
      const { query, variables } = JSON.parse(req.body.toString());
      if (query.includes('nodes(ids')) return json({ data: { nodes: variables.ids.map((id: string) => (id === issue.id ? { closed: issue.closed } : null)) }, ...(variables.ids.length > 1 && { errors: [{ type: 'NOT_FOUND', message: 'x' }] }) });
      if (query.includes('number title url closed')) return json({ data: { repository: { nameWithOwner: 'acme/home', issueOrPullRequest: issue.pr ? { __typename: 'PullRequest' } : { __typename: 'Issue', id: issue.id, number: issue.number, title: issue.title, url: 'https://github.com/acme/home/issues/7', closed: issue.closed } } } });
      if (query.includes('isDraft')) {
        return json({ data: { repository: { ...issue.repo, issueOrPullRequest: {
          __typename: issue.pr ? 'PullRequest' : 'Issue', id: issue.id, number: issue.number, title: issue.title, url: 'https://github.com/acme/home/issues/7', body: 'Text', bodyHTML: '<p>Text</p>', createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-02T00:00:00Z',
          locked: false, viewerCanReact: true, author: null, labels: { nodes: [{ name: 'bug', color: 'ff0000', description: '' }] }, assignees: { nodes: [{ login: 'bob' }] }, reactionGroups: null,
          comments: { totalCount: 60, pageInfo: { hasPreviousPage: true, startCursor: 'abc=' }, nodes: [comment('C1'), comment('C2', { author: null, viewerDidAuthor: true, lastEditedAt: '2026-01-02T00:00:00Z' })] },
          ...(issue.pr ? { prState: 'MERGED', isDraft: false } : { state: issue.closed ? 'CLOSED' : 'OPEN', stateReason: issue.closed ? 'NOT_PLANNED' : null, viewerCanClose: true, viewerCanReopen: true, viewerCanLabel: true, viewerCanAssign: false }), ...issue.more,
        } } } });
      }
    }
    if (req.method === 'PATCH' && req.path === '/repos/acme/home/issues/7') {
      issue.closed = JSON.parse(req.body.toString()).state === 'closed';
      return json({});
    }
    return json({ message: 'Not Found' }, 404);
  });
  open.push(hub.close);
  const calls = (start = '') => hub.requests.map((r) => `${r.method} ${r.path}`).filter((line) => line.startsWith(start));
  return { ...hub, issue, routes, users, ids, hold, calls };
}

async function start(config: Partial<Config> = {}) {
  const hub = await fakeGithub();
  const s = await startServer({ allowPrivateUrls: true, githubUrl: hub.url, githubApiUrl: hub.url, githubClientId: 'client', ...config });
  open.push(s.stop);
  const ann = await Client.register(s.app, 'Ann');
  const connect = async (who = ann, token = TOKEN) => expect(await who.api('POST', '/github/token', { token })).toMatchObject({ status: 200 });
  const row = () => s.app.ctx.db.get<Record<string, string | null>>('SELECT * FROM github_account WHERE user_id = ?', ann.id);
  return { hub, s, ann, connect, row, ctx: s.app.ctx };
}
const failed = (status: number, code: string) => ({ status, body: { error: { code } } });
const ITEM = '/github/items/acme/home/7';

it('is only for people who logged in', async () => {
  const { s, ann, hub } = await start();
  const { token } = (await ann.api('POST', '/auth/tokens', { name: 'x', scope: 'write' })).body;
  const routes = [
    ['GET', '/github'], ['DELETE', '/github'], ['POST', '/github/device'], ['POST', '/github/device/poll'], ['POST', '/github/token'], ['GET', '/github/repos'], ['PUT', '/github/repos'], ['GET', '/github/items'], ['POST', '/github/items'],
    ['GET', ITEM], ['PATCH', ITEM], ['GET', `${ITEM}/comments`], ['POST', `${ITEM}/task`], ['GET', '/github/repos/acme/home'], ['GET', '/github/repos/acme/home/people'], ['POST', '/github/preview'], ['POST', '/github/comments'], ['PATCH', '/github/comments/x'],
    ['DELETE', '/github/comments/x'], ['POST', '/github/reactions'], ['GET', '/github/unread'], ['POST', '/github/unread/1/read'],
  ] as const;
  for (const [method, path] of routes) {
    expect((await call(s.app, null, method, path)).status, path).toBe(401);
    expect(await call(s.app, token, method, path), path).toMatchObject(failed(403, 'forbidden'));
  }
  expect(await ann.api('GET', '/github/items?filter=assigned')).toMatchObject(failed(409, 'github_not_connected'));
  expect(hub.requests).toHaveLength(0);
}, 20_000); // the first test also pays for loading everything

it('connects with a personal token and keeps it secret', async () => {
  const { hub, s, ann, connect, row, ctx } = await start({ githubClientId: null });
  expect((await ann.api('GET', '/github')).body).toEqual({ connected: false, needs_reconnect: false, login: null, method: null, device_flow: false, repos: [] });
  expect((await ann.api('POST', '/github/device')).status).toBe(404);
  for (const token of ['wrong', 'two words', 'a\nb', '   ']) expect(await ann.api('POST', '/github/token', { token })).toMatchObject(failed(400, 'github_token_invalid'));
  const connected = await ann.api('POST', '/github/token', { token: ` ${TOKEN}\n` });
  expect(connected.body).toEqual({ connected: true, needs_reconnect: false, login: 'ann-gh', method: 'token', device_flow: false, repos: [] });
  expect(JSON.stringify(connected.body)).not.toContain(TOKEN);
  expect(JSON.stringify(row())).not.toContain(TOKEN);

  // Neither the key nor the token is in a backup.
  const key = readFileSync(join(s.config.dataDir, 'github.key'));
  expect(key).toHaveLength(32);
  const { id } = await createBackup(ctx);
  const folder = join(s.config.dataDir, 'backups', id);
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile());
  expect(files.map((f) => f.name).sort()).toEqual(['backup.json', 'dumpit.db']);
  for (const f of files) {
    const data = readFileSync(join(f.parentPath, f.name));
    for (const secret of [key, key.toString('base64'), key.toString('hex'), TOKEN]) expect(data.includes(secret)).toBe(false);
  }

  // A value copied to somebody else is useless.
  const bob = await Client.register(s.app, 'Bob');
  await connect(bob, 'other');
  ctx.db.run('UPDATE github_account SET token = ? WHERE user_id = ?', row()!.token!, bob.id);
  expect((await bob.api('GET', '/github')).body).toMatchObject({ connected: true, needs_reconnect: true });

  // Lost or damaged key: connect again.
  truncateSync(join(s.config.dataDir, 'github.key'), 5);
  expect((await ann.api('GET', '/github')).body.needs_reconnect).toBe(true);
  rmSync(join(s.config.dataDir, 'github.key'));
  hub.requests.length = 0;
  expect((await ann.api('GET', '/github')).body.needs_reconnect).toBe(true);
  expect(await ann.api('GET', ITEM)).toMatchObject(failed(409, 'github_reconnect'));
  expect(hub.requests).toHaveLength(0);
  expect(existsSync(join(s.config.dataDir, 'github.key'))).toBe(false);
  writeFileSync(join(s.config.dataDir, 'github.key'), 'cut');
  await connect();
  expect((await ann.api('GET', ITEM)).status).toBe(200);
  expect((await ann.api('DELETE', '/github')).status).toBe(204);
  expect(row()).toBeUndefined();
});

it('connects with the device flow', async () => {
  const { hub, ann, row } = await start();
  setTime('2026-12-26T10:00:00Z');
  const device = { device_code: 'device-secret', user_code: 'ABCD-1234', verification_uri: `${hub.url}/login/device`, expires_in: 900, interval: 5 };
  hub.routes['POST /login/device/code'] = () => json(device);
  let answer: object = { error: 'authorization_pending' };
  hub.routes['POST /login/oauth/access_token'] = () => json(answer);
  const polls = () => hub.calls('POST /login/oauth').length;
  const next = () => ann.api('POST', '/github/device/poll');

  expect((await next()).status).toBe(404);
  const { device_code: _, ...shown } = device;
  expect((await ann.api('POST', '/github/device')).body).toEqual(shown);
  expect(Object.fromEntries(new URLSearchParams(hub.requests.at(-1)!.body.toString()))).toEqual({ client_id: 'client', scope: 'repo' });
  expect((await next()).body).toEqual({ state: 'pending', interval: 5 });
  expect(polls()).toBe(0); // too early
  pass(0.1);
  expect((await next()).body).toEqual({ state: 'pending', interval: 5 });
  expect(polls()).toBe(1);
  answer = { error: 'slow_down', interval: 12 };
  pass(0.1);
  expect((await next()).body).toEqual({ state: 'pending', interval: 12 });
  pass(0.1);
  expect((await next()).body).toEqual({ state: 'pending', interval: 12 });
  expect(polls()).toBe(2);

  // Two tabs: the code is redeemed once. Without expires_in the token has no end.
  answer = { access_token: TOKEN, token_type: 'bearer', scope: 'repo' };
  pass(1);
  const both = await Promise.all([next(), next()]);
  for (const { body } of both) expect(body).toMatchObject({ state: 'connected', status: { connected: true, login: 'ann-gh', method: 'oauth', device_flow: true } });
  expect(JSON.stringify(both)).not.toMatch(/ghp_|device-secret/);
  expect(polls()).toBe(3);
  expect(row()).toMatchObject({ refresh_token: null, expires_at: null });
  expect((await next()).status).toBe(404);

  for (const [error, status, code] of [['access_denied', 400, 'github_denied'], ['expired_token', 400, 'github_expired'], ['device_flow_disabled', 502, 'github_unavailable']] as const) {
    answer = { error };
    await ann.api('POST', '/github/device');
    pass(1);
    expect(await next()).toMatchObject(failed(status, code));
    expect((await next()).status).toBe(404);
  }
  await ann.api('POST', '/github/device');
  pass(16);
  expect(await next()).toMatchObject(failed(400, 'github_expired'));

  hub.routes['POST /login/device/code'] = () => json({ ...device, verification_uri: 'https://evil.example/login' });
  expect(await ann.api('POST', '/github/device')).toMatchObject(failed(502, 'github_unavailable'));
  hub.routes['POST /login/device/code'] = () => json({ error: 'device_flow_disabled' }, 400);
  expect(await ann.api('POST', '/github/device')).toMatchObject(failed(502, 'github_unavailable'));
});

it('goes on with a redeemed token when GitHub fails in between, and drops it after a disconnect', async () => {
  const { hub, ann, row } = await start();
  setTime('2026-12-26T10:00:00Z');
  hub.routes['POST /login/device/code'] = () => json({ device_code: 'd', user_code: 'U', verification_uri: `${hub.url}/login/device`, expires_in: 900, interval: 5 });
  hub.routes['POST /login/oauth/access_token'] = () => json({ access_token: TOKEN });
  hub.routes['GET /user'] = () => json({}, 500);
  await ann.api('POST', '/github/device');
  pass(1);
  expect(await ann.api('POST', '/github/device/poll')).toMatchObject(failed(502, 'github_unavailable'));
  delete hub.routes['GET /user'];
  expect((await ann.api('POST', '/github/device/poll')).body.state).toBe('connected');
  expect(hub.calls('POST /login/oauth')).toHaveLength(1);

  // The answer arrives after the user has disconnected.
  let gone: Promise<unknown> | undefined;
  hub.routes['GET /user'] = () => { gone = ann.api('DELETE', '/github'); return json({ id: 1, login: 'ann-gh' }); };
  const late = await ann.api('POST', '/github/token', { token: TOKEN });
  await gone;
  expect(late).toMatchObject(failed(409, 'conflict'));
  expect(row()).toBeUndefined();
});

/** Connected with a token for eight hours and a refresh token. */
async function startExpiring(config: Partial<Config> = {}) {
  const t = await start(config);
  setTime('2027-02-01T10:00:00Z');
  const { hub, ann } = t;
  hub.routes['POST /login/device/code'] = () => json({ device_code: 'd', user_code: 'U', verification_uri: `${hub.url}/login/device`, expires_in: 900, interval: 5 });
  hub.routes['POST /login/oauth/access_token'] = () => json({ access_token: TOKEN, expires_in: 28_800, refresh_token: 'ghr_one', refresh_token_expires_in: 15_897_600 });
  await ann.api('POST', '/github/device');
  pass(1);
  expect((await ann.api('POST', '/github/device/poll')).body.state).toBe('connected');
  hub.requests.length = 0;
  const refresh = (answer: () => Answer) => { hub.routes['POST /login/oauth/access_token'] = answer; };
  hub.users.ghu_two = 'ann-gh';
  refresh(() => json({ access_token: 'ghu_two', expires_in: 28_800, refresh_token: 'ghr_two' }));
  return { ...t, refresh, refreshes: () => hub.requests.filter((r) => r.path === '/login/oauth/access_token').map((r) => Object.fromEntries(new URLSearchParams(r.body.toString()))) };
}

it('renews an expiring token once for everybody', async () => {
  const { hub, ann, row, ctx, s, refreshes } = await startExpiring();
  expect(row()!.expires_at).toBe('2027-02-01T18:01:00.000Z');
  expect((await ann.api('GET', ITEM)).status).toBe(200);
  expect(refreshes()).toHaveLength(0);
  pass(8 * 60 - 3);
  hub.requests.length = 0;
  const all = await Promise.all([ann.api('GET', ITEM), ann.api('GET', ITEM), ann.api('GET', `${ITEM}/comments?cursor=abc=`), poll(ctx)]);
  expect(all[0]!.status).toBe(200);
  expect(refreshes()).toEqual([{ client_id: 'client', grant_type: 'refresh_token', refresh_token: 'ghr_one' }]);
  expect(new Set(hub.requests.filter((r) => r.path === '/graphql').map((r) => r.headers.authorization))).toEqual(new Set(['Bearer ghu_two']));
  expect(row()!.expires_at! > '2027-02-02').toBe(true);
  const status = await ann.api('GET', '/github');
  expect(status.body).toMatchObject({ connected: true, needs_reconnect: false });
  expect(JSON.stringify([all, status, row()])).not.toMatch(/ghr_|ghu_|ghp_/);
  const { id } = await createBackup(ctx);
  expect(readFileSync(join(s.config.dataDir, 'backups', id, 'dumpit.db')).toString('latin1')).not.toMatch(/ghr_|ghu_|ghp_/);
});

it('tells a refused refresh token from a failure', async () => {
  const { ann, row, refresh, refreshes } = await startExpiring();
  refresh(() => json({}, 500));
  pass(8 * 60 - 3);
  expect((await ann.api('GET', ITEM)).status).toBe(200); // the old token is still good
  pass(10);
  expect(await ann.api('GET', ITEM)).toMatchObject(failed(502, 'github_unavailable'));
  expect(row()!.broken).toBe(0);
  expect((await ann.api('GET', '/github')).body.needs_reconnect).toBe(false);
  refresh(() => json({}));
  expect(await ann.api('GET', ITEM)).toMatchObject(failed(502, 'github_unavailable'));
  expect(row()!.broken).toBe(0);
  refresh(() => json({ error: 'unauthorized_client' }, 400)); // every refusal is final
  expect(await ann.api('GET', ITEM)).toMatchObject(failed(409, 'github_reconnect'));
  expect(row()!.broken).toBe(1);
  const count = refreshes().length;
  expect(await ann.api('GET', ITEM)).toMatchObject(failed(409, 'github_reconnect'));
  expect(refreshes()).toHaveLength(count);
});

it('needs a new connection when it cannot renew an expired token', async () => {
  const { ann, s, refreshes } = await startExpiring();
  s.config.githubClientId = null;
  pass(8 * 60 - 3);
  expect((await ann.api('GET', ITEM)).status).toBe(200);
  pass(10);
  expect(await ann.api('GET', ITEM)).toMatchObject(failed(409, 'github_reconnect'));
  expect((await ann.api('GET', '/github')).body.needs_reconnect).toBe(true);
  expect(refreshes()).toHaveLength(0);
});

it('does not bring a connection back that was removed during the refresh', async () => {
  const { ann, row, refresh } = await startExpiring();
  pass(8 * 60);
  let gone: Promise<unknown> | undefined;
  refresh(() => { gone = ann.api('DELETE', '/github'); return json({ access_token: 'ghu_two', expires_in: 28_800, refresh_token: 'ghr_two' }); });
  const late = await ann.api('GET', ITEM);
  await gone;
  expect(late).toMatchObject(failed(409, 'github_not_connected'));
  expect(row()).toBeUndefined();
});

it('does not touch a connection that was replaced during the refresh', async () => {
  for (const answer of [json({ access_token: 'ghu_two', expires_in: 28_800, refresh_token: 'ghr_two' }), json({ error: 'bad_refresh_token' })]) {
    const { hub, ann, row, connect } = await startExpiring();
    pass(8 * 60);
    const slow = hub.hold((req) => req.path === '/login/oauth/access_token');
    const request = ann.api('GET', ITEM);
    await slow.asked;
    await connect(ann, 'fresh');
    const before = row();
    slow.release(answer);
    expect((await request).status).toBe(200);
    expect(row()).toEqual(before);
    expect(hub.requests.at(-1)!.headers.authorization).toBe('Bearer fresh');
    vi.useRealTimers();
  }
});

it('stores a renewed token before the database closes', async () => {
  const { ann, s, ctx, refresh } = await startExpiring();
  pass(8 * 60);
  const before = ctx.db.get<{ token: string }>('SELECT token FROM github_account')!.token;
  let closed: Promise<void> | undefined;
  let token = before;
  const { close } = ctx.db.raw;
  ctx.db.raw.close = () => { token = ctx.db.get<{ token: string }>('SELECT token FROM github_account')!.token; close.call(ctx.db.raw); };
  const asked = new Promise<void>((done) => refresh(() => { closed = s.app.close(); done(); return json({ access_token: 'ghu_two', expires_in: 28_800, refresh_token: 'ghr_two' }); }));
  const request = ann.api('GET', ITEM).catch(() => {});
  await asked;
  await closed;
  await request;
  expect(token).not.toBe(before);
});

it('translates the errors of GitHub and never answers 401', async () => {
  const { hub, ann, connect, row } = await start();
  await connect();
  const get = async (answer: Answer) => {
    hub.routes['GET /repos/acme/home/labels'] = () => answer;
    hub.routes['POST /graphql'] = () => json({ data: { repository: { nameWithOwner: 'acme/home' } } });
    return ann.api('GET', '/github/repos/acme/home');
  };
  const message = { message: `echo ${TOKEN}` };
  const cases: [Answer, number, string][] = [
    [json(message, 403), 403, 'github_forbidden'], [json(message, 403, { 'x-ratelimit-remaining': '0' }), 429, 'github_rate_limited'], [json(message, 403, { 'retry-after': '60' }), 429, 'github_rate_limited'],
    [json({ message: 'You have exceeded a secondary rate limit' }, 403), 429, 'github_rate_limited'], [json({}, 429), 429, 'github_rate_limited'], [json({}, 404), 404, 'not_found'], [json({}, 410), 404, 'not_found'],
    [json({}, 422), 422, 'github_rejected'], [json({}, 500), 502, 'github_unavailable'], [{ status: 502, body: '<html>' }, 502, 'github_unavailable'], [{ body: '{"access' }, 502, 'github_unavailable'], [json({}), 502, 'github_unavailable'],
  ];
  for (const [answer, status, code] of cases) {
    const res = await get(answer);
    expect(res).toMatchObject(failed(status, code));
    expect(JSON.stringify(res.body)).not.toContain(TOKEN);
  }
  for (const [type, status, code] of [
    ['NOT_FOUND', 404, 'not_found'], ['FORBIDDEN', 403, 'github_forbidden'], ['INSUFFICIENT_SCOPES', 403, 'github_forbidden'], ['RATE_LIMITED', 429, 'github_rate_limited'],
    ['UNPROCESSABLE', 422, 'github_rejected'], ['SOMETHING', 502, 'github_unavailable'],
  ] as const) {
    hub.routes['POST /graphql'] = () => gqlError(type, { repository: { issueOrPullRequest: {} } }); // half an answer is an error too
    expect(await ann.api('GET', ITEM)).toMatchObject(failed(status, code));
  }
  expect(row()!.broken).toBe(0);

  // Connected again while the old token was being refused.
  const refused = hub.hold((req) => req.path === '/graphql');
  const first = ann.api('GET', ITEM);
  await refused.asked;
  await connect(ann, 'fresh');
  refused.release(json({}, 401));
  expect(await first).toMatchObject(failed(502, 'github_unavailable'));
  expect(row()!.broken).toBe(0);
  await ann.api('POST', '/github/token', { token: TOKEN });

  hub.routes['POST /graphql'] = () => json({ message: 'Bad credentials' }, 401);
  expect(await ann.api('GET', ITEM)).toMatchObject(failed(409, 'github_reconnect'));
  expect(row()!.broken).toBe(1);
  expect((await ann.api('GET', '/github')).body).toMatchObject({ connected: true, needs_reconnect: true });
  hub.requests.length = 0;
  expect(await ann.api('GET', ITEM)).toMatchObject(failed(409, 'github_reconnect'));
  expect(hub.requests).toHaveLength(0);
});

it('follows redirects only within GitHub', async () => {
  const { hub, ann, connect } = await start();
  await connect();
  const evil = await httpStub(() => json({ full_name: 'evil/evil' }));
  open.push(evil.close);
  hub.routes['GET /repos/old/name'] = () => ({ status: 301, headers: { location: `${evil.url}/repositories/1` } });
  expect(await ann.api('PUT', '/github/repos', { repos: ['old/name'] })).toMatchObject(failed(502, 'github_unavailable'));
  expect(evil.requests).toHaveLength(0);
  hub.routes['GET /repos/old/name'] = () => ({ status: 301, headers: { location: '/repositories/1' } });
  hub.routes['GET /repositories/1'] = () => json({ full_name: 'New/Name' });
  expect((await ann.api('PUT', '/github/repos', { repos: ['old/name'] })).body.repos).toEqual(['New/Name']);
  hub.requests.length = 0;
  expect((await ann.api('PUT', '/github/repos', { repos: ['new/name', 'New/Name'] })).body.repos).toEqual(['New/Name']); // known, so not checked again
  expect(hub.requests).toHaveLength(0);
  expect((await ann.api('PUT', '/github/repos', { repos: ['not/there'] })).status).toBe(404);
  expect((await ann.api('PUT', '/github/repos', { repos: ['../user'] })).status).toBe(400);
  expect((await ann.api('PUT', '/github/repos', { repos: Array.from({ length: 31 }, (_, i) => `a/${i}`) })).status).toBe(400);

  // A write only gives a redirect, so the new name is looked up first.
  hub.routes['POST /repos/New/Name/issues'] = () => json({ number: 9 }, 201);
  const issue: GithubNewIssue = { repo: 'old/name', title: 'T', labels: ['bug'] };
  expect(await ann.api('POST', '/github/items', issue)).toEqual({ status: 201, body: { repo: 'New/Name', number: 9 } });
  expect(JSON.parse(hub.requests.at(-1)!.body.toString())).toEqual({ title: 'T', labels: ['bug'] });
  expect((await ann.api('POST', '/github/items', { repo: 'old/name', title: '  ' })).status).toBe(400);
});

it('keeps repositories and links for the same login only', async () => {
  const { hub, ann, connect, ctx } = await start();
  await connect();
  hub.routes['GET /repos/a/b'] = () => json({ full_name: 'a/b', description: null, private: false });
  await ann.api('PUT', '/github/repos', { repos: ['a/b'] });
  await ann.api('POST', `${ITEM}/task`);
  const links = () => ctx.db.all('SELECT * FROM github_link').length;
  await connect();
  expect((await ann.api('GET', '/github')).body.repos).toEqual(['a/b']);
  expect(links()).toBe(1);
  await ann.api('DELETE', '/github');
  hub.requests.length = 0;
  hub.issue.closed = true;
  await poll(ctx);
  expect(hub.requests).toHaveLength(0);
  await connect(); // the same account again: the link goes on
  expect((await ann.api('GET', '/github')).body.repos).toEqual([]);
  expect(links()).toBe(1);
  await poll(ctx);
  await ann.sync();
  expect(ann.all('task').map((t) => t.checked)).toEqual([true]);
  await ann.api('DELETE', '/github');
  await connect(ann, 'other');
  expect(links()).toBe(0);

  hub.routes['GET /user/repos'] = () => json([{ full_name: 'me/one', description: 'x', private: true }]);
  expect((await ann.api('GET', '/github/repos')).body.results).toEqual([{ name: 'me/one', description: 'x', is_private: true }]);
  expect((await ann.api('GET', '/github/repos?q=ONE')).body.results).toHaveLength(1);
  expect((await ann.api('GET', '/github/repos?q=zzz')).body.results).toEqual([]);
  expect((await ann.api('GET', '/github/repos?q=a/b')).body.results).toEqual([{ name: 'a/b', description: null, is_private: false }]);
});

it('lists with filters that a search text cannot leave', async () => {
  const { hub, ann, connect } = await start();
  await connect();
  const row = {
    repository_url: 'https://api.github.com/repos/acme/home', number: 7, title: 'T', html_url: 'https://github.com/acme/home/pull/7', state: 'closed', state_reason: 'reopened', draft: true, user: null,
    labels: [{ id: 1, name: 'bug', color: 'ff0000', description: null }], assignees: [{ login: 'bob' }], comments: 3, created_at: 'c', updated_at: 'u', pull_request: { merged_at: 'm' },
  };
  hub.routes['GET /search/issues'] = () => json({ total_count: 5000, items: [row] });
  const params = async (path: string) => {
    const res = await ann.api('GET', `/github/items?${path}`);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return Object.fromEntries(new URL(hub.requests.at(-1)!.path, hub.url).searchParams);
  };
  expect((await ann.api('GET', '/github/items?filter=pulls')).body).toEqual({ total: 5000, next_cursor: '2', items: [{
    repo: 'acme/home', number: 7, title: 'T', url: 'https://github.com/acme/home/pull/7', is_pr: true, state: 'merged', state_reason: null, is_draft: true, author: null,
    labels: [{ name: 'bug', color: 'ff0000', description: null }], assignees: ['bob'], comment_count: 3, created_at: 'c', updated_at: 'u',
  }] });
  expect(await params('filter=assigned')).toEqual({ q: 'is:issue assignee:@me is:open', sort: 'updated', order: 'desc', per_page: '30', page: '1' });
  expect((await params('filter=mentioned&state=closed&cursor=3'))).toMatchObject({ q: 'is:issue mentions:@me is:closed', page: '3' });
  expect((await params('filter=created')).q).toBe('is:issue author:@me is:open');
  expect(await params('filter=pulls')).toMatchObject({ q: 'is:pr (involves:@me OR review-requested:@me) is:open', advanced_search: 'true' });
  expect((await params('filter=repo&repo=acme/home&type=pr')).q).toBe('is:pr repo:acme/home is:open');
  expect((await params(`filter=assigned&q=${encodeURIComponent('") OR repo:x/y NOT "a (')}`)).q).toBe('is:issue assignee:@me is:open "OR" "repo:x/y" "NOT" "a"');
  expect((await ann.api('GET', '/github/items?filter=assigned&cursor=34')).body.next_cursor).toBeNull();
  for (const bad of ['', 'filter=x', 'filter=repo', 'filter=repo&repo=a', 'filter=repo&repo=a/..', 'filter=assigned&repo=a/b', 'filter=assigned&type=pr', 'filter=assigned&cursor=35', 'filter=assigned&cursor=0', 'filter=assigned&state=all', 'filter=assigned&filter=created'])
    expect((await ann.api('GET', `/github/items?${bad}`)).status, bad).toBe(400);
  expect(searchQuery('is:issue', 'word '.repeat(100)).length).toBeLessThanOrEqual(256);

  // The search rejects old names of repositories.
  hub.routes['GET /search/issues'] = (req) => (req.path.includes('old') ? json({}, 422) : json({ total_count: 0, items: [] }));
  hub.routes['GET /repos/old/name'] = () => json({ full_name: 'acme/home' });
  expect((await params('filter=repo&repo=old/name')).q).toBe('is:issue repo:acme/home is:open');
  hub.routes['GET /search/issues'] = () => json({}, 422);
  expect((await ann.api('GET', '/github/items?filter=repo&repo=not/there')).status).toBe(404);
});

it('shows an issue and a pull request', async () => {
  const { hub, ann, connect } = await start();
  await connect();
  const { body } = await ann.api('GET', ITEM);
  expect(hub.requests.at(-1)!.body.toString().match(/bodyHTML/g)).toHaveLength(3); // issue, pull request, comment
  expect(body).toEqual({
    id: 'I_1', repo: 'acme/home', number: 7, title: 'Broken door', url: 'https://github.com/acme/home/issues/7', is_pr: false, state: 'open', state_reason: null, is_draft: false, author: null,
    labels: [{ name: 'bug', color: 'ff0000', description: null }], assignees: ['bob'], comment_count: 60, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-02T00:00:00Z', body: 'Text', body_html: '<p>Text</p>', reactions: [], is_locked: false,
    comments: [
      { id: 'C1', url: 'https://github.com/c/C1', author: 'bob', body: 'Hi', body_html: '<p>Hi</p>', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', is_edited: false, is_mine: false, can_edit: false, can_delete: false, reactions: [{ content: 'HEART', count: 2, mine: true }] },
      { id: 'C2', url: 'https://github.com/c/C2', author: null, body: 'Hi', body_html: '<p>Hi</p>', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z', is_edited: true, is_mine: true, can_edit: true, can_delete: true, reactions: [{ content: 'HEART', count: 2, mine: true }] },
    ],
    older_cursor: 'abc=', can: { comment: true, react: true, close: true, reopen: false, label: true, assign: false }, task_id: null,
  });
  Object.assign(hub.issue, { closed: true, more: { locked: true }, repo: { nameWithOwner: 'acme/home', isArchived: false, viewerPermission: 'READ' } });
  expect((await ann.api('GET', ITEM)).body).toMatchObject({ state: 'closed', state_reason: 'not_planned', is_locked: true, can: { comment: false, close: false, reopen: true } });
  hub.issue.pr = true;
  expect((await ann.api('GET', ITEM)).body).toMatchObject({ is_pr: true, state: 'merged', state_reason: null, can: { close: false, reopen: false, label: false, assign: false } });
  hub.requests.length = 0;
  for (const path of ['/github/items/acme/home/0', '/github/items/acme/home/x', '/github/items/a%2Fb/home/1', '/github/items/acme/%2e%2e/1', `${ITEM}/comments`]) expect((await ann.api('GET', path)).status, path).toBeGreaterThanOrEqual(400);
  expect(hub.requests).toHaveLength(0);
});

it('describes a repository and its people', async () => {
  const { hub, ann, connect } = await start();
  await connect();
  hub.routes['GET /repos/acme/home/labels'] = () => json([{ name: 'bug', color: 'ff0000', description: null, url: 'x' }]);
  hub.routes['POST /graphql'] = () => json({ data: { repository: { nameWithOwner: 'acme/home', isArchived: false, hasIssuesEnabled: true, viewerCanCreateIssues: true, viewerPermission: 'READ' } } });
  expect((await ann.api('GET', '/github/repos/acme/home')).body).toEqual({ name: 'acme/home', can_create: true, can_triage: false, labels: [{ name: 'bug', color: 'ff0000', description: null }] });
  hub.routes['POST /graphql'] = () => json({ data: { repository: { users: { nodes: [{ login: 'bob', name: '' }] } } } });
  expect((await ann.api('GET', '/github/repos/acme/home/people?q=bo&for=assign')).body).toEqual({ results: [{ login: 'bob', name: null }] });
  expect(JSON.parse(hub.requests.at(-1)!.body.toString())).toMatchObject({ query: expect.stringContaining('assignableUsers'), variables: { owner: 'acme', name: 'home', q: 'bo' } });
  await ann.api('GET', '/github/repos/acme/home/people');
  expect(hub.requests.at(-1)!.body.toString()).toContain('mentionableUsers');
});

it('lets GitHub render a preview', async () => {
  const { hub, ann, connect } = await start();
  await connect();
  const html = '<p dir="auto">Ä <strong>b</strong></p>\n<script>x</script>';
  const answer = (body: string, status = 200) => { hub.routes['POST /markdown'] = () => ({ status, headers: { 'content-type': 'text/html;charset=utf-8' }, body }); };
  const preview = (args: object) => ann.api('POST', '/github/preview', args);
  answer(html);
  hub.requests.length = 0;
  expect(await preview({ text: 'Ä **b** #1', repo: 'acme/home' })).toEqual({ status: 200, body: { html } });
  expect(await preview({ text: '**b**' })).toEqual({ status: 200, body: { html } });
  expect(hub.requests.map((r) => JSON.parse(r.body.toString()))).toEqual([{ text: 'Ä **b** #1', mode: 'gfm', context: 'acme/home' }, { text: '**b**', mode: 'gfm' }]);
  for (const bad of [{ text: '' }, {}, { text: 'x', repo: 'acme' }, { text: 'x', repo: '../user' }]) expect(await preview(bad)).toMatchObject(failed(400, 'invalid'));
  expect(hub.requests).toHaveLength(2);
  answer('');
  expect((await preview({ text: ' ' })).body).toEqual({ html: '' });
  answer('<html>', 502);
  expect(await preview({ text: 'x' })).toMatchObject(failed(502, 'github_unavailable'));
  hub.routes['POST /markdown'] = () => json({ message: 'Bad credentials' }, 401);
  expect(await preview({ text: 'x' })).toMatchObject(failed(409, 'github_reconnect'));

  // Everywhere else a page instead of JSON is still an error.
  await connect();
  hub.routes['POST /graphql'] = () => ({ headers: { 'content-type': 'text/html' }, body: html });
  expect(await ann.api('GET', ITEM)).toMatchObject(failed(502, 'github_unavailable'));
});

it('changes only own comments', async () => {
  const { hub, ann, connect } = await start();
  await connect();
  let node: object | null = { __typename: 'IssueComment', viewerDidAuthor: false };
  hub.routes['POST /graphql'] = (req) => {
    const { query } = JSON.parse(req.body.toString());
    if (query.startsWith('query')) return node ? json({ data: { node } }) : gqlError('NOT_FOUND', { node: null });
    if (query.includes('addComment')) return json({ data: { addComment: { commentEdge: { node: comment('C3') } } } });
    if (query.includes('updateIssueComment')) return json({ data: { updateIssueComment: { issueComment: comment('C3', { body: 'New', bodyHTML: '<p>New</p>' }) } } });
    if (query.includes('Reaction(')) return json({ data: { change: { reactionGroups: [group('ROCKET', 1, true), group('EYES', 0)] } } });
    return json({ data: { deleteIssueComment: { clientMutationId: null } } });
  };
  const mutations = () => hub.requests.filter((r) => r.body.toString().includes('mutation')).length;
  for (const other of [node, { __typename: 'Issue' }]) {
    node = other;
    expect(await ann.api('PATCH', '/github/comments/C3', { body: 'x' })).toMatchObject(failed(403, 'github_forbidden'));
    expect(await ann.api('DELETE', '/github/comments/C3')).toMatchObject(failed(403, 'github_forbidden'));
  }
  node = null;
  expect((await ann.api('DELETE', '/github/comments/C3')).status).toBe(404);
  expect((await ann.api('DELETE', '/github/comments/a%22b')).status).toBe(400);
  expect(mutations()).toBe(0);
  node = { __typename: 'IssueComment', viewerDidAuthor: true };
  expect(await ann.api('PATCH', '/github/comments/C3', { body: 'New' })).toMatchObject({ status: 200, body: { id: 'C3', body: 'New', body_html: '<p>New</p>' } });
  expect((await ann.api('DELETE', '/github/comments/C3')).status).toBe(204);
  expect(await ann.api('POST', '/github/comments', { subject_id: 'I_1', body: 'Hi' })).toMatchObject({ status: 201, body: { id: 'C3' } });
  expect(await ann.api('POST', '/github/reactions', { subject_id: 'I_1', content: 'ROCKET', on: true })).toEqual({ status: 200, body: { reactions: [{ content: 'ROCKET', count: 1, mine: true }] } });
  expect(hub.requests.at(-1)!.body.toString()).toContain('addReaction');
  await ann.api('POST', '/github/reactions', { subject_id: 'I_1', content: 'ROCKET', on: false });
  expect(hub.requests.at(-1)!.body.toString()).toContain('removeReaction');
  expect((await ann.api('POST', '/github/reactions', { subject_id: 'I_1', content: 'BOMB', on: true })).status).toBe(400);
});

it('changes an issue by differences', async () => {
  const { hub, ann, connect } = await start();
  await connect();
  for (const route of ['POST /repos/acme/home/issues/7/labels', 'POST /repos/acme/home/issues/7/assignees', 'DELETE /repos/acme/home/issues/7/assignees']) hub.routes[route] = () => json({});
  hub.requests.length = 0;
  const res = await ann.api('PATCH', ITEM, { state: 'closed', state_reason: 'not_planned', add_labels: ['a'], remove_labels: ['b/c d', 'gone'], add_assignees: ['bob'], remove_assignees: ['eve'] });
  expect(res).toMatchObject({ status: 200, body: { state: 'closed' } });
  const writes = hub.requests.filter((r) => r.path !== '/graphql').map((r) => [`${r.method} ${r.path.replace('/repos/acme/home/issues/7', '')}`, r.body.length ? JSON.parse(r.body.toString()) : null]);
  expect(writes).toEqual([
    ['POST /labels', { labels: ['a'] }], ['DELETE /labels/b%2Fc%20d', null], ['DELETE /labels/gone', null], ['POST /assignees', { assignees: ['bob'] }], ['DELETE /assignees', { assignees: ['eve'] }],
    ['PATCH ', { state: 'closed', state_reason: 'not_planned' }],
  ]);
  hub.requests.length = 0;
  for (const bad of [{ state_reason: 'completed' }, { state: 'open', state_reason: 'completed' }, { remove_labels: ['..'] }, { remove_labels: ['\ud800'] }]) expect((await ann.api('PATCH', ITEM, bad)).status).toBe(400);
  expect(hub.requests).toHaveLength(0);
  hub.issue.pr = true;
  expect(await ann.api('PATCH', ITEM, { state: 'closed' })).toMatchObject(failed(400, 'invalid'));
  expect((await ann.api('POST', `${ITEM}/task`)).status).toBe(400);
  expect(hub.calls('PATCH')).toEqual([]);
});

it('makes one task from an issue and completes it when the issue is closed', async () => {
  const { hub, s, ann, connect, ctx } = await start();
  await connect();
  hub.issue.title = '* Broken door';
  const task = (id: string) => ctx.store.get('task', id);
  const make = (args?: object) => ann.api('POST', `${ITEM}/task`, args);
  const [a, b] = await Promise.all([make(), make()]);
  expect([a!.status, b!.status].sort()).toEqual([200, 201]);
  expect(a!.body).toEqual(b!.body);
  const { task_id } = a!.body;
  expect(task(task_id)).toMatchObject({ content: 'Broken door', description: 'https://github.com/acme/home/issues/7', project_id: ann.inbox, checked: false });
  expect((await ann.api('GET', ITEM)).body.task_id).toBe(task_id);

  // From the task to GitHub nothing happens.
  const quietly = async (type: string, args: object = {}) => {
    hub.requests.length = 0;
    await ann.do(type, { id: task_id, ...args });
    await setTimeout(20);
    expect(hub.requests).toHaveLength(0);
  };
  await quietly('task_complete');
  expect(await make()).toEqual({ status: 200, body: { task_id } });
  await quietly('task_uncomplete');
  await quietly('task_update', { content: 'Door', description: '' });

  // Repeating tasks end as well.
  await ann.do('task_update', { id: task_id, due: { date: '2027-01-01', timezone: null, string: 'every day', lang: 'en', is_recurring: true } });
  hub.issue.closed = true;
  await poll(ctx);
  expect(task(task_id)!.checked).toBe(true);
  // Reopened by hand it stays open until the issue is reopened and closed again.
  await ann.do('task_uncomplete', { id: task_id });
  await poll(ctx);
  await ann.api('GET', ITEM);
  expect(task(task_id)!.checked).toBe(false);
  hub.issue.closed = false;
  await poll(ctx);
  expect(task(task_id)!.checked).toBe(false);
  expect((await ann.api('PATCH', ITEM, { state: 'closed' })).status).toBe(200);
  expect(task(task_id)!.checked).toBe(true);
  await ann.do('task_uncomplete', { id: task_id });
  await ann.api('PATCH', ITEM, { state: 'open' });
  hub.issue.closed = true;
  await ann.api('GET', ITEM);
  expect(task(task_id)!.checked).toBe(true);

  // A deleted task can be made again. The issue is closed already, so the new one stays open.
  await quietly('task_delete');
  expect((await ann.api('GET', ITEM)).body.task_id).toBeNull();
  const again = await make({ project_id: await ann.project() });
  expect(again.status).toBe(201);
  await poll(ctx);
  expect(task(again.body.task_id)!.checked).toBe(false);

  const bob = await Client.register(s.app, 'Bob');
  await connect(bob);
  expect((await bob.api('GET', ITEM)).body.task_id).toBeNull();
  expect((await bob.api('POST', `${ITEM}/task`, { project_id: ann.inbox })).status).toBeGreaterThanOrEqual(403);
  expect((await bob.api('POST', `${ITEM}/task`)).status).toBe(201);
  expect(ctx.db.all('SELECT * FROM github_link')).toHaveLength(2);
});

it('does not take a late answer for the current state', async () => {
  const { hub, ann, connect, ctx } = await start();
  await connect();
  const detail = (req: Received) => req.body.toString().includes('isDraft');
  const nodes = (req: Received) => req.body.toString().includes('nodes(ids');
  const link = () => ctx.db.get<{ closed: number }>('SELECT closed FROM github_link')!.closed;
  const answerOf = async (closed: boolean) => {
    hub.issue.closed = closed;
    return (await hub.answer({ method: 'POST', path: '/graphql', headers: {}, body: hub.requests.findLast(detail)!.body }))!;
  };
  hub.issue.closed = true;
  const { task_id } = (await ann.api('POST', `${ITEM}/task`)).body;
  const checked = () => ctx.store.get('task', task_id)!.checked;
  await ann.api('GET', ITEM);
  const [openDetail, closedDetail] = [await answerOf(false), await answerOf(true)];

  // Read as closed, then reopened here: the task stays open.
  for (const [match, read, late] of [[detail, () => ann.api('GET', ITEM), closedDetail], [nodes, () => poll(ctx), json({ data: { nodes: [{ closed: true }] } })]] as const) {
    await ann.api('PATCH', ITEM, { state: 'closed' });
    if (checked()) await ann.do('task_uncomplete', { id: task_id });
    const slow = hub.hold(match);
    const reading = read();
    await slow.asked;
    await ann.api('PATCH', ITEM, { state: 'open' });
    slow.release(late);
    await reading;
    expect([link(), checked()]).toEqual([0, false]);
  }
  // Read as open, then closed here: it stays closed, otherwise the next poll would complete the task a second time.
  for (const [match, read, late] of [[detail, () => ann.api('GET', ITEM), openDetail], [nodes, () => poll(ctx), json({ data: { nodes: [{ closed: false }] } })]] as const) {
    await ann.api('PATCH', ITEM, { state: 'open' });
    if (checked()) await ann.do('task_uncomplete', { id: task_id });
    const slow = hub.hold(match);
    const reading = read();
    await slow.asked;
    await ann.api('PATCH', ITEM, { state: 'closed' });
    slow.release(late);
    await reading;
    expect([link(), checked()]).toEqual([1, true]);
  }
  // The detail that a PATCH returns may be out of date too.
  await ann.api('PATCH', ITEM, { state: 'open' });
  const stale = hub.hold(detail);
  const patching = ann.api('PATCH', ITEM, { state: 'closed' });
  await stale.asked;
  stale.release(openDetail);
  expect((await patching).body.state).toBe('open');
  expect(link()).toBe(1);
});

it('stops a running poll without waiting for GitHub', async () => {
  const { hub, ann, connect, ctx } = await start();
  await connect();
  await ann.api('POST', `${ITEM}/task`);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  const stop = startPolling(ctx);
  const slow = hub.hold((req) => req.path === '/graphql');
  vi.advanceTimersByTime(5 * 60_000);
  await slow.asked;
  const started = performance.now();
  await stop();
  expect(performance.now() - started).toBeLessThan(2000);
  slow.release(json({ data: { nodes: [{ closed: true }] } }));
  hub.requests.length = 0;
  vi.advanceTimersByTime(10 * 60_000);
  await setTimeout(20);
  expect(hub.requests).toHaveLength(0);
  expect(ctx.db.get('SELECT closed FROM github_link')).toEqual({ closed: 0 });
});

it('drops answers for a connection that was replaced', async () => {
  const { hub, s, ann, connect, row, ctx } = await start();
  await connect();
  const check = hub.hold((req) => req.path === '/repos/a/b');
  const choosing = ann.api('PUT', '/github/repos', { repos: ['a/b'] });
  await check.asked;
  await connect(ann, 'other');
  check.release(json({ full_name: 'a/b' }));
  expect(await choosing).toMatchObject(failed(409, 'conflict'));
  expect(row()!.repos).toBe('[]');

  const code = hub.hold((req) => req.path === '/login/device/code');
  const device = ann.api('POST', '/github/device');
  await code.asked;
  await ann.api('DELETE', '/github');
  code.release(json({ device_code: 'd', user_code: 'U', verification_uri: `${hub.url}/login/device`, expires_in: 900, interval: 5 }));
  expect(await device).toMatchObject(failed(409, 'conflict'));

  // The account is deleted after the login was checked, while the body is still arriving.
  const bob = await Client.register(s.app, 'Bob');
  const late = await s.app.inject({
    method: 'POST', url: '/api/v1/github/token', headers: { authorization: `Bearer ${bob.token}`, 'content-type': 'application/json' },
    payload: Readable.from((async function* () { deleteUser(ctx, bob.id); yield JSON.stringify({ token: TOKEN }); })()),
  });
  expect(late.statusCode).toBe(404);
  expect(ctx.db.all('SELECT * FROM github_account')).toEqual([]);
});

it('recognises the account by its id, not by its name', async () => {
  const { hub, ann, connect, ctx, row } = await start();
  await connect();
  hub.routes['GET /repos/mona_octo/b'] = () => json({ full_name: 'mona_octo/b' });
  await ann.api('PUT', '/github/repos', { repos: ['mona_octo/b'] });
  await ann.api('POST', `${ITEM}/task`);
  hub.users.fresh = 'renamed';
  hub.ids.renamed = 1;
  await connect(ann, 'fresh');
  expect((await ann.api('GET', '/github')).body).toMatchObject({ login: 'renamed', repos: ['mona_octo/b'] });
  expect(ctx.db.all('SELECT * FROM github_link')).toHaveLength(1);
  // Somebody else has taken the old name.
  hub.users.other = 'renamed';
  hub.ids.renamed = 3;
  await connect(ann, 'other');
  expect(row()!.repos).toBe('[]');
  expect(ctx.db.all('SELECT * FROM github_link')).toHaveLength(0);
  delete hub.ids.renamed;
  expect(await ann.api('POST', '/github/token', { token: 'other' })).toMatchObject(failed(502, 'github_unavailable'));
});

it('survives broken characters', async () => {
  const { hub, ann, connect } = await start();
  await connect();
  hub.routes['GET /search/issues'] = () => json({ total_count: 0, items: [] });
  hub.routes['GET /repos/acme/home'] = () => json({ full_name: 'acme/home' });
  hub.routes['POST /repos/acme/home/issues'] = () => json({ number: 1 });
  expect(searchQuery('is:issue', 'a\ud800b')).toBe('is:issue "a" "b"');
  const bad = '\ud800';
  const statuses = [
    await ann.api('PATCH', ITEM, { add_labels: [bad], add_assignees: [bad] }), await ann.api('POST', '/github/items', { repo: 'acme/home', title: bad, body: bad, labels: [bad] }),
    await ann.api('POST', '/github/comments', { subject_id: 'I_1', body: bad }), await ann.api('PATCH', '/github/comments/C1', { body: bad }), await ann.api('POST', '/github/token', { token: bad }),
    await ann.api('POST', '/github/comments', { subject_id: bad, body: 'x' }), await ann.api('POST', `${ITEM}/task`, { project_id: bad }), await ann.api('PUT', '/github/repos', { repos: [bad] }),
    await ann.api('GET', '/github/items?filter=assigned&q=%ED%A0%80'), await ann.api('GET', '/github/repos/acme/home/people?q=%ED%A0%80'),
  ].map((r) => r.status);
  expect(statuses).not.toContain(500);
});

it('goes on when a user or a task makes trouble', async () => {
  const { hub, s, ann, connect, ctx } = await start();
  const [bob, eve] = [await Client.register(s.app, 'Bob'), await Client.register(s.app, 'Eve')];
  await connect(bob, 'other');
  await connect(ann);
  await connect(eve);
  // Ann loses the access to the project of her task, Bob's token stops working.
  const project_id = await eve.project();
  await share(eve, project_id, ann);
  const lost = (await ann.api('POST', `${ITEM}/task`, { project_id })).body.task_id;
  const bobs = (await bob.api('POST', `${ITEM}/task`)).body.task_id;
  const eves = (await eve.api('POST', `${ITEM}/task`)).body.task_id;
  ctx.db.run(`INSERT INTO github_link SELECT user_id, 'I_gone', account_id, repo, 8, task_id, 0 FROM github_link WHERE user_id = ?`, eve.id);
  await ann.sync({ type: 'project_leave', args: { id: project_id } });
  hub.issue.closed = true;
  delete hub.users.other;
  hub.routes['POST /graphql'] = (req) => {
    if (req.headers.authorization === 'Bearer other') return json({}, 401);
    const { ids } = JSON.parse(req.body.toString()).variables;
    return json({ data: { nodes: ids.map((id: string) => (id === 'I_1' ? { closed: true } : null)) }, errors: [{ type: 'NOT_FOUND', message: 'x' }] });
  };
  await poll(ctx);
  expect([lost, bobs, eves].map((id) => ctx.store.get('task', id)!.checked)).toEqual([false, false, true]);
  expect(ctx.db.get('SELECT closed FROM github_link WHERE user_id = ?', ann.id)).toEqual({ closed: 1 }); // not tried again for ever
  expect((await bob.api('GET', '/github')).body.needs_reconnect).toBe(true);

  // Disabled people are left out.
  ctx.db.run('UPDATE user SET is_disabled = 1');
  hub.requests.length = 0;
  await poll(ctx);
  expect(hub.requests).toHaveLength(0);
});

it('counts unread notifications', async () => {
  const { hub, s, ann, connect } = await start();
  await connect();
  setTime('2026-12-26T10:00:00Z');
  const thread = (id: number, type = 'Issue', path = 'issues') => ({ id: String(id), reason: 'mention', updated_at: 'u', repository: { full_name: 'acme/home' }, subject: { type, title: 'T', url: `https://api.github.com/repos/acme/home/${path}/${id}` } });
  let threads = [thread(1), thread(2, 'PullRequest', 'pulls'), thread(3, 'Release', 'releases'), { ...thread(4), subject: { type: 'Issue', title: 'T', url: null } }];
  hub.routes['GET /notifications'] = () => json(threads);
  hub.routes['PATCH /notifications/threads/1'] = () => ({ status: 205 });
  const get = (who = ann) => who.api('GET', '/github/unread');
  const [first] = await Promise.all([get(), get()]);
  expect(first!.body).toEqual({ supported: true, count: 2, has_more: false, items: [
    { thread_id: '1', repo: 'acme/home', number: 1, title: 'T', is_pr: false, reason: 'mention', updated_at: 'u' }, { thread_id: '2', repo: 'acme/home', number: 2, title: 'T', is_pr: true, reason: 'mention', updated_at: 'u' },
  ] });
  expect(hub.calls('GET /notifications')).toHaveLength(1);
  expect((await ann.api('POST', '/github/unread/1/read')).status).toBe(204);
  expect((await ann.api('POST', '/github/unread/x/read')).status).toBe(400);
  expect((await get()).body).toMatchObject({ count: 1, items: [{ thread_id: '2' }] });
  expect(hub.calls('GET /notifications')).toHaveLength(1);

  // Not the cache of somebody else.
  const bob = await Client.register(s.app, 'Bob');
  expect((await get(bob)).status).toBe(409);
  threads = Array.from({ length: 50 }, (_, i) => thread(i + 1));
  await connect(bob, 'other');
  expect((await get(bob)).body).toMatchObject({ count: 100, has_more: true });

  pass(2);
  hub.routes['GET /notifications'] = () => json({ message: 'x' }, 403, { 'x-ratelimit-remaining': '0' });
  expect(await get()).toMatchObject(failed(429, 'github_rate_limited'));
  expect((await ann.api('POST', '/github/unread/1/read')).status).toBe(204);
  hub.routes['GET /notifications'] = () => json({ message: 'Resource not accessible by personal access token' }, 403);
  expect((await get()).status).toBe(429); // at most one question a minute
  pass(2);
  hub.requests.length = 0;
  for (let i = 0; i < 3; i++) {
    expect(await get()).toEqual({ status: 200, body: { supported: false, count: 0, has_more: false, items: [] } });
    pass(2);
  }
  expect(hub.calls('GET /notifications')).toHaveLength(1);
  hub.routes['GET /notifications'] = () => json([]);
  await connect(); // a new token gets a new chance
  expect((await get()).body.supported).toBe(true);
});

it('forgets everything about a deleted user', async () => {
  const { s, ann, connect, ctx } = await start();
  const bob = await Client.register(s.app, 'Bob');
  await connect();
  await connect(bob, 'other');
  await bob.api('POST', `${ITEM}/task`);
  await ann.api('POST', `${ITEM}/task`);
  deleteUser(ctx, bob.id);
  for (const table of ['github_account', 'github_link']) expect(ctx.db.all(`SELECT user_id FROM ${table}`)).toEqual([{ user_id: ann.id }]);
});
