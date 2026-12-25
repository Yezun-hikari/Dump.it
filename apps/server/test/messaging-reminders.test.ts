import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { Client } from './helpers.ts';
import { CHANGED_SQL } from '../src/features/messaging/schedule.ts';
import { httpStub, pass, setTime, startMessaging, useDevice } from './messaging-helpers.ts';

// Berlin is UTC+2 in summer. The clock stands still until setTime().
let s: Awaited<ReturnType<typeof startMessaging>>;
let hub: Awaited<ReturnType<typeof httpStub>>;
let ann: Client;
beforeAll(async () => {
  setTime('2026-06-01T08:00:00.000Z');
  hub = await httpStub();
  s = await startMessaging();
});
afterAll(async () => { vi.useRealTimers(); await s.stop(); hub.close(); });
beforeEach(async () => {
  setTime('2026-06-01T08:00:00.000Z');
  ann = await Client.register(s.app, 'Ann');
  s.verify(ann.id);
  await useDevice(s.app, ann.token, `${hub.url}/${ann.id}`);
  hub.requests.length = s.mails.length = 0;
});

const due = (date: string, string = '', extra = {}) => ({ date, string, lang: 'en', timezone: null, is_recurring: Boolean(string), ...extra });
const sent = () => hub.requests.filter((r) => r.path === `/${ann.id}`).map((r) => JSON.parse(r.body.toString()));
/** Titles sent at this moment. */
const at = async (iso: string) => {
  setTime(iso);
  const before = sent().length;
  await s.settle();
  return sent().slice(before).map((m) => m.title);
};
const remind = async (task_id: string, extra: object) => { const id = randomUUID(); await ann.do('reminder_add', { id, task_id, ...extra }); return id; };

it('fires automatic and relative reminders once, with the tag of the clients, by push and mail', async () => {
  await ann.do('settings_update', { reminder_channels: { push: true, desktop: true, email: true } });
  const task = await ann.task('* **Call** [Bob](https://x.example)', { due: due('2026-06-01T12:00:00') });
  const id = await remind(task, { type: 'relative', minute_offset: 30 });
  expect(await at('2026-06-01T09:29:59.000Z')).toEqual([]);
  expect(await at('2026-06-01T09:30:00.000Z')).toEqual(['Call Bob']);
  expect(sent()[0]).toMatchObject({ tag: `reminder:${id}:${Date.parse('2026-06-01T09:30:00Z')}`, route: `/?task=${task}` });
  expect(s.mails.map((m) => m.subject)).toEqual(['Reminder: Call Bob']);
  await ann.do('task_update', { id: task, description: 'changed right after' });
  expect(await at('2026-06-01T09:31:00.000Z')).toEqual([]);
  expect(await at('2026-06-01T10:00:00.000Z')).toEqual(['Call Bob']);
  await ann.sync();
  expect(ann.get('reminder', id).fired_at).toBe('2026-06-01T09:30:00.000Z');
});

it('is silent for completed, deleted, postponed and archived tasks and for times that were over from the start', async () => {
  const p = await ann.project('Old');
  const tasks = [];
  for (const name of ['done', 'gone', 'later']) tasks.push(await ann.task(name, { due: due('2026-06-01T12:00:00') }));
  await ann.task('archived', { project_id: p, due: due('2026-06-01T12:00:00') });
  await remind(await ann.task('over', { due: due('2026-06-01T10:10:00') }), { type: 'relative', minute_offset: 30 });
  await ann.do('task_complete', { id: tasks[0], due_date: '2026-06-01T12:00:00' });
  await ann.do('task_delete', { id: tasks[1] });
  await ann.do('task_update', { id: tasks[2], due: due('2026-06-01T13:00:00') });
  await ann.do('project_archive', { id: p });
  expect(await at('2026-06-01T08:10:00.000Z')).toEqual(['over']); // the automatic one at the time itself
  expect(await at('2026-06-01T10:00:00.000Z')).toEqual([]);
  expect(await at('2026-06-01T11:00:00.000Z')).toEqual(['later']);
});

it('relative reminders come back with each occurrence, absolute ones do not', async () => {
  const task = await ann.task('Water', { due: due('2026-06-01T12:00:00', 'every day 12:00') });
  await remind(task, { type: 'absolute', due: due('2026-06-01T11:00:00') });
  expect(await at('2026-06-01T09:00:00.000Z')).toEqual(['Water']);
  expect(await at('2026-06-01T10:00:00.000Z')).toEqual(['Water']);
  expect(await at('2026-06-02T10:00:00.000Z')).toEqual([]); // not completed yet
  await ann.do('task_complete', { id: task, due_date: '2026-06-01T12:00:00' });
  await ann.sync();
  expect(ann.get('task', task).due.date).toBe('2026-06-03T12:00:00');
  expect(await at('2026-06-03T09:00:00.000Z')).toEqual([]);
  expect(await at('2026-06-03T10:00:00.000Z')).toEqual(['Water']);
});

