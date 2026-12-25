import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { COMMANDS } from '@dumpit/shared';
import { ROUTES } from '../src/app.ts';
import { call, Client, PASSWORD, startServer } from './helpers.ts';

let app: FastifyInstance;
let stop: () => Promise<void>;
let ann: Client;
let eve: Client;
/** Ids of Ann's objects by resource. */
const ids: Record<string, string> = {};
/** Part of every text of Ann, must never show up in an answer to Eve. */
const SECRET = 'TOPSECRET';
let routes: { method: string; path: string; config: { public?: boolean; admin?: boolean } }[];

beforeAll(async () => {
  ({ app, stop } = await startServer());
  await Client.register(app, 'admin');
  ann = await Client.register(app, SECRET);
  eve = await Client.register(app, 'Eve');

  // Reads the route table from the source of truth, so a new route is tested without being listed here.
  routes = [];
  const recorder = Object.fromEntries(['get', 'post', 'patch', 'put', 'delete'].map((method) => [method, (path: string, options: object) =>
    routes.push({ method: method.toUpperCase(), path, config: (typeof options === 'object' && (options as { config?: object }).config) || {} })]));
  for (const register of ROUTES) register({ ...recorder, ctx: app.ctx } as never);

  ids.workspaces = randomUUID();
  await ann.do('workspace_add', { id: ids.workspaces, name: SECRET });
  await ann.do('project_add', { id: randomUUID(), name: SECRET, workspace_id: ids.workspaces });
  ids.projects = await ann.project(SECRET);
  ids.sections = randomUUID();
  await ann.do('section_add', { id: ids.sections, project_id: ids.projects, name: SECRET });
  ids.tasks = await ann.task(SECRET, { section_id: ids.sections, labels: [SECRET], due: { date: '2026-12-25T10:00:00', timezone: null, string: '25 dec 10:00', lang: 'en', is_recurring: false } });
  await ann.do('task_complete', { id: await ann.task(SECRET, { project_id: ids.projects }) });
  await ann.do('task_complete', { id: await ann.task(SECRET, { parent_id: ids.tasks }) });
  for (const [path, type, args] of [
    ['comments', 'comment', { task_id: ids.tasks, content: SECRET }], ['labels', 'label', { name: SECRET }], ['filters', 'filter', { name: SECRET, query: 'p1' }],
    ['reminders', 'reminder', { task_id: ids.tasks, type: 'relative', minute_offset: 5 }],
  ] as const) {
    ids[path] = randomUUID();
    await ann.do(`${type}_add`, { id: ids[path], ...args });
  }
  ids.invitations = (await ann.api('POST', `/projects/${ids.projects}/invite`, { emails: ['somebody@example.org'] })).body.results[0].id;
  ids.sessions = (await ann.api('GET', '/auth/sessions')).body.results[0].id;
  ids.tokens = (await ann.api('POST', '/auth/tokens', { name: SECRET, scope: 'write' })).body.id;
});
afterAll(() => stop());

const url = (path: string) => path
  .replace(/^\/(?:auth\/)?(\w+)\/:id/, (match, area: string) => match.replace(':id', ids[area] ?? ann.id))
  .replace(':invitation_id', ids.invitations!).replace(':token', 'x'.repeat(40)).replace(':id', ann.id);
/** Where an empty body would already fail for other reasons. */
const PAYLOADS: Record<string, object> = {
  '/tasks/:id/move': { project_id: 'EVE_INBOX' }, '/sections/:id/move': { project_id: 'EVE_INBOX' }, '/tasks/:id/duplicate': { new_ids: {} },
  '/projects/:id/invite': { emails: ['eve@example.org'] }, '/workspaces/:id/invite': { emails: ['eve@example.org'] },
  '/invitations/:id/preview': { secret: 'nope' }, '/invitations/:id/accept': { secret: 'nope' }, '/invitations/:id/reject': { secret: 'nope' },
};
const snapshot = async () => {
  const client = ann.device();
  await client.sync();
  return [...client.data].sort(([a], [b]) => (a < b ? -1 : 1));
};

it('only the listed routes work without login', async () => {
  expect(routes.filter((r) => r.config.public).map((r) => `${r.method} ${r.path}`).sort()).toEqual([
    'GET /health', 'GET /info', 'GET /public/:token', 'POST /auth/email/confirm', 'POST /auth/forgot', 'POST /auth/login', 'POST /auth/register', 'POST /auth/reset', 'POST /invitations/:id/preview',
  ]);
  for (const r of routes) if (!r.config.public) expect((await call(app, null, r.method, url(r.path))).status, `${r.method} ${r.path}`).toBe(401);
});

