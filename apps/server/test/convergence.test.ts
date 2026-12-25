/// <reference lib="dom" />
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, expect, it } from 'vitest';
import {
  can, COMMANDS, CommandError, execute, inverse, LIMITS, MemoryStore, parseFilter, projectRole,
  type Command, type Entity, type EntityMap, type EntityType, type ID, type Store, type SyncResponse, type Task,
} from '@dumpit/shared';
import { ApiError } from '../../web/src/lib/api.ts';
import { memoryDb } from '../../web/src/lib/db.ts';
import { SyncClient } from '../../web/src/lib/sync.ts';
import { invite } from '../src/invitations.ts';
import { getUser } from '../src/users.ts';
import { call, Client, startServer } from './helpers.ts';

/**
 * Random work of two people on three devices with the real client and the real server: offline times, lost answers,
 * repeated requests, restarts, sharing and unsharing. Afterwards all devices must show what the server has.
 * More runs: SEEDS=100 STEPS=900 npx vitest run test/convergence.test.ts
 */
const SEEDS = Number(process.env.SEEDS ?? 12);
const FIRST_SEED = Number(process.env.SEED ?? 1);
const STEPS = Number(process.env.STEPS ?? 500);
const ROLES = ['admin', 'read_write', 'read_write', 'edit_only', 'complete_only'] as const;
const TYPES: EntityType[] = [
  'project', 'project_member', 'project_pref', 'section', 'task', 'comment', 'completion', 'workspace', 'workspace_member', 'folder',
  'label', 'filter', 'reminder', 'day_order', 'view_options', 'template', 'notification', 'user_settings',
];

let server: Awaited<ReturnType<typeof startServer>>;
beforeEach(async () => { server = await startServer(); });
afterEach(() => server.stop());

function random(seed: number) {
  let a = seed * 0x9e3779b9;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const chance = (p: number) => next() < p;
  const int = (n: number) => Math.floor(next() * n);
  const pick = <T>(list: readonly T[]): T => list[int(list.length)]!;
  return { chance, int, pick, maybe: <T extends object>(p: number, value: T) => (chance(p) ? value : {}) };
}
type Random = ReturnType<typeof random>;

class Device {
  online = true;
  lossy = false;
  sent = new Map<string, string>(); // command uuid -> type
  results: { type: string; result: SyncResponse['results'][string] }[] = [];
  undo: Command[][] = [];
  clock = 0; // difference to the server in ms
  readonly db = memoryDb();
  client!: SyncClient;
  readonly name: string;
  readonly account: Client;
  readonly r: Random;
  constructor(name: string, account: Client, r: Random) {
    this.name = name; this.account = account; this.r = r;
    this.start();
  }
  start() {
    this.client = new SyncClient({
      user_id: this.account.id, db: this.db, client: 'web',
      now: () => new Date(Date.now() + this.clock).toISOString(),
      send: async (body) => {
        const lost = () => new ApiError(0, 'network', 'offline');
        if (!this.online || (this.lossy && this.r.chance(0.2))) throw lost();
        const post = async () => {
          const res = await call(this.account.app, this.account.token, 'POST', '/sync', body);
          if (res.status !== 200) throw new ApiError(res.status, res.body.error?.code, res.body.error?.message);
          return res.body as SyncResponse;
        };
        let res = await post();
        for (const c of body.commands ?? []) this.results.push({ type: c.type, result: res.results[c.uuid]! });
        if (this.lossy && this.r.chance(0.2)) {
          const again = await post();
          expect(again.results).toEqual(res.results);
          if (this.r.chance(0.5)) res = again;
        }
        if (this.lossy && this.r.chance(0.2)) throw lost();
        return res;
      },
    });
  }
  async restart() {
    await this.client.persisted();
    await this.client.close();
    this.start();
    await this.client.load();
  }
  get store(): Store { return this.client.store; }
}