it('own rules follow the wall clock over the change to winter time and to another zone', async () => {
  setTime('2026-10-24T05:00:00.000Z');
  ann = await Client.register(s.app, 'Ann'); // sessions end after 90 days
  await useDevice(s.app, ann.token, `${hub.url}/${ann.id}`);
  const task = await ann.task('Pills');
  await remind(task, { type: 'absolute', due: due('2026-10-24T08:00:00', 'every day 8:00') });
  expect(await at('2026-10-24T06:00:00.000Z')).toEqual(['Pills']);
  expect(await at('2026-10-25T06:00:00.000Z')).toEqual([]);
  expect(await at('2026-10-25T07:00:00.000Z')).toEqual(['Pills']);
  await ann.do('settings_update', { timezone: 'America/New_York' });
  expect(await at('2026-10-26T07:00:00.000Z')).toEqual([]);
  expect(await at('2026-10-26T12:00:00.000Z')).toEqual(['Pills']);
});

it('after a break: recent ones late, old ones not, no pile of repetitions', async () => {
  const task = await ann.task('Often');
  await remind(task, { type: 'absolute', due: due('2026-06-01T10:05:00', 'every 5 minutes') });
  await ann.task('Recent', { due: due('2026-06-01T11:40:00') });
  await ann.task('Old', { due: due('2026-06-01T11:00:00') });
  await s.settle();
  expect((await at('2026-06-01T10:00:00.000Z')).sort()).toEqual(['Recent']);
  expect(await at('2026-06-01T10:05:00.000Z')).toEqual(['Often']);
  expect(await at('2026-06-01T10:06:00.000Z')).toEqual([]);
});

it('keeps its plan on disk and does not repeat anything after a restart', async () => {
  await ann.task('Before', { due: due('2026-06-01T11:00:00') });
  await ann.task('After', { due: due('2026-06-01T12:00:00') });
  expect(await at('2026-06-01T09:00:00.000Z')).toEqual(['Before']);
  s.ctx.db.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const dataDir = mkdtempSync(join(tmpdir(), 'dumpit-copy-'));
  cpSync(s.config.dataDir, dataDir, { recursive: true });
  const second = await startMessaging({ dataDir });
  try {
    const before = sent().length;
    pass(30);
    await second.settle();
    expect(sent().length).toBe(before);
    setTime('2026-06-01T10:00:00.000Z');
    await second.settle();
    expect(sent().slice(before).map((m) => m.title)).toEqual(['After']);
  } finally {
    await second.stop();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

it('uses an index and only looks at changed rows', () => {
  const plan = (sql: string) => s.ctx.db.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`).map((r) => r.detail).join();
  expect(plan('SELECT * FROM schedule WHERE at <= 5 ORDER BY at')).toContain('schedule_at');
  expect(plan(CHANGED_SQL.replace('?', '5'))).toContain('entity_rev');
});

it('morning, evening and digest at the local time, once a day', async () => {
  await ann.do('settings_update', { morning_overview: '08:00', evening_review: '20:00', daily_digest: true, lang: 'de', auto_reminder: null });
  await ann.task('Überfällig <i>', { due: due('2026-05-30') });
  await ann.task('Heute', { due: due('2026-06-02T14:00:00') });
  await ann.task('Frist', { deadline: { date: '2026-06-02', lang: 'de' } });
  await ann.task('Morgen', { due: due('2026-06-03') });
  await ann.do('task_complete', { id: await ann.task('Fertig'), due_date: null });
  expect(await at('2026-06-01T18:00:00.000Z')).toEqual(['Dein Tagesrückblick']);
  expect(sent().at(-1)).toMatchObject({ body: '1 erledigt, 1 Aufgabe noch offen: Überfällig <i>', tag: 'evening:2026-06-01' });
  await at('2026-06-02T05:00:00.000Z');
  expect(s.mails).toHaveLength(1);
  expect(s.mails[0]).toMatchObject({ subject: 'Dein Tag: 3 Aufgaben' });
  expect(s.mails[0]!.text).toMatch(/Überfällig \(1\)\n- Überfällig <i>.*\n\nHeute \(2\)\n- Heute \(.*\)\n- Frist\n\nGestern erledigt: 1/);
  expect(s.mails[0]!.html).not.toContain('<i>');
  expect(await at('2026-06-02T06:00:00.000Z')).toEqual(['Dein Tag']);
  expect(sent().at(-1).body).toBe('3 Aufgaben für heute: Überfällig <i>, Heute, Frist');
  expect(await at('2026-06-02T06:30:00.000Z')).toEqual([]);
});

it('the timer fires without help', async () => {
  vi.useRealTimers();
  const real = await Client.register(s.app, 'Real');
  await useDevice(s.app, real.token, `${hub.url}/real`);
  const task = await real.task('Soon');
  await real.do('reminder_add', { id: randomUUID(), task_id: task, type: 'absolute', due: { ...due(new Date(Date.now() + 1200).toISOString()), timezone: 'Europe/Berlin' } });
  await vi.waitFor(() => expect(hub.requests.some((r) => r.path === '/real')).toBe(true), { timeout: 4000 });
});
