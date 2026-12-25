import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { buildApp } from '../src/app.ts';
import { createBackup, dailyBackup, restore } from '../src/features/content/backup.ts';
import { GALLERY } from '../src/features/content/gallery.ts';
import { writeZip, type ZipInput, ZipReader } from '../src/features/content/zip.ts';
import { PNG, raw, send } from './content-helpers.ts';
import { call, Client, PASSWORD, share, startServer } from './helpers.ts';

let server: Awaited<ReturnType<typeof startServer>>;
let ann: Client, bob: Client, eve: Client; // Ann is the server admin
beforeAll(async () => {
  server = await startServer();
  [ann, bob, eve] = [await Client.register(server.app, 'Ann'), await Client.register(server.app, 'Bob'), await Client.register(server.app, 'Eve')];
});
afterAll(() => server.stop());

const zip = async (...inputs: ZipInput[]) => {
  const chunks: Buffer[] = [];
  for await (const chunk of writeZip(inputs)) chunks.push(chunk);
  return Buffer.concat(chunks);
};
const unzip = (data: Buffer) => {
  const reader = new ZipReader(data, 1000);
  return Object.fromEntries(reader.entries.map((e) => [e.name, reader.read(e, 1e8).toString()]));
};
const CSV = `TYPE,CONTENT,DESCRIPTION,PRIORITY,INDENT,DATE,DATE_LANG
meta,view_style=board,About,,,,
task,Top @new,,1,1,tomorrow,en
task,Sub,,4,2,,
note,A comment,,,,,
,,,,,,
section,Part,,,,,
task,Weird,,4,1,no such date,en
`;

test('ZIP: round trip and hostile archives', async () => {
  const data = await zip({ name: 'ä.txt', data: 'hällo' }, { name: 'empty', data: '' }, { name: 'big', data: 'x'.repeat(200_000) });
  expect(unzip(data)).toEqual({ 'ä.txt': 'hällo', empty: '', big: 'x'.repeat(200_000) });
  const reader = new ZipReader(data, 3);
  expect(() => reader.read(reader.entries[2]!, 1000)).toThrow('too large');
  expect(() => new ZipReader(data, 2)).toThrow('more than 2');
  // An entry that claims to be small
  const lying = Buffer.from(data);
  lying.writeUInt32LE(10, data.lastIndexOf('PK\x01\x02') + 24);
  const liar = new ZipReader(lying, 3);
  expect(() => liar.read(liar.entries[2]!, 1000)).toThrow('damaged');
  for (let cut = 0; cut < data.length; cut += 37) expect(() => { const r = new ZipReader(data.subarray(0, cut), 9); r.entries.forEach((e) => r.read(e, 1e6)); }).toThrow();
  for (let i = data.lastIndexOf('PK\x05\x06') - 200; i < data.length; i++) { // no other kind of error, whatever is broken
    const broken = Buffer.from(data);
    broken[i]! ^= 0xff;
    try { const r = new ZipReader(broken, 9); r.entries.forEach((e) => r.read(e, 1e6)); } catch (error) { expect((error as { code: string }).code, String(error)).toBe('invalid'); }
  }
});

test('CSV into a project and out again', async () => {
  const project_id = await ann.project('Übung/1');
  await ann.task('old', { project_id });
  const res = await send(ann, `/projects/${project_id}/import`, `\uFEFF${CSV}`, 'a.csv');
  expect(res.body).toMatchObject({ tasks: 3, sections: 1, comments: 1, problem_count: 1, problems: [{ line: 8 }] });
  await ann.sync();
  const tasks = ann.all('task').filter((t) => t.project_id === project_id).sort((a, b) => (a.order_key < b.order_key ? -1 : 1));
  expect(tasks.filter((t) => !t.parent_id && !t.section_id).map((t) => t.content)).toEqual(['old', 'Top']);
  expect(ann.all('label').map((l) => l.name)).toContain('new');

  const out = await raw(ann, 'GET', `/projects/${project_id}/export?relative_dates=true`);
  expect(out.headers['content-disposition']).toContain("filename*=UTF-8''%C3%9Cbung_1.csv");
  expect(out.text).toContain('Top @new');
  expect(out.text).toContain('tomorrow');

  for (const [data, status] of [['nonsense', 400], ['TYPE,CONTENT\ntask,"x', 400], [Buffer.alloc(5 * 1024 * 1024 + 1, 97), 400], [`TYPE,CONTENT\n${'task,x\n'.repeat(10_001)}`, 400]] as const) {
    expect((await send(ann, `/projects/${project_id}/import`, data as string)).status).toBe(status);
  }
  await ann.sync();
  expect(ann.all('task').filter((t) => t.project_id === project_id)).toHaveLength(4);

  expect((await send(eve, `/projects/${project_id}/import`, CSV)).status).toBe(404);
  expect((await raw(eve, 'GET', `/projects/${project_id}/export`)).status).toBe(404);
  await share(ann, project_id, bob, 'edit_only');
  expect((await send(bob, `/projects/${project_id}/import`, CSV)).status).toBe(403);
  expect((await raw(bob, 'GET', `/projects/${project_id}/export`)).status).toBe(200);
});

