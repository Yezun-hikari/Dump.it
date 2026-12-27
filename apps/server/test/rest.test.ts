import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Client, secretOf, share, startServer } from './helpers.ts';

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
const idsOf = (rows: { id: string }[]) => rows.map((r) => r.id);

describe('resources', () => {
  it('creates, reads, changes, completes and deletes a task', async () => {
    const created = await ann.api('POST', '/tasks', { content: 'Water plants', due_string: 'tomorrow', due_lang: 'en', labels: ['home'] });
    expect(created).toMatchObject({ status: 201, body: { content: 'Water plants', due: { is_recurring: false }, project_id: ann.inbox } });
    const { id } = created.body;
    expect((await ann.api('PATCH', `/tasks/${id}`, { priority: 2, due_string: '' })).body).toMatchObject({ priority: 2, due: null });
    expect((await ann.api('PATCH', `/tasks/${id}`, { color: 'red' })).status).toBe(400);
    expect((await ann.api('POST', '/tasks', { content: 'x', due_string: 'blargh' })).status).toBe(400);
    expect((await ann.api('POST', '/tasks', { content: 'x', project_id: randomUUID() })).status).toBe(404);
    expect((await ann.api('GET', '/tasks?label=home')).body.results).toHaveLength(1);
    const project = await ann.project('Target');
    expect((await ann.api('POST', `/tasks/${id}/move`, { project_id: project })).body.project_id).toBe(project);
    expect((await ann.api('POST', `/tasks/${id}/complete`)).body.checked).toBe(true);
    expect((await ann.api('GET', `/tasks?project_id=${project}`)).body.results).toEqual([]);
    expect((await ann.api('GET', `/completed?project_id=${project}`)).body).toMatchObject({ completions: [{ task_id: id }], tasks: [{ id }], next_cursor: null });
    expect((await ann.api('POST', `/tasks/${id}/uncomplete`)).body.checked).toBe(false);
    expect((await ann.api('DELETE', `/tasks/${id}`)).status).toBe(204);
    expect((await ann.api('GET', `/tasks/${id}`)).status).toBe(404);
    expect((await ann.api('DELETE', `/tasks/${id}`)).status).toBe(404);
  });
  it('lists the completed sub-tasks of a task on every level', async () => {
    const parent = await ann.task('Parent');
    const child = await ann.task('Child', { parent_id: parent });
    const grandchild = await ann.task('Grandchild', { parent_id: child });
    const other = await ann.task('Other');
    for (const id of [grandchild, other]) await ann.do('task_complete', { id });
    const done = async (id: string) => (await ann.api('GET', `/completed?parent_id=${id}`)).body.tasks.map((x: { id: string }) => x.id);
    expect(await done(parent)).toEqual([grandchild]);
    await ann.do('task_complete', { id: child });
    expect((await done(parent)).sort()).toEqual([child, grandchild].sort());
    expect(await done(child)).toEqual([grandchild]);
    expect(await done(other)).toEqual([]);
  });
  it('finds the completed sub-tasks of a large task quickly', async () => {
    const top = await ann.task('Top');
    const child = await ann.task('Child', { parent_id: top });
    await ann.do('task_complete', { id: child });
    const { ctx } = app;
    const row = ctx.store.get('task', child)!;
    ctx.transaction(() => { for (let i = 0; i < 4000; i++) ctx.store.put('task', { ...row, id: `many-${i}`, parent_id: top }); });
    const start = performance.now();
    expect((await ann.api('GET', `/completed?parent_id=${top}`)).body.completions).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(3000); // was 15 seconds
    ctx.transaction(() => { for (let i = 0; i < 4000; i++) ctx.store.remove('task', `many-${i}`); });
  });
  it('works for the other resources', async () => {
    const project = (await ann.api('POST', '/projects', { name: 'P' })).body.id;
    const section = (await ann.api('POST', '/sections', { project_id: project, name: 'S' })).body.id;
    const task = (await ann.api('POST', '/tasks', { section_id: section, content: 'T', due_string: 'tomorrow 10:00', due_lang: 'en' })).body.id;
    for (const [path, args, change] of [
      ['labels', { name: 'rest' }, { color: 'red' }], ['comments', { task_id: task, content: 'c' }, { content: 'd' }], ['filters', { name: 'f', query: 'p1' }, { query: 'p2' }],
      ['reminders', { task_id: task, type: 'relative', minute_offset: 5 }, { minute_offset: 10 }],
    ] as const) {
      const { status, body } = await ann.api('POST', `/${path}`, args);
      expect(status, path).toBe(201);
      expect((await ann.api('PATCH', `/${path}/${body.id}`, change)).body, path).toMatchObject(change);
      expect(idsOf((await ann.api('GET', `/${path}`)).body.results), path).toContain(body.id);
      expect((await ann.api('DELETE', `/${path}/${body.id}`)).status, path).toBe(204);
    }
    expect((await ann.api('POST', `/sections/${section}/archive`)).body.is_archived).toBe(true);
    expect((await ann.api('POST', `/projects/${project}/archive`)).body.is_archived).toBe(true);
  });
  it('pages through lists without gaps', async () => {
    const user = await Client.register(app, 'Pager');
    const seven = () => Array.from({ length: 7 }, (_, i) => ({ type: 'task_add', args: { id: randomUUID(), content: `t${i}` } }));
    await user.sync(...seven());
    await user.sync(...user.all('task').map((t) => ({ type: 'task_complete', at: '2026-05-05T05:05:05.000Z', args: { id: t.id } })));
    await user.sync(...seven());
    for (const [path, key] of [['/tasks', 'results'], ['/completed', 'completions']] as const) {
      const seen = new Set<string>();
      let cursor: string | null = '';
      let pages = 0;
      do {
        const { body }: { body: any } = await user.api('GET', `${path}?limit=3&cursor=${cursor}`);
        for (const row of body[key]) seen.add(row.id);
        cursor = body.next_cursor;
        pages++;
      } while (cursor);
      expect([path, seen.size, pages]).toEqual([path, 7, 3]);
    }
    for (const bad of ['limit=0', 'limit=201', 'limit=x', 'cursor=x', 'limit=1&limit=2']) expect((await user.api('GET', `/tasks?${bad}`)).status, bad).toBe(400);
  });
  it('understands quick add', async () => {
    const project = await ann.project('Garden');
    const section = randomUUID();
    await ann.do('section_add', { id: section, project_id: project, name: 'Lawn' });
    await share(ann, project, bob);
    const { status, body } = await ann.api('POST', '/tasks/quick', { text: 'Mow it #Garden /Lawn p2 @outside +Bob tomorrow 10:00 for 45min !30mb // short', lang: 'en' });
    expect(status, JSON.stringify(body)).toBe(201);
    expect(body).toMatchObject({
      content: 'Mow it', project_id: project, section_id: section, priority: 2, labels: ['outside'], assignee_id: bob.id, description: 'short',
      due: { is_recurring: false }, duration: { amount: 45, unit: 'minute' },
    });
    await ann.sync();
    expect(ann.all('label').map((l) => l.name)).toContain('outside');
    expect(ann.all('reminder').filter((r) => r.task_id === body.id).map((r) => r.minute_offset).sort()).toEqual([0, 30]);
    expect((await ann.api('POST', '/tasks/quick', { text: 'Plain' })).body).toMatchObject({ project_id: ann.inbox, priority: 4, due: null });
    expect((await ann.api('POST', '/tasks/quick', { text: '  ' })).status).toBe(400);
  });
  it('filters and searches', async () => {
    const id = await ann.task('Öl wechseln', { priority: 1 });
    const { lists } = (await ann.api('GET', '/tasks/filter?query=p1,p4&lang=en')).body;
    expect(lists).toHaveLength(2);
    expect(idsOf(lists[0].tasks)).toEqual([id]);
    expect((await ann.api('GET', '/tasks/filter?query=%26%26&lang=en')).status).toBe(400);
    const search = async (q: string, more = '') => idsOf((await ann.api('GET', `/search?q=${encodeURIComponent(q)}${more}`)).body.tasks);
    expect(await search('öL')).toEqual([id]);
    expect(await search('%')).toEqual([]);
    await ann.do('task_complete', { id });
    expect(await search('öl')).toEqual([]);
    expect(await search('öl', '&completed=true')).toEqual([id]);
  });
});