const rows = (store: Store) => new Map(TYPES.flatMap((type) => store.list(type, {}).map((e): [string, Entity] => [`${type} ${e.id}`, e])));
const isArchive = (key: string, e: Entity) => key.startsWith('completion ') || (key.startsWith('task ') && (e as Task).checked);

const DATES = ['2026-12-24', '2026-12-25', '2027-01-31', '2026-12-25T18:00:00', '2028-02-29T07:30:00'];
const RULES = ['every day', 'every mon, fri', 'every! 3 days', 'every month', 'every 31st', 'every 2 weeks at 9am', 'every day until 2026-12-26', 'every 3 hours'];

/** Arguments for a random command from what the device can see; null when there is nothing to act on. */
function randomArgs(type: string, d: Device, r: Random, people: ID[]): Record<string, unknown> | null {
  const { store } = d;
  const list = <T extends EntityType>(t: T, where: Partial<EntityMap[T]> = {}) => store.list(t, where);
  const some = <T extends EntityType>(t: T, where: Partial<EntityMap[T]> = {}) => {
    const all = list(t, where);
    if (!all.length) throw new Nothing();
    return r.pick(all);
  };
  const me = d.account.id;
  const id = randomUUID;
  const text = () => `${r.pick(['Milch', 'Report', 'Größe', '* Info', 'Call'])} ${r.int(1000)}`;
  const key = () => `${r.pick(['a', 'b', 'Z'])}${1 + r.int(9)}${r.pick(['', 'V', 'k3'])}`;
  const due = () => (r.chance(0.2) ? null : r.chance(0.5)
    ? { date: r.pick(DATES), timezone: null, string: 'x', lang: 'en', is_recurring: false }
    : r.chance(0.2) ? { date: '2026-12-25T08:00:00.000Z', timezone: 'America/New_York', string: 'every day at 3am', lang: 'en', is_recurring: true }
      : { date: r.pick(DATES), timezone: null, string: r.pick(RULES), lang: 'en', is_recurring: true });
  const labelName = () => r.pick(['home', 'work', 'Büro', 'x', 'Home']);
  const task = () => some('task', r.chance(0.85) ? { checked: false } : {});
  const project = () => some('project');
  const own = () => some('project', { is_inbox: false });
  const view = () => r.pick(['today', 'upcoming', `project:${project().id}`, `label:${labelName()}`]);
  const newIds = (...old: ID[]) => Object.fromEntries(old.filter((_, i) => !i || r.chance(0.8)).map((o) => [o, id()]));
  const fields = () => ({
    ...r.maybe(0.3, { description: text() }), ...r.maybe(0.3, { priority: 1 + r.int(4) }), ...r.maybe(0.4, { labels: [labelName(), labelName()] }),
    ...r.maybe(0.6, { due: due() }), ...r.maybe(0.1, { deadline: { date: '2027-01-01', lang: 'de' } }), ...r.maybe(0.1, { duration: { amount: 30, unit: 'minute' } }),
    ...r.maybe(0.2, { assignee_id: r.pick([...people, null]) }),
  });
  const colour = () => ({ color: r.pick(['red', 'blue', 'taupe']) });
  switch (type) {
    case 'task_add': {
      const place = r.pick([() => ({}), () => ({ project_id: project().id }), () => ({ section_id: some('section').id }), () => ({ parent_id: task().id }),
        () => { const t = task(); return { project_id: t.project_id, section_id: t.section_id, parent_id: t.id }; }])();
      return { id: id(), content: text(), ...place, ...fields(), ...r.maybe(0.3, { order_key: key() }) };
    }
    case 'task_update': return { id: task().id, ...r.maybe(0.5, { content: text() }), ...fields(), ...r.maybe(0.1, { is_collapsed: true }) };
    case 'task_move': return { id: task().id, ...r.pick([() => ({ project_id: project().id }), () => ({ section_id: some('section').id }), () => ({ parent_id: task().id })])(), ...r.maybe(0.3, { order_key: key() }) };
    case 'task_reorder': return { items: [{ id: task().id, order_key: key() }, { id: task().id, order_key: key() }] };
    case 'task_day_reorder': return { items: [{ id: task().id, order_key: r.chance(0.3) ? null : key() }] };
    case 'task_complete': return { id: task().id, ...r.maybe(0.2, { forever: true }), ...r.maybe(0.2, { reset_subtasks: r.chance(0.5) }), ...r.maybe(0.2, { completed_at: '2026-12-01T10:00:00.000Z' }) };
    case 'task_uncomplete': return { id: some('task', { checked: true }).id };
    case 'restore_occurrence': { const c = some('completion', { is_occurrence: true }); return { id: c.task_id, completion_id: c.id }; }
    case 'task_postpone': case 'task_delete': return { id: task().id };
    case 'task_duplicate': { const t = task(); return { id: t.id, new_ids: newIds(t.id, ...list('task', { parent_id: t.id }).map((x) => x.id)) }; }
    case 'section_add': return { id: id(), project_id: project().id, name: text() };
    case 'section_update': return { id: some('section').id, ...r.maybe(0.7, { name: text() }), ...r.maybe(0.5, { is_collapsed: r.chance(0.5) }) };
    case 'section_move': return { id: some('section').id, project_id: project().id };
    case 'section_reorder': return { items: [{ id: some('section').id, order_key: key() }] };
    case 'section_archive': case 'section_unarchive': case 'section_delete': return { id: some('section').id };
    case 'section_duplicate': { const s = some('section'); return { id: s.id, new_ids: newIds(s.id, ...list('task', { section_id: s.id }).map((x) => x.id)) }; }
    case 'project_add': {
      const w = r.chance(0.3) ? list('workspace')[0]?.id : undefined;
      return { id: id(), name: text(), ...(w ? { workspace_id: w } : r.maybe(0.5, { parent_id: r.pick(list('project')).id })), ...r.maybe(0.2, { is_favorite: true }), ...(!w && r.chance(0.1) && { access: 'public', public_token: `${id()}` }) };
    }
    case 'project_update': return { id: own().id, ...r.maybe(0.7, { name: text() }), ...r.maybe(0.3, colour()), ...r.maybe(0.1, { access: 'restricted' }), ...r.maybe(0.1, { folder_id: list('folder')[0]?.id ?? null }) };
    case 'project_pref_update': return { id: project().id, ...r.maybe(0.5, { parent_id: r.chance(0.3) ? null : own().id }), ...r.maybe(0.5, { is_favorite: r.chance(0.5) }), ...r.maybe(0.3, { order_key: key() }) };
    case 'project_archive': case 'project_unarchive': case 'project_delete': case 'project_leave': case 'project_move_to_personal': return { id: own().id };
    case 'project_duplicate': { const p = own(); return { id: p.id, new_ids: newIds(p.id, ...list('task', { project_id: p.id }).map((x) => x.id), ...list('section', { project_id: p.id }).map((x) => x.id)) }; }
    case 'project_move_to_workspace': return { id: own().id, workspace_id: some('workspace').id, ...r.maybe(0.5, { access: 'restricted' }) };
    case 'project_join': { // a team project the other device knows
      const all = server.app.ctx.store.list('project', { access: 'team' }).filter((p) => people.includes(p.owner_id));
      return all.length ? { id: r.pick(all).id } : null;
    }
    case 'project_member_update': return { id: own().id, user_id: r.pick(people), role: r.pick(['admin', 'read_write', 'read_write', 'edit_only', 'complete_only']) };
    case 'project_member_add': { const team = list('project').filter((p) => p.workspace_id); return team.length ? { id: r.pick(team).id, user_id: r.pick(people) } : null; }
    case 'project_member_remove': return { id: own().id, user_id: r.pick(people) };
    case 'comment_add': return { id: id(), ...(r.chance(0.8) ? { task_id: some('task').id } : { project_id: project().id }), content: text(), ...r.maybe(0.3, { notify_user_ids: people }) };
    case 'comment_update': return { id: some('comment', { author_id: me }).id, content: text() };
    case 'comment_delete': return { id: some('comment', { author_id: me }).id };
    case 'comment_react': case 'comment_unreact': return { id: some('comment').id, emoji: r.pick(['👍', '🎉']) };
    case 'label_add': return { id: id(), name: labelName() };
    case 'label_update': return { id: some('label').id, ...r.maybe(0.7, { name: labelName() }), ...r.maybe(0.3, colour()) };
    case 'label_delete': return { id: some('label').id, ...r.maybe(0.5, { cascade: r.chance(0.5) }) };
    case 'label_rename_shared': return { name: labelName(), new_name: labelName() };
    case 'label_delete_shared': return { name: labelName() };
    case 'filter_add': return { id: id(), name: text(), query: r.pick(['today', '@home & p1', '#Report*', 'overdue | @Büro']), ...r.maybe(0.3, { workspace_id: some('workspace').id }) };
    case 'filter_update': return { id: some('filter').id, ...r.maybe(0.5, { query: '@work, p1' }), ...r.maybe(0.5, { is_favorite: r.chance(0.5) }) };
    case 'filter_delete': return { id: some('filter').id };
    case 'reminder_add': return { id: id(), task_id: task().id, ...r.pick([{ type: 'relative', minute_offset: 30 }, { type: 'absolute', due: { date: '2027-01-01T09:00:00', timezone: null, string: 'x', lang: 'en', is_recurring: false } }]), ...r.maybe(0.2, { user_id: r.pick(people) }) };
    case 'reminder_update': return { id: some('reminder').id, is_urgent: true };
    case 'reminder_delete': return { id: some('reminder').id };
    case 'folder_add': return { id: id(), workspace_id: some('workspace').id, name: text() };
    case 'folder_update': return { id: some('folder').id, name: text() };
    case 'folder_delete': return { id: some('folder').id };
    case 'template_add': return { id: id(), name: text(), csv: 'TYPE,CONTENT\ntask,A', ...r.maybe(0.3, { workspace_id: some('workspace').id }) };
    case 'template_update': return { id: some('template').id, name: text() };
    case 'template_delete': return { id: some('template').id };
    case 'view_options_set': return { view: view(), layout: r.pick(['list', 'board']), ...r.maybe(0.3, { everyone: true }) };
    case 'view_options_reset': return { view: view(), ...r.maybe(0.3, { everyone: true }) };
    case 'settings_update': return { daily_goal: r.int(10), auto_reminder: r.pick([0, 30, null]), reset_subtasks: r.chance(0.5), timezone: r.pick(['Europe/Berlin', 'Pacific/Auckland', 'America/Los_Angeles']) };
    case 'notification_read': case 'notification_unread': return { id: some('notification').id };
    case 'notification_read_all': return {};
    case 'workspace_add': return { id: id(), name: text() };
    case 'workspace_update': return { id: some('workspace').id, ...r.maybe(0.5, { name: text() }), ...r.maybe(0.3, { default_collaborator_ids: people }), ...r.maybe(0.2, { allow_guests: r.chance(0.7) }) };
    case 'workspace_delete': case 'workspace_leave': return { id: some('workspace').id };
    case 'workspace_member_update': return { id: some('workspace').id, user_id: r.pick(people), role: r.pick(['admin', 'member']) };
    case 'workspace_member_remove': return { id: some('workspace').id, user_id: r.pick(people) };
  }
  throw new Error(`No arguments for ${type}`);
}
class Nothing extends Error {}
/** Would leave little to work with when they came as often as the others. */
const RARE = new Set(['project_delete', 'project_leave', 'project_archive', 'project_member_remove', 'section_delete', 'section_archive', 'workspace_delete', 'workspace_leave', 'workspace_member_remove', 'project_member_update', 'project_move_to_personal']);
const FREQUENT = ['task_add', 'task_add', 'task_add', 'task_update', 'task_update', 'task_move', 'task_move', 'task_complete', 'task_complete', 'task_uncomplete', 'comment_add', 'section_add', 'project_add', 'restore_occurrence'];