test('a large import stays quick', async () => {
  const project_id = await eve.project();
  const start = Date.now();
  expect((await send(eve, `/projects/${project_id}/import`, `TYPE,CONTENT,DATE\n${'task,x @a,tomorrow\n'.repeat(3000)}`)).body.tasks).toBe(3000);
  expect(Date.now() - start).toBeLessThan(10_000);
}, 20_000);

test('Todoist: ZIP with a report, single CSV', async () => {
  const data = await zip({ name: 'Work [123].csv', data: CSV }, { name: '../../Inbox [1].csv', data: CSV }, { name: 'broken.csv', data: 'x' }, { name: 'readme.txt', data: '' }, { name: 'huge.csv', data: 'a'.repeat(6 * 1024 * 1024) });
  const res = await send(eve, '/import/todoist', data, 'backup.zip', 'application/zip');
  expect(res.status, res.text).toBe(200);
  expect(res.body.projects).toMatchObject([{ name: 'Work', tasks: 3, error: null }, { name: 'Inbox', project_id: eve.inbox }, { name: 'broken', project_id: null }]);
  expect(res.body.projects[2].error).toContain('TYPE');
  expect(res.body.skipped.map((s: { file: string }) => s.file)).toEqual(['readme.txt', 'huge.csv']);
  await eve.sync();
  const work = res.body.projects[0].project_id;
  expect(eve.get('project', work)).toMatchObject({ name: 'Work', description: 'About' });
  expect(eve.get('view_options', `project:${work}:default`).layout).toBe('board');

  expect((await send(eve, '/import/todoist', CSV, 'Garden.csv')).body.projects).toMatchObject([{ name: 'Garden', tasks: 3 }]);
  expect((await send(eve, '/import/todoist', 'PK damaged', 'x.zip')).status).toBe(400);
  // Hostile ones: a name for which a pattern needs seconds, and more labels than anybody has.
  const started = performance.now();
  await send(eve, '/import/todoist', await zip({ name: `${' '.repeat(60_000)}x.csv`, data: 'x' }), 'x.zip');
  expect(performance.now() - started).toBeLessThan(1000);
  const labels = Array.from({ length: 11 }, (_, row) => `task,x ${Array.from({ length: 100 }, (_, i) => `@l${row}-${i}`).join(' ')}`);
  expect((await send(eve, '/import/todoist', ['TYPE,CONTENT', ...labels].join('\n'), 'x.csv')).body.projects).toMatchObject([{ project_id: null, error: expect.stringContaining('labels') }]);
  expect((await call(server.app, null, 'POST', '/import/todoist', {})).status).toBe(401);
});

