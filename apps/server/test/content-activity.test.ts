import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { addDays, toLocal, weekStart } from '@dumpit/shared';
import { karmaDaily } from '../src/features/content/productivity.ts';
import { raw } from './content-helpers.ts';
import { call, Client, share, startServer } from './helpers.ts';

let server: Awaited<ReturnType<typeof startServer>>;
let ann: Client, bob: Client, eve: Client;
beforeAll(async () => {
  server = await startServer();
  [ann, bob, eve] = [await Client.register(server.app, 'Ann'), await Client.register(server.app, 'Bob'), await Client.register(server.app, 'Eve')];
});
afterAll(() => server.stop());

const log = async (client: Client, query = '') => (await client.api('GET', `/activity?${query}`)).body.results as any[];
const today = () => toLocal(new Date().toISOString(), 'Europe/Berlin').slice(0, 10);
const allDay = (date: string) => ({ date, timezone: null, string: date, lang: 'en', is_recurring: false });

test('the log keeps snapshots and is only visible inside the project', async () => {
  const project_id = await ann.project('Alpha *1*');
  const id = await ann.task('First', { project_id });
  await ann.do('task_update', { id, content: 'Second', priority: 1 });
  await ann.do('task_update', { id, labels: ['x'] }); // not logged
  await ann.do('comment_add', { id: randomUUID(), task_id: id, content: 'Hi' });
  await ann.do('task_complete', { id });
  await share(ann, project_id, bob);

  const entries = await log(bob, `project_id=${project_id}`);
  expect(entries.map((e) => [e.event, e.name])).toEqual([['task.completed', 'Second'], ['comment.added', 'Hi'], ['task.updated', 'Second'], ['task.added', 'First'], ['project.added', 'Alpha *1*']]);
  expect(entries[2]).toMatchObject({ changes: { content: ['First', 'Second'] }, user_name: 'Ann', client: 'web', task_id: id, project_name: 'Alpha *1*' });
  expect(entries[0].priority).toBe(1);
  expect(await log(eve, `project_id=${project_id}`)).toEqual([]);
  expect((await raw(eve, 'GET', `/activity/export?project_id=${project_id}`)).text).toContain('No entries');

  const events = async (query: string, client = ann) => (await log(client, `project_id=${project_id}&${query}`)).map((e) => e.event);
  expect(await events('event=comment,task.completed')).toEqual(['task.completed', 'comment.added']);
  expect(await events('event=!task,project')).toEqual(['comment.added']);
  expect(await events(`task_id=${id}&event=!task.updated`)).toEqual(['task.completed', 'comment.added', 'task.added']);
  expect(await events(`user_id=!${ann.id}`)).toEqual([]);
  expect(await events('client=api')).toEqual([]);
  expect(await events('workspace_id=x')).toEqual([]);
  expect(await events('workspace_id=!x&event=project')).toEqual(['project.added']);
  expect(await events('preset=my_completed')).toEqual(['task.completed']);
  expect(await events('preset=my_completed', bob)).toEqual([]);
  expect(await events('preset=recently_completed', bob)).toEqual(['task.completed']);
  expect(await events('preset=my_favorites')).toEqual([]);
  await ann.do('project_pref_update', { id: project_id, is_favorite: true });
  expect((await events('preset=my_favorites')).length).toBe(5);
  const middle = entries[2].at;
  expect(await events(`from=${middle}`)).toEqual(['task.completed', 'comment.added', 'task.updated']);
  expect(await events(`to=${middle}`)).toEqual(['task.added', 'project.added']);
  for (const bad of ['event=x', 'from=x', 'preset=toString', 'cursor=x', 'limit=0', 'event=a&event=b']) expect((await ann.api('GET', `/activity?${bad}`)).status, bad).toBe(400);

  const first = (await ann.api('GET', `/activity?project_id=${project_id}&limit=3`)).body;
  const second = (await ann.api('GET', `/activity?project_id=${project_id}&limit=3&cursor=${first.next_cursor}`)).body;
  expect([...first.results, ...second.results].map((e) => e.id)).toEqual((await log(ann, `project_id=${project_id}`)).map((e) => e.id));
  expect(second.next_cursor).toBe(null);

  const file = await raw(ann, 'GET', `/activity/export?project_id=${project_id}&event=task`);
  expect(file.headers['content-type']).toContain('text/markdown');
  expect(file.text).toMatch(/^# Activity\n\n## .+\n\n- \d\d:\d\d \*\*Ann\*\*: Task completed: Second \(Alpha \\\*1\\\*\)\n/);
  expect(file.text.match(/^- /gm)!.length).toBe(3);

  await ann.do('project_delete', { id: project_id });
  expect(await log(bob, `project_id=${project_id}`)).toMatchObject([{ event: 'project.deleted', name: 'Alpha *1*' }]);
  expect(await log(bob, `project_id=${project_id}`)).not.toHaveProperty('0.member_ids');
  expect(await log(eve, 'event=project.deleted')).toEqual([]);
  expect((await call(server.app, null, 'GET', '/activity')).status).toBe(401);
});

const stats = async (client: Client) => (await client.api('GET', '/productivity')).body;

test('points, goals and streaks; undoing gives everything back', async () => {
  const zoe = await Client.register(server.app, 'Zoe');
  await zoe.do('settings_update', { daily_goal: 2, weekly_goal: 3 });
  expect(await stats(zoe)).toMatchObject({ enabled: true, completed_total: 0, karma: { points: 50, level: 'beginner', level_next: 500, trend: 'steady' }, daily: { goal: 2, done: 0 } });
  const project_id = await zoe.project('Z', { color: 'red' });
  const a = await zoe.task('a', { project_id });
  const b = await zoe.task('b', { project_id, labels: ['x'] });
  const late = await zoe.task('late', { project_id, due: allDay(addDays(today(), -3)) });
  const added = 50 + 3 + 1; // three tasks, one with a label
  expect((await stats(zoe)).karma.points).toBe(added);
  await zoe.do('task_complete', { id: a });
  await zoe.do('task_complete', { id: b });
  expect(await stats(zoe)).toMatchObject({
    karma: { points: added + 6 + 10, trend: 'up' }, completed_total: 2, weekly: { done: 2 },
    daily: { done: 2, streaks: { current: { count: 1, start: today() } } },
  });
  await zoe.do('task_complete', { id: late });
  const full = await stats(zoe);
  expect(full.karma.points).toBe(added + 6 + 10 + 1 + 25);
  expect(full.weekly.streaks.current.count).toBe(1);
  expect(full.daily.bars).toHaveLength(7);
  expect(full.daily.bars[6]).toEqual({ from: today(), to: today(), total: 3, projects: [{ project_id, count: 3, name: 'Z', color: 'red' }] });
  expect(full.weekly.bars).toHaveLength(4);

  await zoe.do('task_uncomplete', { id: late });
  expect((await stats(zoe)).weekly.streaks.current.count).toBe(0);
  for (let i = 0; i < 3; i++) {
    await zoe.do('task_uncomplete', { id: a });
    await zoe.do('task_complete', { id: a });
  }
  await zoe.do('task_uncomplete', { id: a });
  await zoe.do('task_uncomplete', { id: b });
  expect(await stats(zoe)).toMatchObject({ karma: { points: added }, completed_total: 0, daily: { done: 0, streaks: { current: { count: 0 } } } });

  // Lowering a goal alone changes nothing, the next completion does.
  await zoe.do('task_complete', { id: a });
  await zoe.do('settings_update', { daily_goal: 1 });
  expect((await stats(zoe)).daily.streaks.current.count).toBe(0);
  await zoe.do('task_complete', { id: b });
  expect((await stats(zoe)).daily.streaks.current.count).toBe(1);

  expect((await zoe.api('POST', '/productivity/reset')).status).toBe(204);
  expect(await stats(zoe)).toMatchObject({ karma: { points: 50 }, completed_total: 2, daily: { streaks: { longest: { count: 0 } } } });
  await zoe.do('task_uncomplete', { id: a });
  expect((await stats(zoe)).karma.points).toBe(50);
});

test('recurring tasks: the undone occurrence does not count', async () => {
  const id = await eve.task('daily', { due: { date: today(), timezone: null, string: 'every day', lang: 'en', is_recurring: true } });
  const before = (await stats(eve)).karma.points;
  const uuid = randomUUID();
  await eve.sync({ uuid, type: 'task_complete', args: { id } });
  expect((await stats(eve)).karma.points).toBe(before + 3);
  await eve.do('restore_occurrence', { id, completion_id: `${uuid}:${id}` });
  expect(await stats(eve)).toMatchObject({ karma: { points: before }, completed_total: 0 });
});

test('pause and switched off: counted but without points', async () => {
  const max = await Client.register(server.app, 'Max');
  await max.api('PATCH', '/me', { status: { emoji: '🏝', message: '', ends_at: null, pause_notifications: false, pause_karma: true } });
  await max.do('task_complete', { id: await max.task('a') });
  expect(await stats(max)).toMatchObject({ paused: true, completed_total: 1, karma: { points: 50 } });
  await max.api('PATCH', '/me', { status: null });
  await max.do('settings_update', { karma_enabled: false });
  await max.do('task_complete', { id: await max.task('b') });
  expect(await stats(max)).toMatchObject({ paused: false, enabled: false, completed_total: 2, karma: { points: 50 } });

  // A pause that ended while the server was off covers the days up to its end.
  const { db } = server.app.ctx;
  db.run('DELETE FROM karma_pause WHERE user_id = ?', max.id);
  db.run('INSERT INTO karma_pause VALUES (?, ?, ?, 1)', max.id, addDays(today(), -9), addDays(today(), -8));
  db.run('UPDATE user SET status = ? WHERE id = ?', JSON.stringify({ emoji: 'x', message: '', ends_at: `${addDays(today(), -2)}T12:00:00.000Z`, pause_notifications: false, pause_karma: true }), max.id);
  for (const day of [-10, -1]) db.run(`INSERT INTO goal_met VALUES (?, 'day', ?, 5)`, max.id, addDays(today(), day));
  expect((await stats(max)).daily.streaks.current.count).toBe(2);
});

test('long overdue tasks cost points once a day, a new level is announced once', async () => {
  const { ctx } = server.app;
  const kim = await Client.register(server.app, 'Kim');
  for (const days of [-5, -6, -4]) await kim.task('late', { due: allDay(addDays(today(), days)) });
  const { points } = (await stats(kim)).karma;
  ctx.db.run('UPDATE karma SET checked_day = ? WHERE user_id = ?', addDays(today(), -1), kim.id);
  karmaDaily(ctx);
  karmaDaily(ctx);
  expect((await stats(kim)).karma.points).toBe(points - 2);

  ctx.db.run('UPDATE karma SET points = 499 WHERE user_id = ?', kim.id);
  const id = await kim.task('x');
  await kim.do('task_complete', { id });
  await kim.do('task_uncomplete', { id });
  await kim.do('task_complete', { id });
  await kim.sync();
  expect(kim.all('notification').filter((n) => n.type === 'karma_level')).toMatchObject([{ text: 'novice', is_unread: true }]);
});

test('nobody reads the history of a deleted project by using its id again', async () => {
  const id = await ann.project('Old');
  await share(ann, id, eve);
  await eve.do('project_leave', { id });
  await ann.task('after eve left', { project_id: id });
  await ann.do('project_delete', { id });
  const { results } = await eve.sync({ type: 'project_add', args: { id, name: 'Mine' } });
  expect(Object.values(results)).toMatchObject([{ ok: false, code: 'conflict' }]);
  expect(JSON.stringify(await log(eve, `project_id=${id}`))).not.toContain('after eve left');
});

test('deleting an account removes its statistics and private history', async () => {
  const tom = await Client.register(server.app, 'Tom');
  await tom.do('task_complete', { id: await tom.task('secret') });
  expect((await tom.api('DELETE', '/auth/account', { password: 'correct horse battery' })).status).toBe(204);
  const { db } = server.app.ctx;
  for (const table of ['activity', 'karma', 'karma_event', 'karma_day', 'goal_met']) expect(db.all(`SELECT * FROM ${table} WHERE user_id = ?`, tom.id), table).toEqual([]);
});

test('a completion sent late raises the points from its own day on', async () => {
  const lea = await Client.register(server.app, 'Lea');
  await lea.do('settings_update', { daily_goal: 1, weekly_goal: 0 });
  const id = await lea.task('offline');
  const before = await stats(lea);
  const at = new Date(Date.now() - 3 * 86_400_000).toISOString();
  await lea.sync({ type: 'task_complete', args: { id }, at });
  const { karma, daily } = await stats(lea);
  // Three days ago: the task and the daily goal. Today: only the added task.
  expect(karma.graph.map((d: any) => d.points)).toEqual([50, 50, 50, 63, 63, 63, 64]);
  expect(karma.graph[3].reasons).toEqual([{ reason: 'completed', points: 3 }, { reason: 'daily_goal', points: 10 }]);
  expect(karma.points).toBe(64);
  expect(daily.bars[3].total).toBe(1);
  await lea.do('task_uncomplete', { id });
  expect((await stats(lea)).karma).toEqual(before.karma);
});

test('a completion in the distant past starts no streak', async () => {
  const kim = await Client.register(server.app, 'Kim');
  await kim.do('settings_update', { daily_goal: 1, weekly_goal: 1 });
  await kim.do('task_complete', { id: await kim.task('old'), completed_at: '0001-01-02T12:00:00.000Z' });
  expect(await stats(kim)).toMatchObject({ completed_total: 1, daily: { repairable: false }, weekly: { repairable: false } });
});

test('the most recent broken streak can be restored once', async () => {
  const pia = await Client.register(server.app, 'Pia');
  await pia.do('settings_update', { days_off: [], daily_goal: 1, weekly_goal: 1 });
  const repair = async (kind = 'day') => (await pia.api('POST', '/productivity/repair-streak', { kind })).status;
  expect(await repair()).toBe(409);
  const { db } = server.app.ctx;
  for (const day of [-12, -9, -8, -3]) db.run(`INSERT INTO goal_met VALUES (?, 'day', ?, 1)`, pia.id, addDays(today(), day));
  for (const day of [-28, -7]) db.run(`INSERT INTO goal_met VALUES (?, 'week', ?, 1)`, pia.id, weekStart(addDays(today(), day), 1));
  expect((await stats(pia)).daily).toMatchObject({ repairable: true, streaks: { current: { count: 0 }, last: { count: 1 } } });
  expect(await repair()).toBe(204);
  // Now the gap before it is the last one, but it must not be closed as well.
  const after = await stats(pia);
  expect(after.daily).toMatchObject({ repairable: false, streaks: { current: { count: 1, start: addDays(today(), -3) }, last: { count: 2 } } });
  expect(after.weekly).toMatchObject({ repairable: true, streaks: { current: { count: 1 } } }); // untouched
  expect(after.karma.points).toBe(50);
  expect(await repair()).toBe(409);
  expect(await repair('week')).toBe(204);
  expect((await stats(pia)).weekly.streaks.current.count).toBe(2);

  // A restored day whose goal is met later, by an offline device, is a normal day.
  const id = await pia.task('late');
  await pia.sync({ type: 'task_complete', args: { id }, at: new Date(Date.now() - 2 * 86_400_000).toISOString() });
  expect((await stats(pia)).daily.streaks.current.count).toBe(2);
});