/** What must hold for the data of `people`, whatever happened. */
function broken(store: Store, people: ID[]): string[] {
  const out: string[] = [];
  const check = (ok: unknown, what: string) => { if (!ok) out.push(what); };
  const member = (project_id: ID, user_id: ID) => store.get('project_member', `${project_id}:${user_id}`);
  const ids = new Set(people.flatMap((user_id) => store.list('project_member', { user_id })).map((m) => m.project_id));
  for (const id of ids) {
    const p = store.get('project', id);
    if (!p) { out.push(`member without project ${id}`); continue; }
    const members = store.list('project_member', { project_id: id });
    check(members.filter((m) => m.role === 'creator').map((m) => m.user_id).join() === p.owner_id, `project ${id} has not exactly one creator, the owner`);
    check(p.workspace_id === null || store.get('workspace', p.workspace_id), `project ${id} without workspace`);
    check(p.folder_id === null || store.get('folder', p.folder_id)?.workspace_id === p.workspace_id, `project ${id} in a wrong folder`);
    for (const m of members) {
      check(store.get('project_pref', m.id), `member ${m.id} without preference`);
      check(p.workspace_id === null || store.get('workspace_member', `${p.workspace_id}:${m.user_id}`), `project member ${m.id} not in the team`);
    }
    for (const t of store.list('task', { project_id: id })) {
      check(t.comment_count === store.list('comment', { task_id: t.id }).length, `comment_count of ${t.id}`);
      check(t.section_id === null || store.get('section', t.section_id)?.project_id === id, `task ${t.id} in a wrong section`);
      check(t.checked === (t.completed_at !== null), `task ${t.id} checked without time`);
      check(t.assignee_id === null || member(id, t.assignee_id), `task ${t.id} assigned to a stranger`);
      check(t.checked || !t.section_id || !store.get('section', t.section_id)?.is_archived, `open task ${t.id} in an archived section`);
      let depth = 0;
      for (let up = t.parent_id; up !== null; depth++) {
        const parent = store.get('task', up);
        if (!parent || depth > 10) { out.push(`task ${t.id} has no root`); break; }
        check(parent.project_id === id && parent.section_id === t.section_id, `task ${t.id} away from its parent`);
        check(t.checked || !parent.checked, `open task ${t.id} below the completed ${parent.id}`);
        up = parent.parent_id;
      }
      check(depth <= LIMITS.max_task_depth, `task ${t.id} too deep`);
    }
  }
  const all = <T extends EntityType>(type: T) => store.list(type, {});
  for (const type of ['comment', 'completion', 'reminder', 'day_order'] as const) for (const row of all(type)) {
    if (row.task_id === null) continue;
    const t = store.get('task', row.task_id);
    check(t && (!('project_id' in row) || row.project_id === t.project_id), `${type} ${row.id} without its task`);
    if (t && (type === 'reminder' || type === 'day_order')) check(member(t.project_id, (row as { user_id: ID }).user_id), `${type} ${row.id} of a stranger`);
  }
  for (const type of ['section', 'comment', 'completion', 'project_pref'] as const) for (const row of all(type)) check(store.get('project', row.project_id), `${type} ${row.id} without project`);
  for (const o of all('view_options')) {
    check(o.project_id === null || (store.get('project', o.project_id) && (o.user_id === null || member(o.project_id, o.user_id))), `view options ${o.id} without project`);
    check(!o.view.startsWith('filter:') || store.get('filter', o.view.slice(7)), `view options ${o.id} without filter`);
  }
  for (const pref of all('project_pref')) {
    check(member(pref.project_id, pref.user_id), `preference ${pref.id} without member`);
    let depth = 1;
    for (let up = pref.parent_id; up !== null && depth <= 5; depth++) {
      const above = store.get('project_pref', `${up}:${pref.user_id}`);
      check(above, `project ${pref.id} below a missing one`);
      up = above?.parent_id ?? null;
    }
    check(depth <= LIMITS.max_project_depth, `project ${pref.id} too deep`);
  }
  for (const w of all('workspace')) check(store.list('workspace_member', { workspace_id: w.id, role: 'admin' }).length, `workspace ${w.id} without admin`);
  for (const type of ['workspace_member', 'folder'] as const) for (const row of all(type)) check(store.get('workspace', row.workspace_id), `${type} ${row.id} without workspace`);
  for (const f of all('filter')) parseFilter(f.query, f.lang);
  for (const user_id of people) {
    const names = store.list('label', { user_id }).map((l) => l.name);
    check(new Set(names).size === names.length, `label twice: ${names.join()}`);
  }
  return out;
}

