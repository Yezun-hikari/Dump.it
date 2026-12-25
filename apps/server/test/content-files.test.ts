import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { cleanFiles, readableFile } from '../src/features/content/files.ts';
import { PNG, raw, send } from './content-helpers.ts';
import { call, Client, share, startServer } from './helpers.ts';

let server: Awaited<ReturnType<typeof startServer>>;
let ann: Client, bob: Client, eve: Client;
beforeAll(async () => {
  server = await startServer({ maxUploadMb: 2 });
  [ann, bob, eve] = [await Client.register(server.app, 'Ann'), await Client.register(server.app, 'Bob'), await Client.register(server.app, 'Eve')];
});
afterAll(() => server.stop());
const files = () => { try { return readdirSync(join(server.config.dataDir, 'files')); } catch { return []; } };
const upload = async (client: Client, data: Buffer | string = 'hello', name = 'a.txt', mime = 'text/plain') => {
  const res = await send(client, '/files', data, name, mime);
  expect(res.status, res.text).toBe(201);
  return res.body as { id: string; name: string; size: number; mime: string };
};

test('a file follows the access to its comment and the server decides about its data', async () => {
  const project_id = await ann.project();
  await share(ann, project_id, bob);
  const file = await upload(ann, '0123456789', '../../evil "q"\u202E.html', 'text/html');
  expect(file).toMatchObject({ size: 10, mime: 'text/html' });
  expect(file.name).not.toMatch(/[/\\\u202e]/);
  expect((await raw(bob, 'GET', `/files/${file.id}`)).status).toBe(404); // not attached yet
  expect((await bob.sync({ type: 'comment_add', args: { id: randomUUID(), project_id, content: '', file } })).results).toMatchObject({});
  expect(Object.values(bob.last.results)[0]).toMatchObject({ ok: false, code: 'not_found' });

  const id = randomUUID();
  await ann.do('comment_add', { id, project_id, content: '', file: { id: file.id, name: 'x.png', size: 1, mime: 'image/png', duration_s: 3 } });
  expect(ann.get('comment', id).file).toEqual({ ...file, duration_s: 3 });

  const got = await raw(bob, 'GET', `/files/${file.id}`);
  expect(got).toMatchObject({ status: 200, text: '0123456789' });
  expect(got.headers).toMatchObject({ 'content-type': 'application/octet-stream', 'x-content-type-options': 'nosniff', 'accept-ranges': 'bytes', 'content-length': '10' });
  expect(got.headers['content-disposition']).toMatch(/^attachment; filename="[^"]*"; filename\*=UTF-8''\S+$/);
  expect(got.headers['content-security-policy']).toContain('sandbox');

  for (const [range, status, text] of [['bytes=2-4', 206, '234'], ['bytes=7-', 206, '789'], ['bytes=-2', 206, '89'], ['bytes=5-999', 206, '56789'], ['bytes=10-', 416, ''], ['bytes=4-2', 416, ''], ['lines=1', 200, '0123456789']] as const) {
    const part = await raw(bob, 'GET', `/files/${file.id}`, { headers: { range } });
    expect([range, part.status, part.text]).toEqual([range, status, text]);
  }
  expect((await raw(bob, 'GET', `/files/${file.id}`, { headers: { range: 'bytes=2-4' } })).headers['content-range']).toBe('bytes 2-4/10');
  expect((await raw(bob, 'HEAD', `/files/${file.id}`)).headers['content-length']).toBe('10');

  // Signed links
  const { token } = (await raw(bob, 'GET', `/files/${file.id}/token`)).body;
  const open = (t: string, name = file.id) => raw(null, 'GET', `/files/${name}?token=${encodeURIComponent(t)}`, {}, server.app);
  expect((await open(token)).text).toBe('0123456789');
  const other = await upload(ann);
  const [expires, user, mac] = token.split('.');
  for (const [t, name] of [[token, other.id], [`${Number(expires) + 1}.${user}.${mac}`, file.id], [`${expires}.${ann.id}.${mac}`, file.id], [`1.${user}.${mac}`, file.id], ['x', file.id]] as const) {
    expect((await open(t, name)).status).toBe(401);
  }
  expect((await raw(null, 'GET', `/files/${file.id}`, {}, server.app)).status).toBe(401);
  expect((await raw(eve, 'GET', `/files/${file.id}`)).status).toBe(404);
  expect((await raw(eve, 'GET', `/files/${file.id}/token`)).status).toBe(404);
  expect((await raw(eve, 'GET', `/files/..%2F..%2Fdumpit.db`)).status).toBe(404);

  // Whoever loses the project loses the file, even with a link.
  await ann.do('project_member_remove', { id: project_id, user_id: bob.id });
  expect((await open(token)).status).toBe(404);
});

