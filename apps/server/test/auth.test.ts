import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { totp, verifyTotp } from '../src/crypto.ts';
import { type Mail, transportFactory } from '../src/mail.ts';
import { call, Client, PASSWORD, secretOf, share, startServer } from './helpers.ts';

let app: FastifyInstance;
let stop: () => Promise<void>;
let admin: Client;
beforeAll(async () => {
  ({ app, stop } = await startServer());
  admin = await Client.register(app, 'admin');
});
afterAll(() => stop());
const login = (email: string, password = PASSWORD, code?: string) => call(app, null, 'POST', '/auth/login', { email, password, ...(code && { code }) });

describe('registration', () => {
  it('makes only the first user admin and creates inbox, settings, member and pref', async () => {
    const user = await Client.register(app, 'Zoe', { lang: 'de' });
    expect(admin.last.user.is_server_admin).toBe(true);
    expect(user.last.user.is_server_admin).toBe(false);
    expect(user.all('project')).toMatchObject([{ is_inbox: true, name: 'Eingang', owner_id: user.id }]);
    expect(user.all('user_settings')).toMatchObject([{ id: user.id, lang: 'de', timezone: 'Europe/Berlin' }]);
    expect(user.all('project_member')).toMatchObject([{ role: 'creator' }]);
    expect(user.all('project_pref')).toHaveLength(1);
  });
  it.each([
    ['short', { password: 'abc1234' }], ['common', { password: 'password123' }], ['contains the address', { password: 'xx-new@example.org' }],
    ['time zone', { timezone: 'Mars/Base' }], ['email', { email: 'nobody' }], ['name', { name: ' ' }], ['type', { password: 12345678 }],
  ])('rejects bad input: %s', async (_, change) => {
    const res = await call(app, null, 'POST', '/auth/register', { email: 'new@example.org', name: 'New', password: PASSWORD, ...change });
    expect(res).toMatchObject({ status: 400, body: { error: { code: 'invalid' } } });
  });
  it('rejects an address that is in use, whatever the case', async () => {
    expect((await call(app, null, 'POST', '/auth/register', { email: admin.email.toUpperCase(), name: 'X', password: PASSWORD })).status).toBe(409);
  });
  it('follows the registration mode', async () => {
    const project = await admin.project('Shared');
    const link = async () => {
      const { body } = await admin.api('POST', `/projects/${project}/invite`, { emails: ['guest@example.org'] });
      return { id: body.results[0].id, secret: secretOf(body.results[0].link) };
    };
    const register = (extra: object) => call(app, null, 'POST', '/auth/register', { email: `${randomUUID()}@example.org`, name: 'G', password: PASSWORD, ...extra });
    await admin.api('PATCH', '/admin/settings', { registration: 'invite' });
    expect((await register({})).status).toBe(403);
    expect((await call(app, null, 'GET', '/info')).body.registration_open).toBe(false);
    const invitation = await link();
    expect((await register({ invitation: { ...invitation, secret: 'wrong' } })).status).toBe(404);
    const joined = await register({ invitation });
    expect(joined.status).toBe(200);
    expect((await call(app, joined.body.token, 'GET', `/projects/${project}`)).status).toBe(200);
    expect((await register({ invitation })).status).toBe(404); // used up
    await admin.api('PATCH', '/admin/settings', { registration: 'closed' });
    expect((await register({ invitation: await link() })).status).toBe(403);
    await admin.api('PATCH', '/admin/settings', { registration: 'open' });
  });
});