const worked = new Set<string>();
const undone = new Set<string>();

/** Runs a command and its undo on a copy of all data. Returns what is different afterwards. */
function undoLeaves(user_id: ID, type: string, args: Record<string, unknown>): string[] {
  const store = new MemoryStore();
  for (const t of TYPES) for (const e of server.app.ctx.store.list(t, {})) store.put(t, e as never);
  // Not part of an undo: ids of completions, who completed or assigned, automatic reminders, and reminders of people who lost access.
  const ignored = (type: string, field: string) => ['completion', 'reminder', 'day_order'].includes(type)
    || ['rev', 'updated_at', 'created_at', 'completed_by_id', 'assigned_by_id', 'notify_user_ids'].includes(field);
  const state = () => new Map([...rows(store)].flatMap(([key, e]) =>
    Object.entries(e).filter(([field]) => !ignored(key.split(' ')[0]!, field) && !(isArchive(key, e) && ['order_key', 'assignee_id'].includes(field))).map(([field, value]) => [`${key} ${field}`, JSON.stringify(value)] as const)));
  const before = state();
  const ctx = { user_id, client: 'web' as const, now: new Date().toISOString() };
  const command = { uuid: randomUUID(), type, args };
  const undo = inverse(store, command, ctx);
  try { execute(store, command, ctx); } catch (e) { if (e instanceof CommandError) return []; throw e; }
  if (!undo.length) return [];
  undone.add(type);
  try { for (const c of undo) execute(store, c, ctx); } catch (e) { return [`undo fails: ${String(e)}`]; }
  const after = state();
  return [...new Set([...before.keys(), ...after.keys()])].filter((key) => before.get(key) !== after.get(key))
    .map((key) => `${key}: ${before.get(key)} became ${after.get(key)}`);
}

