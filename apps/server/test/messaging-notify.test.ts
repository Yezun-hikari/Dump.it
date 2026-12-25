import { createECDH, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, Client, PASSWORD, share } from './helpers.ts';
import { httpStub, lineServer, pass, setTime, startMessaging, useDevice } from './messaging-helpers.ts';
import { plainText } from '../src/features/messaging/texts.ts';
import { sendMail, transportFactory } from '../src/mail.ts';
import nodemailer from 'nodemailer';

let s: Awaited<ReturnType<typeof startMessaging>>;
let hub: Awaited<ReturnType<typeof httpStub>>;
let ann: Client, bob: Client, cem: Client, project: string;
beforeAll(async () => {
  setTime('2026-06-01T08:00:00.000Z');
  hub = await httpStub();
  s = await startMessaging();
  [ann, bob, cem] = [await Client.register(s.app, 'Ann'), await Client.register(s.app, 'Bob', { lang: 'de' }), await Client.register(s.app, 'Cem')];
  for (const c of [ann, bob, cem]) s.verify(c.id);
  project = await ann.project('Shared');
  await share(ann, project, bob);
  await share(ann, project, cem);
});
afterAll(async () => { vi.useRealTimers(); await s.stop(); hub.close(); });
beforeEach(async () => { await s.settle(); s.mails.length = 0; hub.requests.length = 0; hub.answer = () => ({}); });
afterEach(() => { s.mailbox.fail = false; });

const inbox = async (c: Client) => { await c.sync(); return c.all('notification').map((n) => `${n.type}: ${n.text}`); };
/** New entries caused by `action`. */
async function news(action: () => Promise<unknown>) {
  const people = { ann, bob, cem };
  const before = Object.fromEntries(await Promise.all(Object.entries(people).map(async ([k, c]) => [k, (await inbox(c)).length] as const)));
  await action();
  await s.settle();
  const out: Record<string, string[]> = {};
  for (const [k, c] of Object.entries(people)) { const fresh = (await inbox(c)).slice(before[k]); if (fresh.length) out[k] = fresh; }
  return out;
}