describe('login', () => {
  it('gives the same answer for unknown address and wrong password', async () => {
    const [unknown, wrong] = [await login('nobody@example.org'), await login(admin.email, 'wrong password')];
    expect(unknown.status).toBe(401);
    expect(unknown).toEqual(wrong);
  });
  it('lists and revokes sessions, logs out', async () => {
    const user = await Client.register(app, 'sessions');
    const { body: { token } } = await login(user.email);
    const { results } = (await user.api('GET', '/auth/sessions')).body;
    expect(results).toHaveLength(2);
    const other = results.find((s: { current: boolean }) => !s.current);
    expect((await admin.api('DELETE', `/auth/sessions/${other.id}`)).status).toBe(404);
    expect((await user.api('DELETE', `/auth/sessions/${other.id}`)).status).toBe(204);
    expect((await call(app, token, 'GET', '/me')).status).toBe(401);
    expect((await user.api('POST', '/auth/logout')).status).toBe(204);
    expect((await user.api('GET', '/me')).status).toBe(401);
  });
  it('changes the password and logs the other devices out', async () => {
    const user = await Client.register(app, 'pw');
    const { body: { token } } = await login(user.email);
    expect((await user.api('POST', '/auth/password', { password: 'wrong', new_password: 'another good one' })).status).toBe(403);
    expect((await user.api('POST', '/auth/password', { password: PASSWORD, new_password: 'another good one' })).status).toBe(200);
    expect((await call(app, token, 'GET', '/me')).status).toBe(401);
    expect((await user.api('GET', '/me')).status).toBe(200);
    expect((await login(user.email)).status).toBe(401);
    expect((await login(user.email, 'another good one')).status).toBe(200);
  });
  it('limits attempts', async () => {
    const limited = await startServer({ authRateLimit: 3 });
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await call(limited.app, null, 'POST', '/auth/login', { email: 'a@b.de', password: 'x' })).status);
    expect(codes).toEqual([401, 401, 401, 429]);
    await limited.stop();
  });
  it('believes only the address added by its own proxy', async () => {
    const proxied = await startServer({ authRateLimit: 2, trustProxy: true });
    const attempt = async (forwarded: string) => (await call(proxied.app, null, 'POST', '/auth/login', { email: 'a@b.de', password: 'x' }, { 'x-forwarded-for': forwarded })).status;
    expect([await attempt('1.1.1.1, 9.9.9.9'), await attempt('2.2.2.2, 9.9.9.9'), await attempt('3.3.3.3, 9.9.9.9'), await attempt('8.8.8.8')]).toEqual([401, 401, 429, 401]);
    await proxied.stop();
  });
});

describe('two-factor authentication', () => {
  it('matches the RFC 6238 test vectors', () => {
    // The RFC gives its key as text, base32 is what apps get.
    const digits = BigInt(`0x${Buffer.from('1234567890'.repeat(2)).toString('hex')}`).toString(32);
    const secret = [...digits].map((d) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(d, 32)]).join('');
    for (const [time, code] of [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'], [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']] as const) {
      expect(totp(secret, Math.floor(time / 30), 8)).toBe(code);
    }
    expect(verifyTotp(secret, '287082', 0, 59_000)).toBe(1);
    expect(verifyTotp(secret, '287082', 1, 59_000)).toBe(null);
    expect(verifyTotp(secret, '287082', 0, 59_000 + 90_000)).toBe(null);
  });
  it('is required everywhere, accepts no code twice, recovery codes work once', async () => {
    const user = await Client.register(app, 'totp');
    expect((await user.api('POST', '/auth/2fa/setup', { password: 'wrong' })).status).toBe(403);
    const { secret } = (await user.api('POST', '/auth/2fa/setup', { password: PASSWORD })).body;
    const step = Math.floor(Date.now() / 30_000);
    expect((await user.api('POST', '/auth/2fa/enable', { code: totp(secret, step + 500) })).status).toBe(401);
    expect((await login(user.email)).status).toBe(200); // not active before it is confirmed
    const current = totp(secret, step);
    const { recovery_codes } = (await user.api('POST', '/auth/2fa/enable', { code: current })).body;
    expect(new Set(recovery_codes).size).toBe(10);
    expect((await login(user.email)).body.error.code).toBe('two_factor_required');
    expect((await login(user.email, PASSWORD, current)).body.error.code).toBe('two_factor_invalid');
    expect((await login(user.email, PASSWORD, totp(secret, step + 1))).status).toBe(200);
    expect((await login(user.email, PASSWORD, totp(secret, step + 1))).status).toBe(401);
    expect((await login(user.email, PASSWORD, recovery_codes[0].toUpperCase())).status).toBe(200);
    expect((await login(user.email, PASSWORD, recovery_codes[0])).status).toBe(401);
    expect((await user.api('POST', '/auth/password', { password: PASSWORD, new_password: 'another good one' })).status).toBe(401);
    expect((await user.api('POST', '/auth/2fa/disable', { password: PASSWORD, code: recovery_codes[1] })).status).toBe(200);
    expect((await login(user.email)).status).toBe(200);
  });
  it('stops guessing', async () => {
    const user = await Client.register(app, 'guess');
    const { secret } = (await user.api('POST', '/auth/2fa/setup', { password: PASSWORD })).body;
    const { recovery_codes } = (await user.api('POST', '/auth/2fa/enable', { code: totp(secret, Math.floor(Date.now() / 30_000)) })).body;
    for (let i = 0; i < 10; i++) expect((await login(user.email, PASSWORD, 'nope')).status).toBe(401);
    expect((await login(user.email, PASSWORD, recovery_codes[0])).status).toBe(429);
  });
});