describe('sharing', () => {
  it('shows the inviter only while the invitation is open', async () => {
    const eve = await Client.register(app, 'Eve');
    const names = async () => { await eve.sync(); return eve.last.users.map((u) => u.name); };
    const { id } = (await ann.api('POST', `/projects/${await ann.project('Trip')}/invite`, { emails: [eve.email] })).body.results[0];
    expect(await names()).toEqual(expect.arrayContaining(['Ann', 'Eve']));
    expect((await eve.api('POST', `/invitations/${id}/reject`)).status).toBe(200);
    expect(await names()).toEqual(['Eve']);
  });
  it('invites, tells both sides, and never says whether an account exists', async () => {
    const project = await ann.project('Trip');
    const { results } = (await ann.api('POST', `/projects/${project}/invite`, { emails: [bob.email, 'nobody@example.org'] })).body;
    expect(Object.keys(results[0])).toEqual(Object.keys(results[1]));
    const invited = async () => { await bob.sync(); return bob.all('notification').filter((n) => n.invitation?.id === results[0].id); };
    expect(await invited()).toMatchObject([{ type: 'share_invitation_sent', text: 'Trip', is_unread: true, invitation: { state: 'invited' } }]);
    // Again: new link, same invitation, no second notification.
    const again = (await ann.api('POST', `/projects/${project}/invite`, { emails: [bob.email.toUpperCase()] })).body.results[0];
    expect(again.id).toBe(results[0].id);
    expect(await invited()).toHaveLength(1);
    const preview = (link: string) => app.inject({ method: 'POST', url: `/api/v1/invitations/${again.id}/preview`, payload: { secret: secretOf(link) } });
    expect((await preview(results[0].link)).statusCode).toBe(404);
    expect((await preview(again.link)).json()).toMatchObject({ type: 'project', name: 'Trip', inviter_name: 'Ann' });

    expect((await bob.api('POST', `/invitations/${again.id}/reject`)).status).toBe(200);
    expect((await bob.api('POST', `/invitations/${again.id}/accept`)).status).toBe(404);
    expect(await invited()).toMatchObject([{ is_unread: false, invitation: { state: 'rejected' } }]);
    await share(ann, project, bob);
    await ann.sync();
    expect(ann.all('notification').filter((n) => n.project_id === project).map((n) => n.type).sort()).toEqual(['share_invitation_accepted', 'share_invitation_rejected']);
    expect((await ann.api('POST', `/projects/${project}/invite`, { emails: [bob.email] })).body.results).toEqual([{ email: bob.email, state: 'member' }]);
    const open = (await ann.api('GET', `/projects/${project}/invitations`)).body.results;
    expect(open.map((i: { email: string }) => i.email)).toEqual(['nobody@example.org']);
    expect((await ann.api('DELETE', `/projects/${project}/invitations/${open[0].id}`)).status).toBe(204);
    expect((await ann.api('POST', `/projects/${ann.inbox}/invite`, { emails: [bob.email] })).status).toBe(400);
  });
  it('accepts automatically only if the user wants it and knows the inviter', async () => {
    const [carl, dora] = [await Client.register(app, 'Carl'), await Client.register(app, 'Dora')];
    await dora.do('settings_update', { auto_accept_invites: true });
    await share(carl, await carl.project('First'), dora);
    const state = async (owner: Client) => (await owner.api('POST', `/projects/${await owner.project('Next')}/invite`, { emails: [dora.email] })).body.results[0].state;
    expect(await state(carl)).toBe('accepted');
    expect(await state(ann)).toBe('invited');
  });
  it('a member of a team cannot get a link for the invitation of an admin', async () => {
    const team = randomUUID();
    await ann.do('workspace_add', { id: team, name: 'Crew' });
    const invite = (from: Client, email: string, role?: string) => from.api('POST', `/workspaces/${team}/invite`, { emails: [email], role });
    const { results: [inv] } = (await invite(ann, bob.email)).body;
    await bob.api('POST', `/invitations/${inv.id}/accept`);
    expect((await invite(ann, 'chief@example.org', 'admin')).status).toBe(200);
    expect((await invite(bob, 'chief@example.org')).status).toBe(403);
    expect((await invite(bob, 'new@example.org')).body.results).toMatchObject([{ role: 'member' }]);
    expect((await invite(ann, 'chief@example.org')).body.results).toMatchObject([{ role: 'admin' }]);
  });
  it('whoever left, was removed or lost rights cannot come back with an invitation', async () => {
    const [cleo, eve] = [await Client.register(app, 'Cleo'), await Client.register(app, 'Eve')];
    const [team, inTeam] = [randomUUID(), randomUUID()];
    const token = 'k'.repeat(40);
    const own = await ann.project('Shared');
    await ann.do('workspace_add', { id: team, name: 'Crew' });
    await ann.do('project_add', { id: inTeam, name: 'Plan', workspace_id: team });
    await ann.do('workspace_update', { id: team, invite_token: token });
    expect((await cleo.api('POST', '/workspaces/join', { token })).status).toBe(200);
    const invite = async (from: Client, path: string, role: string, email = eve.email) => (await from.api('POST', `${path}/invite`, { emails: [email], role })).body.results[0];
    const accept = async (inv: { id: string; link: string }) => (await eve.api('POST', `/invitations/${inv.id}/accept`, { secret: secretOf(inv.link) })).status;
    const notified = async () => { await eve.sync(); return eve.all('notification').filter((n) => n.invitation?.state === 'invited').length; };

    // No longer admin: the invitation of an admin goes, the one of a member stays.
    await ann.do('workspace_member_update', { id: team, user_id: cleo.id, role: 'admin' });
    const chief = await invite(cleo, `/workspaces/${team}`, 'admin');
    const member = await invite(cleo, `/workspaces/${team}`, 'member', 'later@example.org');
    await ann.do('workspace_member_update', { id: team, user_id: cleo.id, role: 'member' });
    expect(await accept(chief)).toBe(404);
    expect((await ann.api('GET', `/workspaces/${team}/invitations`)).body.results).toMatchObject([{ id: member.id }]);

    // Removed from the team: also the invitations into its projects, and one of somebody else whose link was renewed.
    await ann.do('workspace_member_update', { id: team, user_id: cleo.id, role: 'admin' });
    await invite(ann, `/workspaces/${team}`, 'member');
    await cleo.api('POST', `/projects/${inTeam}/join`);
    const links = [await invite(cleo, `/workspaces/${team}`, 'member'), await invite(cleo, `/projects/${inTeam}`, 'read_write')];
    const kept = await invite(ann, `/projects/${inTeam}`, 'read_write', 'kept@example.org');
    expect(await notified()).toBe(2);
    await ann.do('workspace_member_remove', { id: team, user_id: cleo.id });
    for (const link of links) expect(await accept(link)).toBe(404);
    expect(await notified()).toBe(0);
    expect((await cleo.api('POST', '/workspaces/join', { token })).status).toBe(404);
    expect((await ann.api('GET', `/projects/${inTeam}/invitations`)).body.results).toMatchObject([{ id: kept.id }]);

    // Personal projects
    for (const leave of [() => ann.do('project_member_remove', { id: own, user_id: cleo.id }), () => cleo.do('project_leave', { id: own })]) {
      await share(ann, own, cleo);
      await ann.do('project_member_update', { id: own, user_id: cleo.id, role: 'admin' });
      const link = await invite(cleo, `/projects/${own}`, 'read_write');
      await leave();
      expect(await accept(link)).toBe(404);
    }
  });
  it('invites into a team, lists its projects and people', async () => {
    const [team, open, secret] = [randomUUID(), randomUUID(), randomUUID()];
    await ann.do('workspace_add', { id: team, name: 'Crew' });
    await ann.do('project_add', { id: open, name: 'Open', workspace_id: team, access: 'team' });
    await ann.do('project_add', { id: secret, name: 'Secret', workspace_id: team, access: 'restricted' });
    await ann.task('Late', { project_id: open, assignee_id: ann.id, due: { date: '2020-01-01', timezone: null, string: '2020-01-01', lang: 'en', is_recurring: false } });
    await ann.task('* Only a heading', { project_id: open, assignee_id: ann.id });
    const { results: [inv] } = (await ann.api('POST', `/workspaces/${team}/invite`, { emails: [bob.email] })).body;
    expect((await bob.api('GET', `/projects/${open}/preview`)).status).toBe(404);
    expect((await bob.api('POST', `/invitations/${inv.id}/accept`)).body).toEqual({ project_id: null, workspace_id: team });
    expect((await bob.api('GET', `/workspaces/${team}/projects`)).body.results).toMatchObject([{ id: open, role: null, open: 1, completed: 0 }]);
    expect((await ann.api('GET', `/workspaces/${team}/projects`)).body.results).toHaveLength(2);
    const people = async (c: Client) => (await c.api('GET', `/workspaces/${team}/people`)).body.results.find((p: { user: { id: string } }) => p.user.id === ann.id);
    expect(await people(ann)).toMatchObject({ role: 'admin', assigned: 1, overdue: 1 });
    expect(await people(bob)).toMatchObject({ assigned: 1, overdue: null });
    expect((await bob.api('GET', `/workspaces/${team}/insights`)).body.results).toMatchObject([{ project_id: open, progress: 0, health: 'critical' }]);
    expect((await bob.api('GET', `/projects/${open}/insights`)).body).toMatchObject({ open: 1, at_risk: [{ content: 'Late' }], assigned: [{ user_id: ann.id, open: 1 }] });
    expect((await bob.api('GET', `/projects/${open}/preview`)).body.tasks).toHaveLength(2);
    expect((await bob.api('GET', `/projects/${secret}/preview`)).status).toBe(404);
    expect((await bob.api('POST', `/workspaces/${team}/invite`, { emails: ['x@example.org'], role: 'admin' })).status).toBe(403);
    expect((await bob.api('POST', `/projects/${open}/join`)).body.id).toBe(open);
  });
  it('shows public projects without login and without personal data', async () => {
    const token = 'p'.repeat(40);
    const project = await ann.project('Recipes');
    await share(ann, project, bob);
    await ann.task('Bread', { project_id: project, assignee_id: ann.id });
    const get = () => app.inject(`/api/v1/public/${token}`);
    expect((await get()).statusCode).toBe(404);
    await ann.do('project_update', { id: project, access: 'public', public_token: token });
    expect((await get()).json()).toMatchObject({ project: { name: 'Recipes' }, tasks: [{ content: 'Bread', assignee: 'Ann' }] });
    for (const secret of [ann.id, ann.email]) expect((await get()).body).not.toContain(secret);
    await ann.do('project_update', { id: project, hide_collaborator_details: true });
    expect((await get()).json().tasks[0].assignee).toBe(null);
    await ann.api('PATCH', '/admin/settings', { public_projects: false });
    expect((await get()).statusCode).toBe(404);
    expect((await ann.api('PATCH', `/projects/${project}`, { access: 'public', public_token: token })).status).toBe(403);
  });
  it('refuses files the user does not own', async () => {
    const file = { id: randomUUID(), name: 'x.pdf', size: 1, mime: 'application/pdf' };
    expect((await ann.api('POST', '/comments', { task_id: await ann.task('With file'), content: 'c', file })).status).toBe(404);
  });
});