test('every gallery template works in both languages', async () => {
  const user = await Client.register(server.app, 'Gallery');
  const projects = GALLERY.filter((g) => g.projects.length === 1).length;
  expect([projects >= 12, GALLERY.length - projects]).toEqual([true, 3]);
  for (const lang of ['de', 'en']) {
    for (const item of (await user.api('GET', `/templates/gallery?lang=${lang}`)).body.results) {
      const res = await user.api('POST', '/templates/use', { gallery_id: item.id, lang });
      expect(res.status, JSON.stringify(res.body)).toBe(201);
      for (const p of res.body.projects) expect([item.id, lang, p.problems]).toEqual([item.id, lang, []]);
    }
  }
  for (const { en, de } of GALLERY.flatMap((g) => g.projects)) {
    const shape = (text: string) => text.split('\n').map((l) => /^(\s*[#>]?)/.exec(l)![1] + (l.match(/ \| | @/g) ?? []).join());
    expect(shape(de.tasks)).toEqual(shape(en.tasks));
  }
  await user.sync();
  expect(user.all('filter').length).toBe(14);
  // The dates were understood
  expect(user.all('task').find((t) => t.content === 'Besprechung abhalten').due).toMatchObject({ is_recurring: true, lang: 'de' });
  expect((await user.api('GET', '/templates/gallery?lang=fr')).status).toBe(400);
});

test('save a project as a template and use it', async () => {
  const team = randomUUID();
  await ann.do('workspace_add', { id: team, name: 'Team' });
  await ann.do('workspace_update', { id: team, invite_token: 't'.repeat(40) });
  await bob.api('POST', '/workspaces/join', { token: 't'.repeat(40) });
  const project_id = await ann.project('Source', { workspace_id: team, color: 'red', icon: 'star', description: 'D' });
  await ann.task('Task', { project_id, assignee_id: ann.id });

  const personal = (await ann.api('POST', `/projects/${project_id}/template`, { name: 'Mine', about: 'x' })).body;
  expect(personal).toMatchObject({ name: 'Mine', color: 'red', icon: 'star', project_description: 'D', workspace_id: null });
  expect(personal.csv).not.toContain(ann.id);
  const shared = (await ann.api('POST', `/projects/${project_id}/template`, { name: 'Ours', workspace_id: team })).body;
  expect(shared.csv).toContain(ann.id);

  const use = (client: Client, body: object) => client.api('POST', '/templates/use', body);
  expect((await use(ann, { template_id: personal.id, name: 'New' })).body.projects[0]).toMatchObject({ tasks: 1, problems: [] });
  await ann.sync();
  expect(ann.all('project').find((p) => p.name === 'New')).toMatchObject({ icon: 'star' });
  expect((await use(ann, { template_id: shared.id, workspace_id: team })).status).toBe(201);
  await ann.sync();
  expect(ann.all('task').filter((t) => t.content === 'Task' && t.assignee_id === ann.id)).toHaveLength(2);
  expect((await use(ann, { template_id: shared.id })).status).toBe(400);
  // Editing keeps people who are assigned, without telling them about new tasks.
  await ann.do('template_update', { id: shared.id, csv: shared.csv.replace(ann.id, bob.id) });
  const editing = (await ann.api('POST', `/templates/${shared.id}/edit`)).body;
  expect(editing.problems).toEqual([]);
  expect((await ann.api('PUT', `/projects/${editing.project_id}/template`)).status).toBe(204);
  await ann.sync();
  expect(ann.get('template', shared.id).csv).toContain(bob.id);
  await bob.sync();
  expect(bob.all('notification').filter((n) => n.type === 'item_assigned')).toEqual([]);
  expect((await use(bob, { template_id: shared.id, workspace_id: team })).status).toBe(201);
  expect((await use(bob, { template_id: personal.id })).status).toBe(404);
  expect((await use(eve, { template_id: shared.id, workspace_id: team })).status).toBe(404);
  expect((await use(eve, { gallery_id: 'trip', workspace_id: team })).status).toBe(404);
  expect((await use(eve, { gallery_id: 'trip', project_id })).status).toBe(404);
  expect((await use(eve, { gallery_id: '__proto__' })).status).toBe(404);
  expect((await use(eve, {})).status).toBe(400);
  expect((await use(eve, { gallery_id: 'trip', project_id: eve.inbox })).body.projects[0].tasks).toBeGreaterThan(5);
  expect((await eve.api('POST', `/projects/${project_id}/template`, { name: 'x' })).status).toBe(404);
});

test('edit the content of a template as a project', async () => {
  const id = randomUUID();
  await ann.do('template_add', { id, name: 'Trip', icon: 'star', color: 'red', csv: 'TYPE,CONTENT,INDENT,DATE,DATE_LANG\ntask,Pack,1,in 3 days,en\ntask,Old,1,,\n' });
  expect((await bob.api('POST', `/templates/${id}/edit`)).status).toBe(404);
  const { project_id, tasks } = (await ann.api('POST', `/templates/${id}/edit`)).body;
  expect(tasks).toBe(2);
  await ann.sync();
  expect(ann.get('project', project_id)).toMatchObject({ name: 'Trip', icon: 'star', color: 'red', template_id: id, access: 'restricted' });
  const old = ann.all('task').find((t) => t.project_id === project_id && t.content === 'Old');
  await ann.do('task_delete', { id: old.id });
  await ann.do('section_add', { id: randomUUID(), project_id, name: 'Before' });
  await ann.do('project_update', { id: project_id, icon: 'flag', name: 'Journey' });
  // As if the editing had started two days ago
  const { store } = server.app.ctx;
  const row = store.get('project', project_id)!;
  store.put('project', { ...row, created_at: new Date(Date.parse(row.created_at) - 2 * 864e5).toISOString() });

  expect((await ann.api('PUT', `/projects/${project_id}/template`)).status).toBe(204);
  await ann.sync();
  expect(ann.get('project', project_id)).toBeUndefined();
  const saved = ann.get('template', id);
  expect(saved).toMatchObject({ name: 'Journey', icon: 'flag', color: 'red' });
  expect(saved.csv).toContain('in 5 days');
  expect(saved.csv).toContain('section,Before');
  expect(saved.csv).not.toContain('Old');
  // Without the template nothing is saved, and the project stays.
  const again = (await ann.api('POST', `/templates/${id}/edit`)).body.project_id;
  await ann.do('template_delete', { id });
  expect((await ann.api('PUT', `/projects/${again}/template`)).status).toBe(404);
  await ann.sync();
  expect(ann.get('project', again)).toBeDefined();
  expect((await ann.api('PUT', `/projects/${ann.inbox}/template`)).status).toBe(404);
});

test('a template of another team gets no names', async () => {
  const [here, there, template, project_id] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  for (const id of [here, there]) await ann.do('workspace_add', { id, name: 'W' });
  await ann.do('template_add', { id: template, name: 'T', csv: 'TYPE,CONTENT\n', workspace_id: there });
  await ann.do('project_add', { id: project_id, name: 'P', workspace_id: here, template_id: template });
  await ann.task('Assigned', { project_id, assignee_id: ann.id });
  expect((await ann.api('PUT', `/projects/${project_id}/template`)).status).toBe(204);
  await ann.sync();
  expect(ann.get('template', template).csv).toContain('Assigned');
  expect(ann.get('template', template).csv).not.toContain(ann.id);
});

test('export of all own data', async () => {
  await bob.task('Bob only', { description: 'private' });
  const res = await raw(bob, 'GET', '/export');
  expect(res.headers['content-type']).toBe('application/zip');
  const content = unzip(res.bytes);
  const data = JSON.parse(content['data.json']!);
  expect(data.entities.task.some((t: { content: string }) => t.content === 'Bob only')).toBe(true);
  expect(data.activity.length).toBeGreaterThan(0);
  expect(content['projects/Inbox.csv']).toContain('Bob only');
  const other = unzip((await raw(eve, 'GET', '/export')).bytes)['data.json']!;
  expect(other).not.toContain('Bob only');
  expect(res.bytes.toString('latin1') + content['data.json']).not.toMatch(/scrypt|totp|password/);
  expect((await call(server.app, null, 'GET', '/export')).status).toBe(401);
});

test('backup, download and restore', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dumpit-restore-'));
  const { ctx } = server.app;
  rmSync(join(server.config.dataDir, 'backups'), { recursive: true, force: true }); // the job at the start may have made one
  try {
    const { body: file } = await send(ann, '/files', PNG, 'p.png');
    await ann.do('comment_add', { id: randomUUID(), project_id: ann.inbox, content: '', file });
    const id = await ann.task('before backup');
    for (const [method, path] of [['GET', '/backups'], ['POST', '/backups']] as const) expect((await bob.api(method, path)).status).toBe(403);
    const made = await ann.api('POST', '/backups');
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await ann.api('GET', '/backups')).body.results).toEqual([made.body]);
    const path = `/backups/${made.body.id}`;
    expect((await raw(bob, 'GET', path)).status).toBe(403);
    expect((await raw(bob, 'GET', `${path}/token`)).status).toBe(403);
    expect((await raw(null, 'GET', path, {}, server.app)).status).toBe(401);
    expect((await raw(ann, 'GET', '/backups/..')).status).toBe(404);
    expect((await raw(ann, 'GET', '/backups/..%2Ffiles')).status).toBe(404);
    const { token } = (await raw(ann, 'GET', `${path}/token`)).body;
    const download = await raw(null, 'GET', `${path}?token=${token}`, {}, server.app);
    expect(download.status).toBe(200);
    const archive = join(dir, 'b.zip');
    writeFileSync(archive, download.bytes);

    await ann.do('task_delete', { id });
    await expect(restore(server.config.dataDir, archive, false)).rejects.toThrow('--force');
    await expect(restore(server.config.dataDir, archive, true)).rejects.toThrow('still running');

    // On a new server
    const fresh = join(dir, 'data');
    mkdirSync(fresh);
    expect(await restore(fresh, archive, false)).toBe('Restored. Everybody has to log in again.');
    const app = buildApp({ ...server.config, dataDir: fresh });
    await app.ready();
    expect((await raw(ann, 'GET', '/me', {}, app)).status).toBe(401); // could have been revoked after the backup
    const { token: fresh_token } = (await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { email: ann.email, password: PASSWORD } })).json();
    const again = new Client(app, fresh_token, ann.id, ann.email);
    again.sync_token = ann.sync_token;
    await again.sync();
    expect(again.last.full_sync).toBe(true); // the old token must not hide what the backup does not know
    expect(again.get('task', id).content).toBe('before backup');
    expect((await raw(again, 'GET', `/files/${file.id}`)).bytes.equals(PNG)).toBe(true);
    await app.close();

    // Over existing data, from a folder
    writeFileSync(join(fresh, 'files', 'marker'), 'old');
    expect(await restore(fresh, join(server.config.dataDir, 'backups', made.body.id), true)).toContain('before-restore-');
    const old = readdirSync(fresh).find((n) => n.startsWith('before-restore-'))!;
    expect(existsSync(join(fresh, old, 'dumpit.db'))).toBe(true);
    expect(readFileSync(join(fresh, old, 'files', 'marker'), 'utf8')).toBe('old');
    expect(readdirSync(join(fresh, 'files'))).toEqual([file.id]);

    // Hostile or broken archives change nothing
    const before = readFileSync(join(fresh, 'dumpit.db'));
    for (const inputs of [[{ name: 'files/../../evil', data: 'x' }], [{ name: 'dumpit.db', data: 'no database' }], [{ name: 'files/x', data: '' }], []] as ZipInput[][]) {
      writeFileSync(archive, await zip(...inputs));
      await expect(restore(fresh, archive, true)).rejects.toThrow();
    }
    expect(readFileSync(join(fresh, 'dumpit.db')).equals(before)).toBe(true);
    expect(readdirSync(fresh).filter((n) => n.endsWith('.part'))).toEqual([]);
    expect(existsSync(join(dir, 'evil'))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // Daily: only when something changed, 21 are kept
  const folder = join(server.config.dataDir, 'backups');
  const [newest] = readdirSync(folder);
  for (let day = 10; day < 32; day++) {
    const name = `2020-01-${day}T00-00-00-000Z`;
    cpSync(join(folder, newest!), join(folder, name), { recursive: true });
    writeFileSync(join(folder, name, 'backup.json'), JSON.stringify({ id: name, created_at: '2020-01-01T00:00:00.000Z', size: 1, files: 0 }));
  }
  await dailyBackup(ctx); // one of today exists
  expect(readdirSync(folder)).toHaveLength(23);
  rmSync(join(folder, newest!), { recursive: true });
  await dailyBackup(ctx);
  expect(readdirSync(folder)).toHaveLength(21);
  for (const name of readdirSync(folder)) if (!name.startsWith('2020')) rmSync(join(folder, name), { recursive: true });
  await dailyBackup(ctx); // nothing has changed since
  expect(readdirSync(folder)).toHaveLength(20);
  await createBackup(ctx);
  expect(readdirSync(folder)).toHaveLength(21);
});