describe('API tokens', () => {
  it('separates read from write and cannot touch the account', async () => {
    const user = await Client.register(app, 'token');
    const create = async (scope: string) => (await user.api('POST', '/auth/tokens', { name: scope, scope })).body.token as string;
    const [read, write] = [await create('read'), await create('write')];
    const task = { content: 'From a script' };
    expect((await call(app, read, 'GET', '/tasks')).status).toBe(200);
    expect((await call(app, read, 'POST', '/tasks', task)).status).toBe(403);
    expect((await call(app, read, 'POST', '/sync', { sync_token: '*' })).status).toBe(200);
    const commands = [{ uuid: randomUUID(), type: 'task_add', args: { id: randomUUID(), ...task } }];
    expect((await call(app, read, 'POST', '/sync', { sync_token: '*', commands })).status).toBe(403);
    expect((await call(app, write, 'POST', '/tasks', task)).status).toBe(201);
    for (const [method, path] of [['GET', '/auth/tokens'], ['GET', '/auth/sessions'], ['POST', '/auth/tokens'], ['DELETE', '/auth/account']] as const) {
      expect((await call(app, write, method, path, method === 'GET' ? undefined : { name: 'x', scope: 'write', password: PASSWORD })).status).toBe(403);
    }
    const { results } = (await user.api('GET', '/auth/tokens')).body;
    expect(results).toHaveLength(2);
    expect(JSON.stringify(results)).not.toContain(read);
    await user.api('DELETE', `/auth/tokens/${results.find((t: { scope: string }) => t.scope === 'read').id}`);
    expect((await call(app, read, 'GET', '/tasks')).status).toBe(401);
  });
});

describe('forgotten password and e-mail change', () => {
  it('works through an admin link without a mail server', async () => {
    const user = await Client.register(app, 'forgot');
    expect(await call(app, null, 'POST', '/auth/forgot', { email: user.email })).toEqual(await call(app, null, 'POST', '/auth/forgot', { email: 'x@y.de' }));
    expect((await user.api('POST', `/admin/users/${user.id}/reset-link`)).status).toBe(403);
    const token = secretOf((await admin.api('POST', `/admin/users/${user.id}/reset-link`)).body.reset_link);
    expect((await call(app, token, 'GET', '/me')).status).toBe(401); // not a login token
    expect((await call(app, null, 'POST', '/auth/reset', { token, password: 'brand new secret' })).status).toBe(200);
    expect((await call(app, null, 'POST', '/auth/reset', { token, password: 'brand new secret 2' })).status).toBe(400);
    expect((await user.api('GET', '/me')).status).toBe(401);
    expect((await login(user.email, 'brand new secret')).status).toBe(200);
  });
  it('changes the address at once without a mail server', async () => {
    const user = await Client.register(app, 'mover');
    const change = (email: string) => user.api('POST', '/auth/email', { password: PASSWORD, email });
    expect((await change(admin.email)).status).toBe(409);
    expect((await change('moved@example.org')).body).toEqual({ state: 'changed' });
    expect((await login('moved@example.org')).status).toBe(200);
  });
  it('sends links by mail, never built from the Host header, and confirms new addresses', async () => {
    const server = await startServer({ smtpUrl: 'smtp://127.0.0.1:1', publicUrl: 'https://todo.example.org' });
    const sent: Mail[] = [];
    vi.spyOn(transportFactory, 'create').mockReturnValue({ sendMail: async (m: Mail) => { sent.push(m); } } as never);
    const tokenIn = (text: string) => /https:\/\/todo\.example\.org\/[\w-]+#(\S+)/.exec(text)![1]!;
    const post = (path: string, payload: object, headers = {}) => call(server.app, null, 'POST', path, payload, headers);
    const user = await Client.register(server.app, 'mailer');
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect((await post('/auth/email/confirm', { token: tokenIn(sent[0]!.text) })).status).toBe(200);
    expect((await user.api('GET', '/me')).body.email_verified).toBe(true);

    // Without a confirmed address an invitation to it only works with the link.
    const project = await user.project('P');
    const stranger = await Client.register(server.app, 'unverified');
    const { results: [inv] } = (await user.api('POST', `/projects/${project}/invite`, { emails: [stranger.email] })).body;
    expect((await stranger.api('POST', `/invitations/${inv.id}/accept`)).status).toBe(404);
    expect((await stranger.api('POST', `/invitations/${inv.id}/accept`, { secret: secretOf(inv.link) })).status).toBe(200);
    // Two confirmations, the invitation, and the news about its acceptance.
    await vi.waitFor(() => expect(sent).toHaveLength(4));
    sent.length = 0;

    expect((await user.api('POST', '/auth/email', { password: PASSWORD, email: 'other@example.org' })).body).toEqual({ state: 'confirmation_sent' });
    expect((await user.api('GET', '/me')).body.email).toBe(user.email);
    expect(sent[0]!.to).toBe('other@example.org');
    await post('/auth/email/confirm', { token: tokenIn(sent[0]!.text) });
    expect((await user.api('GET', '/me')).body.email).toBe('other@example.org');

    await post('/auth/forgot', { email: 'other@example.org' }, { host: 'evil.example' });
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect((await post('/auth/reset', { token: tokenIn(sent[1]!.text), password: 'brand new secret' })).status).toBe(200);
    await server.stop();
  });
});