it('no route gives a stranger access', async () => {
  const before = await snapshot();
  expect(routes.length).toBeGreaterThan(70);
  for (const { method, path } of routes) {
    if (path === '/auth/logout') continue;
    const res = await call(app, eve.token, method, url(path), method === 'GET' ? undefined : JSON.parse(JSON.stringify(PAYLOADS[path] ?? {}).replace('EVE_INBOX', eve.inbox)));
    const name = `${method} ${path} -> ${res.status} ${JSON.stringify(res.body)}`;
    if (path.includes(':')) expect([403, 404], name).toContain(res.status);
    expect(res.status, name).toBeLessThan(500);
    expect(name).not.toContain(SECRET);
    expect(name).not.toContain(ann.email);
  }
  for (const path of ['/tasks/filter?query=all', '/tasks/filter?query=search:%20topsecret', '/search?q=topsecret&completed=true', '/completed',
    `/completed?project_id=${ids.projects}`, `/completed?task_id=${ids.tasks}`, `/completed?parent_id=${ids.tasks}`, `/tasks?project_id=${ids.projects}`, `/comments?task_id=${ids.tasks}`]) {
    const res = await eve.api('GET', path);
    expect(res.status, `${path} ${JSON.stringify(res.body)}`).toBe(200);
    expect(JSON.stringify(res.body), path).not.toContain(SECRET);
    // The same request must find something for Ann, otherwise this proves nothing.
    if (!path.startsWith('/completed?task_id')) expect(JSON.stringify((await ann.api('GET', path)).body), path).toContain(SECRET);
  }
  expect(await snapshot()).toEqual(before);
});

it('no command reaches foreign objects', async () => {
  const before = await snapshot();
  for (const type of COMMANDS) {
    const id = ids[`${type.split('_')[0]}s`] ?? ids.tasks;
    const variants: object[] = [
      { id }, { id, name: 'x' }, { id, content: 'x' }, { id, user_id: eve.id, role: 'admin' }, { id, user_id: ann.id }, { id, project_id: eve.inbox }, { id, new_ids: {} }, { id, emoji: '👍' },
      { items: [{ id, order_key: 'a1' }] }, { id: randomUUID(), project_id: ids.projects, name: 'x' }, { id: randomUUID(), task_id: ids.tasks, content: 'x' },
      { id: randomUUID(), workspace_id: ids.workspaces, name: 'x' }, { id: randomUUID(), workspace_id: ids.workspaces, name: 'x', query: 'p1' },
      { id: randomUUID(), workspace_id: ids.workspaces, name: 'x', csv: 'TYPE,CONTENT' }, { id: randomUUID(), task_id: ids.tasks, type: 'relative', minute_offset: 1 },
      { id: ids.projects, workspace_id: ids.workspaces }, { view: `project:${ids.projects}`, everyone: true, layout: 'board' },
    ];
    await eve.sync(...variants.map((args) => ({ type, args })));
    expect(JSON.stringify(eve.last), type).not.toContain(SECRET);
  }
  expect(await snapshot()).toEqual(before);
  expect(eve.last.users.map((u) => u.id)).toEqual([eve.id]);
});

it('a removed member loses REST access at once', async () => {
  const { body } = await ann.api('POST', `/projects/${ids.projects}/invite`, { emails: [eve.email], role: 'complete_only' });
  await eve.api('POST', `/invitations/${body.results[0].id}/accept`);
  expect((await eve.api('GET', `/tasks/${ids.tasks}`)).status).toBe(200);
  expect((await eve.api('PATCH', `/tasks/${ids.tasks}`, { content: 'x' })).status).toBe(403);
  expect((await eve.api('POST', `/projects/${ids.projects}/invite`, { emails: ['a@b.de'] })).status).toBe(403);
  // Private rows of other members stay private even inside a shared project.
  expect((await eve.api('GET', `/reminders?task_id=${ids.tasks}`)).body.results).toEqual([]);
  await ann.do('project_member_remove', { id: ids.projects, user_id: eve.id });
  expect((await eve.api('GET', `/tasks/${ids.tasks}`)).status).toBe(404);
  expect((await eve.api('DELETE', '/auth/account', { password: PASSWORD })).status).toBe(204);
});