describe('collaboration', () => {
  it('assigning tells assignee and creator, never the actor', async () => {
    let task = '';
    expect(await news(async () => { task = await ann.task('T1', { project_id: project, assignee_id: bob.id }); })).toEqual({ bob: ['item_assigned: T1'] });
    expect(await news(() => cem.do('task_update', { id: task, assignee_id: bob.id }))).toEqual({});
    expect(await news(() => bob.do('task_update', { id: task, assignee_id: cem.id }))).toEqual({ ann: ['item_assigned: T1'], cem: ['item_assigned: T1'] });
    expect(await news(() => ann.do('task_update', { id: task, assignee_id: ann.id }))).toEqual({});
  });
  it('completing tells assigner and assignee', async () => {
    const task = await ann.task('T2', { project_id: project, assignee_id: bob.id });
    expect(await news(() => bob.do('task_complete', { id: task, due_date: null }))).toEqual({ ann: ['item_completed: T2'] });
    expect(await news(() => cem.do('task_uncomplete', { id: task }))).toEqual({ ann: ['item_uncompleted: T2'], bob: ['item_uncompleted: T2'] });
  });
  it('a completed tree is one message per person', async () => {
    const root = await ann.task('Root', { project_id: project, assignee_id: bob.id });
    for (let i = 0; i < 3; i++) await ann.task(`Sub ${i}`, { parent_id: root, assignee_id: bob.id });
    expect(await news(() => cem.do('task_complete', { id: root, due_date: null }))).toEqual({ ann: ['item_completed: Root'], bob: ['item_completed: Root'] });
  });
  it('comments reach the chosen members only; an edit reaches the new ones', async () => {
    const outsider = await Client.register(s.app, 'Out');
    const task = await ann.task('T3', { project_id: project });
    const id = randomUUID();
    expect(await news(() => ann.do('comment_add', { id, task_id: task, content: 'Hi', notify_user_ids: [bob.id, ann.id, outsider.id] }))).toEqual({ bob: ['note_added: T3'] });
    expect(await news(() => ann.do('comment_update', { id, notify_user_ids: [bob.id, cem.id] }))).toEqual({ cem: ['note_added: T3'] });
    expect((await outsider.sync()).changes.filter((c) => c.type === 'notification')).toEqual([]);
  });
  it('leaving, removing, archiving, moving and deleting a team', async () => {
    const p = await ann.project('Second');
    await share(ann, p, bob);
    await share(ann, p, cem);
    await s.settle();
    expect(await news(() => cem.do('project_leave', { id: p }))).toEqual({ ann: ['user_left_project: Second'], bob: ['user_left_project: Second'] });
    await share(ann, p, cem);
    expect(await news(() => ann.do('project_member_remove', { id: p, user_id: cem.id }))).toEqual({ bob: ['user_removed_from_project: Second'], cem: ['user_removed_from_project: Second'] });
    expect(await news(() => ann.do('project_archive', { id: p }))).toEqual({});
    await ann.do('project_unarchive', { id: p });
    const w = randomUUID();
    await ann.do('workspace_add', { id: w, name: 'Team' });
    expect(await news(() => ann.do('project_move_to_workspace', { id: p, workspace_id: w }))).toEqual({ bob: ['project_moved: Second'] });
    expect(await news(() => ann.do('project_archive', { id: p }))).toEqual({ bob: ['project_archived: Second'] });
    const { results: [inv] } = (await ann.api('POST', `/workspaces/${w}/invite`, { emails: [cem.email], role: 'admin' })).body;
    await cem.api('POST', `/invitations/${inv.id}/accept`);
    const dan = await Client.register(s.app, 'Dan');
    const { results: [second] } = (await ann.api('POST', `/workspaces/${w}/invite`, { emails: [dan.email] })).body;
    // The inviter and the other admins.
    s.verify(dan.id);
    expect(await news(() => dan.api('POST', `/invitations/${second.id}/accept`))).toEqual({ ann: ['workspace_invitation_accepted: Team'], cem: ['workspace_invitation_accepted: Team'] });
    expect(await news(() => ann.do('workspace_member_remove', { id: w, user_id: cem.id }))).toEqual({ cem: ['removed_from_workspace: Team'] });
    expect(await news(() => ann.do('workspace_delete', { id: w }))).toEqual({ bob: ['workspace_deleted: Team'] });
  });
});