async function run(seed: number) {
  const r = random(seed);
  const [ann, ben] = [await Client.register(server.app, 'Ann'), await Client.register(server.app, 'Ben')];
  const people = [ann.id, ben.id];
  const devices = [new Device('ann-1', ann, r), new Device('ann-2', ann, r), new Device('ben-1', ben, r)];
  await Promise.all(devices.map((d) => d.client.load().then(() => d.client.sync())));
  const log: string[] = [];
  const undoProblems: string[] = [];

  for (let step = 0; step < STEPS; step++) {
    const d = r.pick(devices);
    const what = r.int(100);
    if (what < 6) d.online = !d.online;
    else if (what < 9) d.lossy = !d.lossy;
    else if (what < 11) d.clock = r.pick([0, 0, 3_600_000, -3_600_000, -40 * 86_400_000]);
    else if (what < 14) { log.push(`${d.name} restarts`); await d.restart(); }
    else if (what < 17) {
      const [from, to] = r.chance(0.5) ? [ann, ben] : [ben, ann];
      const mine = server.app.ctx.store.list('project_member', { user_id: from.id }).map((m) => server.app.ctx.store.get('project', m.project_id)!)
        .filter((p) => !p.is_inbox && can(projectRole(server.app.ctx.store, p.id, from.id)!, 'manage_members'));
      if (mine.length) {
        const p = r.pick(mine);
        const inv = invite(server.app.ctx, getUser(server.app.ctx, from.id)!, { project_id: p.id, workspace_id: null }, [to.email], r.pick(ROLES), '')[0]!;
        if ('id' in inv) await to.api('POST', `/invitations/${inv.id}/accept`);
        log.push(`share ${p.id} with ${to === ann ? 'ann' : 'ben'}: ${JSON.stringify(inv)}`);
      }
    } else if (what < 20 && d.undo.length) {
      const undo = d.undo.splice(r.int(d.undo.length), 1)[0]!;
      try { d.client.dispatch(undo); log.push(`${d.name} undoes ${JSON.stringify(undo)}`); } catch (e) { if (!(e instanceof CommandError)) throw e; }
    } else if (what < 30) await d.client.sync();
    else {
      let type = r.chance(0.5) ? r.pick(FREQUENT) : r.pick(COMMANDS);
      if (RARE.has(type) && r.chance(0.6)) type = 'task_add';
      let args;
      try { args = randomArgs(type, d, r, people); } catch (e) { if (e instanceof Nothing) continue; throw e; }
      if (!args) continue;
      const left = r.chance(0.3) || !undone.has(type) ? undoLeaves(d.account.id, type, args) : [];
      if (left.length) undoProblems.push(`${type} ${JSON.stringify(args)}\n ${left.join('\n ')}`);
      try {
        const undo = d.client.dispatch([{ type, args }]);
        log.push(`${d.name}${d.online ? '' : ' (offline)'} ${type} ${JSON.stringify(args)}`);
        worked.add(type);
        if (undo.length) d.undo.push(undo);
      } catch (e) {
        if (!(e instanceof CommandError)) throw new Error(`${d.name} ${type} ${JSON.stringify(args)}\n${log.slice(-30).join('\n')}`, { cause: e });
      }
    }
    if (r.chance(0.3)) await new Promise((ok) => setImmediate(ok));
  }

  for (const d of devices) { d.online = true; d.lossy = false; d.clock = 0; }
  for (let i = 0; i < 3; i++) for (const d of devices) await d.client.sync();

  expect(undoProblems).toEqual([]);
  const story = () => log.join('\n');
  expect(broken(server.app.ctx.store, people), story()).toEqual([]);
  for (const d of devices) {
    expect(d.client.status).toMatchObject({ pending: 0, error: null, syncing: false });
    expect(d.results.filter(({ result }) => !result.ok && result.message === 'Internal error'), story()).toEqual([]);
    expect(d.results.filter(({ type, result }) => type === 'task_add' && !result.ok), story()).toEqual([]); // new tasks are never lost
    const fresh = d.account.device();
    await fresh.sync();
    const shown = rows(d.store);
    for (const [key, e] of fresh.data) expect(shown.get(key), `seed ${seed}, ${d.name}: ${key}\n${process.env.LOG_STORY ? story() : ''}`).toEqual(e);
    for (const [key, e] of shown) {
      if (fresh.data.has(key)) continue;
      const [type, id] = key.split(' ') as [EntityType, ID];
      expect(isArchive(key, e), `seed ${seed}, ${d.name} shows ${key}, which it must not see`).toBe(true);
      expect(server.app.ctx.store.get(type, id), `seed ${seed}, ${d.name}: old ${key}`).toEqual(e);
      expect(server.app.ctx.store.get('project_member', `${(e as Task).project_id}:${d.account.id}`), `seed ${seed}, ${d.name} still has ${key}`).toBeDefined();
    }
    // The stored copy is the same as the one in memory.
    await d.restart();
    expect(rows(d.store), `seed ${seed}, ${d.name}: storage`).toEqual(shown);
    await d.client.close();
  }
}

for (let seed = FIRST_SEED; seed < FIRST_SEED + SEEDS; seed++) it(`all devices agree (seed ${seed})`, () => run(seed), 60_000);
it('the runs above used nearly every command', () => {
  // Not all: ids are random, so the rarest commands do not come in every run.
  if (SEEDS >= 12 && STEPS >= 500) expect(COMMANDS.filter((c) => !worked.has(c)).length).toBeLessThan(8);
});