describe('administration and deletion', () => {
  it('is closed for normal users', async () => {
    const user = await Client.register(app, 'normal');
    for (const [method, path] of [['GET', '/admin/settings'], ['PATCH', '/admin/settings'], ['GET', '/admin/users'], ['POST', '/admin/users'], ['PATCH', `/admin/users/${user.id}`], ['DELETE', `/admin/users/${admin.id}`]] as const) {
      expect((await user.api(method, path, method === 'GET' ? undefined : {})).status).toBe(403);
    }
  });
  it('creates, disables and deletes users', async () => {
    const { user, reset_link } = (await admin.api('POST', '/admin/users', { email: 'made@example.org', name: 'Made' })).body;
    await call(app, null, 'POST', '/auth/reset', { token: secretOf(reset_link), password: 'brand new secret' });
    const { body: { token } } = await login('made@example.org', 'brand new secret');
    expect((await admin.api('PATCH', `/admin/users/${user.id}`, { is_disabled: true })).body.is_disabled).toBe(true);
    expect((await call(app, token, 'GET', '/me')).status).toBe(401);
    expect((await login('made@example.org', 'brand new secret')).status).toBe(401);
    expect((await admin.api('DELETE', `/admin/users/${user.id}`)).status).toBe(204);
    expect((await admin.api('GET', '/admin/users')).body.results.some((u: { id: string }) => u.id === user.id)).toBe(false);
    expect((await admin.api('PATCH', `/admin/users/${admin.id}`, { is_admin: false })).status).toBe(409);
  });
  it('deletes an account with its data and frees the address', async () => {
    const user = await Client.register(app, 'leaver');
    const partner = await Client.register(app, 'partner');
    const [shared, own] = [await user.project('Shared'), await user.project('Own')];
    await share(user, shared, partner);
    await partner.sync();
    const task = await user.task('Mine', { project_id: shared, assignee_id: user.id });
    await user.task('Private', { project_id: own });
    const team = randomUUID();
    await user.do('workspace_add', { id: team, name: 'Team' });
    const remove = () => user.api('DELETE', '/auth/account', { password: PASSWORD });
    expect((await user.api('DELETE', '/auth/account', { password: 'wrong' })).status).toBe(403);
    expect((await remove()).status).toBe(409); // last admin of the team
    await user.do('workspace_delete', { id: team });
    expect((await admin.api('DELETE', '/auth/account', { password: PASSWORD })).status).toBe(409); // last server admin
    expect((await remove()).status).toBe(204);
    expect((await user.api('GET', '/me')).status).toBe(401);
    await partner.sync();
    expect(partner.get('project', shared).owner_id).toBe(partner.id);
    expect(partner.get('task', task).assignee_id).toBe(null);
    expect(app.ctx.db.get<{ n: number }>(`SELECT count(*) AS n FROM entity WHERE deleted = 0 AND (scope = ? OR scope = ?)`, `u:${user.id}`, `p:${own}`)!.n).toBe(0);
    expect((await call(app, null, 'POST', '/auth/register', { email: user.email, name: 'Again', password: PASSWORD })).status).toBe(200);
  });
});