describe('channels', () => {
  const settingsOf = (c: Client) => c.get('user_settings', c.id);
  const assign = (content: string) => ann.task(content, { project_id: project, assignee_id: bob.id });
  const pushes = () => hub.requests.map((r) => JSON.parse(r.body.toString()));

  it('defaults, matrix, texts in the language of the reader, escaped HTML', async () => {
    expect((await useDevice(s.app, bob.token, `${hub.url}/bob`)).statusCode).toBe(201);
    const task = await assign('Buy <b>milk</b> & "eggs" https://evil.example');
    await s.settle();
    expect(s.mails).toHaveLength(1);
    const [mail] = s.mails;
    expect(mail).toMatchObject({ to: bob.email, subject: 'Ann hat dir „Buy <b>milk</b> & "eggs" https://evil.example“ zugewiesen', headers: { 'Auto-Submitted': 'auto-generated' } });
    expect(mail!.text).toContain(`https://todo.example.org/#/?task=${task}`);
    expect(mail!.html).not.toMatch(/<b>|href="https:\/\/evil/);
    expect(mail!.html).toContain(`<a href="https://todo.example.org/#/?task=${task}">`);
    expect(pushes()).toEqual([{ title: mail!.subject, tag: expect.stringMatching(/^notification:/), route: `/?task=${task}` }]);

    await bob.sync();
    await bob.do('settings_update', { notify: { ...settingsOf(bob).notify, matrix: { item_assigned: { email: false, push: false } } } });
    await assign('Quiet');
    await s.settle();
    expect([s.mails.length, hub.requests.length]).toEqual([1, 1]);
    expect(await inbox(bob)).toContain('item_assigned: Quiet');
    await bob.do('settings_update', { notify: { ...settingsOf(bob).notify, matrix: {} } });
  });

  it('a pause stops push and mail until it ends, the inbox goes on', async () => {
    await bob.api('PATCH', '/me', { status: { emoji: '', message: 'Focus', ends_at: '2026-06-01T09:00:00.000Z', pause_notifications: true, pause_karma: false } });
    await assign('During');
    await s.settle();
    expect([s.mails.length, hub.requests.length]).toEqual([0, 0]);
    expect(await inbox(bob)).toContain('item_assigned: During');
    setTime('2026-06-01T09:00:01.000Z');
    await assign('After');
    await s.settle();
    expect([s.mails.length, hub.requests.length]).toEqual([1, 1]);
  });

  it('no mail to an unconfirmed address', async () => {
    s.ctx.db.run('UPDATE user SET email_verified = 0 WHERE id = ?', bob.id);
    await assign('Unconfirmed');
    await s.settle();
    expect(s.mails).toHaveLength(0);
    s.verify(bob.id);
  });

  it('repeats a failed mail and gives up in the end', async () => {
    s.mailbox.fail = true;
    await assign('Retry');
    await s.settle();
    pass(1);
    s.mailbox.fail = false;
    await s.settle();
    expect(s.mails).toHaveLength(1);
    s.mailbox.fail = true;
    await assign('Lost');
    for (const minutes of [0, 1, 10, 60]) { pass(minutes); await s.settle(); }
    expect(s.ctx.db.all(`SELECT * FROM delivery WHERE channel = 'mail'`)).toEqual([]);
  });

  it('login alert: once per device and address, not for the registration', async () => {
    const login = (device: string) => call(s.app, null, 'POST', '/auth/login', { email: bob.email, password: PASSWORD, device });
    await login('Phone <x>');
    await login('Phone <x>');
    await s.settle();
    expect(s.mails.map((m) => m.subject)).toEqual(['Neue Anmeldung bei Dump.it']);
    expect(s.mails[0]!.html).toContain('Phone &#60;x&#62;');
    await bob.do('settings_update', { new_login_alert: false });
    await login('Other');
    await s.settle();
    expect(s.mails).toHaveLength(1);
  });
});

describe('push', () => {
  it('encrypts Web Push and signs with stored VAPID keys', async () => {
    const info = (await call(s.app, null, 'GET', '/info')).body;
    expect(info).toMatchObject({ features: { push: true, mail_to_task: false }, vapid_key: expect.stringMatching(/^[\w-]{87}$/) });
    expect((await call(s.app, null, 'GET', '/info')).body.vapid_key).toBe(info.vapid_key);
    const ecdh = createECDH('prime256v1');
    const keys = { p256dh: ecdh.generateKeys().toString('base64url'), auth: randomBytes(16).toString('base64url') };
    expect((await useDevice(s.app, cem.token, `${hub.url}/web`, { kind: 'web', keys, name: 'Browser' })).statusCode).toBe(201);
    expect((await cem.api('POST', '/push/test')).body.results).toEqual([{ id: expect.any(String), name: 'Browser', ok: true }]);
    const [req] = hub.requests;
    expect(req!.headers).toMatchObject({ 'content-encoding': 'aes128gcm', authorization: expect.stringMatching(/^vapid t=/), urgency: 'high', ttl: '86400' });
    expect(req!.body.toString()).not.toContain('Dump.it');
    // Another person on the same browser takes the subscription over.
    await useDevice(s.app, ann.token, `${hub.url}/web`, { kind: 'web', keys });
    expect((await cem.api('GET', '/devices')).body.results).toEqual([]);
    expect((await ann.api('GET', '/devices')).body.results).toMatchObject([{ kind: 'web', current: true }]);
    expect((await ann.api('DELETE', '/push/subscriptions', { endpoint: `${hub.url}/web` })).status).toBe(204);
  });
  it('checks the input, protects devices of others and ends with the login', async () => {
    const bad = async (extra: object, endpoint = `${hub.url}/x`) => (await useDevice(s.app, cem.token, endpoint, extra)).statusCode;
    expect([await bad({ kind: 'web' }), await bad({ keys: { p256dh: 'AA', auth: 'AA' } }), await bad({}, 'ftp://x'), await bad({}, 'nonsense')]).toEqual([400, 400, 400, 400]);
    const { token } = (await call(s.app, null, 'POST', '/auth/login', { email: cem.email, password: PASSWORD })).body;
    const { id } = (await useDevice(s.app, token, `${hub.url}/phone`)).json();
    expect((await ann.api('DELETE', `/devices/${id}`)).status).toBe(404);
    expect((await ann.api('POST', '/push/test', { device_id: id })).status).toBe(404);
    expect((await cem.api('GET', '/devices')).body.results).toMatchObject([{ id, current: false }]);
    await call(s.app, token, 'POST', '/auth/logout');
    expect((await cem.api('GET', '/devices')).body.results).toEqual([]);
  });
  it('removes dead devices and repeats after other errors', async () => {
    const { id } = (await useDevice(s.app, cem.token, `${hub.url}/dead`)).json();
    hub.answer = () => ({ status: 500 });
    await ann.task('Again', { project_id: project, assignee_id: cem.id });
    await s.settle();
    pass(1);
    hub.answer = () => ({ status: 410 });
    await s.settle();
    expect(hub.requests).toHaveLength(2);
    expect((await cem.api('GET', '/devices')).body.results.map((d: { id: string }) => d.id)).not.toContain(id);
    pass(60);
    await s.settle();
    expect(hub.requests).toHaveLength(2);
  });
});

it('removes Markdown in linear time', () => {
  expect(plainText('* **Call** [Bob](https://example.org/a) `now`')).toBe('Call Bob now');
  const start = performance.now();
  for (const text of ['[', '[a](']) plainText(text.repeat(100_000));
  expect(performance.now() - start).toBeLessThan(3000); // was half a minute
});

it('speaks real SMTP', async () => {
  const lines: string[] = [];
  let data = false;
  const smtp = await lineServer('220 stub', (line, socket) => {
    lines.push(line);
    if (data) { if (line === '.') { data = false; socket.write('250 ok\r\n'); } return; }
    if (line === 'DATA') data = true;
    socket.write(line.startsWith('EHLO') ? '250 stub\r\n' : line === 'DATA' ? '354 go\r\n' : line === 'QUIT' ? '221 bye\r\n' : '250 ok\r\n');
  });
  vi.mocked(transportFactory.create).mockImplementationOnce((url: string) => nodemailer.createTransport(url));
  const app = { config: { ...s.config, smtpUrl: `smtp://127.0.0.1:${smtp.port}` }, log: s.ctx.log } as never;
  expect(await sendMail(app, { to: 'x@example.org', subject: 'Hällo', text: 'Line <1>\n.\nEnd' })).toBe(true);
  smtp.close();
  const all = lines.join('\n');
  expect(all).toMatch(/RCPT TO:<x@example.org>/);
  expect(all).toMatch(/Auto-Submitted: auto-generated/);
  expect(all).toMatch(/multipart\/alternative/);
});

it('deleting an account removes everything of this feature', async () => {
  const eve = await Client.register(s.app, 'Eve');
  await useDevice(s.app, eve.token, `${hub.url}/eve`);
  await eve.api('POST', '/feeds');
  await eve.api('POST', '/webhooks', { url: hub.url, events: ['task.added'] });
  await eve.do('settings_update', { morning_overview: '08:00' });
  await eve.task('x');
  expect((await eve.api('DELETE', '/auth/account', { password: PASSWORD })).status).toBe(204);
  await s.settle();
  for (const table of ['delivery', 'schedule', 'push_device', 'webhook', 'feed', 'calendar', 'mail_address', 'known_login']) {
    expect(s.ctx.db.all(`SELECT * FROM ${table} WHERE user_id = ?`, eve.id), table).toEqual([]);
  }
});