test('only harmless types are shown directly', async () => {
  const show = async (name: string, mime: string, data: Buffer | string = 'x') => {
    const { id } = await upload(ann, data, name, mime);
    const res = await raw(ann, 'GET', `/files/${id}`);
    return [res.headers['content-type'], String(res.headers['content-disposition']).split(';')[0]];
  };
  expect(await show('a.png', 'text/html', PNG)).toEqual(['image/png', 'inline']);
  expect(await show('a.pdf', 'application/pdf')).toEqual(['application/pdf', 'inline']);
  expect(await show('a.webm', 'audio/webm; codecs=opus')).toEqual(['audio/webm', 'inline']);
  for (const mime of ['image/svg+xml', 'text/html', 'application/xhtml+xml', 'video/x+xml', 'image/png']) expect(await show('a', mime)).toEqual(['application/octet-stream', 'attachment']);
});

test('refused uploads leave nothing behind', async () => {
  const before = files().length;
  const big = await send(ann, '/files', Buffer.alloc(2 * 1024 * 1024 + 1), 'big.bin');
  expect(big).toMatchObject({ status: 400, body: { error: { code: 'limit' } } });
  expect((await send(ann, '/me/avatar', '<svg onload=alert(1)>', 'a.png', 'image/png', 'PUT')).status).toBe(400);
  expect((await ann.api('POST', '/files', { a: 1 })).status).toBeGreaterThanOrEqual(400);
  expect((await raw(ann, 'POST', '/files', { headers: { 'content-type': 'multipart/form-data; boundary=q' }, payload: Buffer.from('--q\r\ncontent-disposition: form-data; name="f"; filename="f"\r\n\r\nabc') })).status).toBe(400);
  expect((await call(server.app, null, 'POST', '/files', {})).status).toBe(401);
  expect(files().length).toBe(before);
  expect((await send(ann, '/files', Buffer.alloc(2 * 1024 * 1024), 'fits.bin')).body.size).toBe(2 * 1024 * 1024);
});

test('avatar and logo', async () => {
  const project_id = await ann.project();
  await share(ann, project_id, bob);
  const set = await send(ann, '/me/avatar', PNG, 'me.png', 'image/png', 'PUT');
  const id = set.body.avatar_file_id;
  expect((await raw(bob, 'GET', `/files/${id}`)).bytes.equals(PNG)).toBe(true);
  expect((await raw(eve, 'GET', `/files/${id}`)).status).toBe(404);
  expect((await raw(ann, 'DELETE', '/me/avatar')).body.avatar_file_id).toBe(null);
  expect((await raw(bob, 'GET', `/files/${id}`)).status).toBe(404);

  const team = randomUUID();
  await ann.do('workspace_add', { id: team, name: 'Team' });
  expect((await send(eve, `/workspaces/${team}/logo`, PNG, 'l.png', 'image/png', 'PUT')).status).toBe(404);
  const logo = await send(ann, `/workspaces/${team}/logo`, PNG, 'l.png', 'image/png', 'PUT');
  expect(logo.body.logo_file_id).toMatch(/-/);
  const text = await upload(ann);
  await ann.sync({ type: 'workspace_update', args: { id: team, logo_file_id: text.id } });
  expect(Object.values(ann.last.results)[0]).toMatchObject({ code: 'not_found' });
  await ann.sync({ type: 'workspace_update', args: { id: team, logo_file_id: { a: 1 } } });
  expect(Object.values(ann.last.results)[0]).toMatchObject({ ok: false });
});

test('a public link opens only files of comments that it shows', async () => {
  const token = 'p'.repeat(40);
  const project_id = await ann.project('Public', { access: 'public', public_token: token });
  const task_id = await ann.task('t', { project_id });
  const file = await upload(ann, 'shown', 's.txt');
  await ann.do('comment_add', { id: randomUUID(), task_id, content: 'c', file });
  const open = (id: string, t = token) => raw(null, 'GET', `/public/${t}/files/${id}`, {}, server.app);
  expect((await raw(null, 'GET', `/public/${token}`, {}, server.app)).body.tasks[0].comments[0].file.id).toBe(file.id);
  expect((await open(file.id)).text).toBe('shown');
  expect((await open((await upload(ann)).id)).status).toBe(404);
  expect((await open(file.id, 'q'.repeat(40))).status).toBe(404);
  await ann.do('task_complete', { id: task_id });
  expect((await open(file.id)).status).toBe(404);
});

test('unused files go after a day', async () => {
  const { app } = server;
  const project_id = await ann.project();
  const [used, unused] = [await upload(ann), await upload(ann)];
  const comment = randomUUID();
  await ann.do('comment_add', { id: comment, project_id, content: '', file: used });
  const rest = join(server.config.dataDir, 'files', 'x.part');
  writeFileSync(rest, 'x');
  utimesSync(rest, 1, 1);
  app.ctx.db.run(`UPDATE file SET unused_since = '2020-01-01' WHERE id IN (?, ?)`, used.id, unused.id);
  await cleanFiles(app.ctx);
  expect(files()).toContain(used.id);
  expect(files()).not.toContain(unused.id);
  expect(existsSync(rest)).toBe(false);
  await ann.do('comment_delete', { id: comment });
  await cleanFiles(app.ctx); // the day starts now
  expect(readableFile(app.ctx, ann.id, used.id)).toBeDefined();
});