it('keeps name and status', async () => {
  const status = { emoji: '🎧', message: 'Focus', ends_at: null, pause_notifications: true, pause_karma: false };
  expect((await ann.api('PATCH', '/me', { name: 'Anna', status })).body).toMatchObject({ name: 'Anna', status });
  expect((await ann.api('PATCH', '/me', { status: { ...status, emoji: '', message: '' } })).status).toBe(400);
  expect((await ann.api('PATCH', '/me', { status: { ...status, ends_at: '2020-01-01T00:00:00Z' } })).status).toBe(400);
  expect((await ann.api('PATCH', '/me', { status: null })).body.status).toBe(null);
});

it('serves the web app with a strict policy, and JSON errors below /api', async () => {
  const webDist = mkdtempSync(join(tmpdir(), 'dumpit-web-'));
  mkdirSync(join(webDist, 'assets'));
  writeFileSync(join(webDist, 'index.html'), '<title>Dump.it</title>');
  writeFileSync(join(webDist, 'assets', 'app-1.js'), '1');
  const server = await startServer({ webDist, publicUrl: 'https://todo.example.org' });
  const get = (url: string) => server.app.inject(url);
  for (const url of ['/', '/app/today?x=1', '/index.html']) {
    const res = await get(url);
    expect([url, res.statusCode, res.body]).toEqual([url, 200, '<title>Dump.it</title>']);
    expect(res.headers['content-security-policy']).toContain("script-src 'self';");
    expect(res.headers['content-security-policy']).toContain("img-src 'self' data: blob: https://github.com https://*.githubusercontent.com https://github.githubassets.com;");
    expect(res.headers).toMatchObject({ 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
    expect(res.headers['strict-transport-security']).toBeDefined();
  }
  expect((await get('/assets/app-1.js')).headers['cache-control']).toContain('immutable');
  expect((await get('/assets/old.js')).statusCode).toBe(404);
  expect((await get('/api/v1/nothing')).json()).toEqual({ error: { code: 'not_found', message: 'Not found' } });
  expect((await get('/api/v1/health')).json()).toEqual({ ok: true });
  expect((await server.app.inject({ method: 'POST', url: '/api/v1/auth/login', headers: { 'content-type': 'application/json' }, payload: '{' })).statusCode).toBe(400);
  const preflight = await server.app.inject({
    method: 'OPTIONS', url: '/api/v1/sync', headers: { origin: 'capacitor://localhost', 'access-control-request-method': 'POST', 'access-control-request-headers': 'authorization' },
  });
  expect(preflight.headers).toMatchObject({ 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization' });
  await server.stop();
  rmSync(webDist, { recursive: true });
});
