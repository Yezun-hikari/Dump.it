/**
 * The server of the demo page: the engine of @dumpit/shared on a store in memory, filled by seed.ts at every start.
 * It answers what the pages need to look alive. Everything else fails with the code `demo`, for which there is a text.
 */
import {
  addDays, award, COLORS, CommandError, completionReason, csvToCommands, dailyStreaks, defaultSettings, dueInstant, dueLocal, execute, exportProjectCsv, keyBetween,
  level, MemoryStore, nowContext, reachesGoal, START_POINTS, toLocal, weeklyStreaks, weekStart,
  type Command, type Completion, type DomainEvent, type Entity, type EntityMap, type EntityType, type ID, type KarmaReason, type Layout, type LocalDate,
  type SyncRequest, type SyncResponse, type Task, type UserPublic,
} from '@dumpit/shared';
import { GALLERY, inLanguage } from '../../../server/src/features/content/gallery.ts';
import { detectLang } from '../i18n/index.ts';
import { configureApi } from '../lib/api.ts';
import { writeLocal } from '../lib/store.ts';
import { DemoGithub } from './github.ts';
import { seed } from './seed.ts';

const PRIVATE = new Set<EntityType>(['project_pref', 'label', 'filter', 'reminder', 'day_order', 'notification', 'user_settings']);
const TRACKED: Record<string, string[]> = { task: ['content', 'description', 'due', 'deadline', 'assignee_id'], comment: ['content'], project: ['name'], section: ['name', 'project_id'] };
/** Lists that are empty on a new server. */
const EMPTY = /^\/(calendars|calendar-events|feeds|webhooks|mail-addresses|devices|auth\/(tokens|sessions)|(projects|workspaces)\/[^/]+\/invitations)$/;

class ServerStore extends MemoryStore {
  rev = 0;
  readonly changed = new Map<string, { type: EntityType; id: ID; rev: number }>();
  override put<T extends EntityType>(type: T, entity: EntityMap[T]): void {
    this.mark(type, entity.id);
    super.put(type, { ...entity, rev: this.rev });
  }
  override remove(type: EntityType, id: ID): void {
    this.mark(type, id);
    super.remove(type, id);
  }
  private mark(type: EntityType, id: ID) { this.changed.set(`${type} ${id}`, { type, id, rev: ++this.rev }); }
}

export class DemoError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) { super(code); this.status = status; this.code = code; }
}

interface Activity {
  id: number; at: string; event: string; object_id: ID; project_id: ID | null; task_id: ID | null; user_id: ID; user_name: string; client: string;
  name: string; project_name: string | null; task_name?: string; is_occurrence?: boolean; changes?: Record<string, [unknown, unknown]>;
}

export class DemoServer {
  readonly store = new ServerStore();
  readonly users: UserPublic[] = [];
  readonly me = 'demo-alex';
  private readonly activity: Activity[] = [];
  private readonly github: DemoGithub;
  private readonly created_at = new Date(Date.now() - 40 * 86_400_000).toISOString();

  constructor(lang: 'en' | 'de', tz: string) {
    this.addUser(this.me, 'Alex Winter');
    this.store.put('user_settings', { ...defaultSettings(this.me, lang, tz), created_at: this.created_at, updated_at: this.created_at, onboarding: { done: [], dismissed: true } });
    this.store.put('project', {
      id: 'inbox', created_at: this.created_at, updated_at: this.created_at, name: lang === 'de' ? 'Eingang' : 'Inbox', color: 'charcoal', icon: null, description: '',
      owner_id: this.me, is_inbox: true, workspace_id: null, folder_id: null, order_key: keyBetween(null, null), is_archived: false,
      access: 'restricted', public_token: null, hide_collaborator_details: false, disable_duplication: false, status: null, collaborator_role_default: 'read_write',
    });
    this.join('inbox', this.me, 'creator');
    seed(this, lang);
    this.github = new DemoGithub(this, lang);
  }

  addUser(id: ID, name: string) {
    this.users.push({ id, name, email: `${name.split(' ')[0]!.toLowerCase()}@example.com`, avatar_file_id: null, is_deleted: false, status: null });
  }
  join(project_id: ID, user_id: ID, role: 'creator' | 'read_write') {
    const base = { id: `${project_id}:${user_id}`, created_at: this.created_at, updated_at: this.created_at, project_id, user_id };
    this.store.put('project_member', { ...base, role });
    this.store.put('project_pref', { ...base, parent_id: null, order_key: keyBetween(null, null), is_favorite: false, is_collapsed: false, is_archived: false });
  }

  run(command: Command, user_id = this.me, now = command.at ?? new Date().toISOString()): void {
    this.log(execute(this.store, command, { user_id, now, client: 'web' }).events, user_id, now);
  }
  private runAll(list: [type: string, args: Record<string, unknown>][]) {
    for (const [type, args] of list) this.run({ uuid: crypto.randomUUID(), type, args });
  }

  private log(events: DomainEvent[], user_id: ID, at: string) {
    for (const { type, object_id, project_id, before, after, extra } of events) {
      const object = type.split('.')[0]!;
      const row = (after ?? before) as unknown as Record<string, unknown> | undefined;
      if (!TRACKED[object] || type === 'task.assigned' || !row) continue;
      const old = before as unknown as Record<string, unknown>;
      const changed = type.endsWith('.updated') ? TRACKED[object].filter((k) => JSON.stringify(old[k]) !== JSON.stringify(row[k])) : [];
      if (type.endsWith('.updated') && !changed.length) continue;
      const task_id = object === 'task' ? object_id : object === 'comment' ? row.task_id as ID | null : null;
      this.activity.push({
        id: this.activity.length + 1, at, event: type, object_id, project_id, task_id, user_id, user_name: this.users.find((u) => u.id === user_id)!.name, client: 'web',
        name: String(row.content || row.name || ''), project_name: (project_id && this.store.get('project', project_id)?.name) || null,
        ...(object === 'comment' && task_id && { task_name: this.store.get('task', task_id)?.content }), ...(extra?.is_occurrence ? { is_occurrence: true } : {}),
        ...(changed.length && { changes: Object.fromEntries(changed.map((k) => [k, [old[k], row[k]]])) }),
      });
    }
  }

  private profile(): SyncResponse['user'] {
    const { id, name, email, avatar_file_id, status } = this.users[0]!;
    return { id, name, email, avatar_file_id, status, is_server_admin: false };
  }

  private sync({ sync_token, commands = [] }: SyncRequest): SyncResponse {
    const results: SyncResponse['results'] = {};
    for (const c of commands) {
      try {
        this.run(c);
        results[c.uuid] = { ok: true };
      } catch (e) {
        if (!(e instanceof CommandError)) throw e;
        results[c.uuid] = { ok: false, code: e.code, message: e.message };
      }
    }
    const full = sync_token === '*';
    const changes: SyncResponse['changes'] = [];
    for (const { type, id, rev } of this.store.changed.values()) {
      if (!full && rev <= Number(sync_token)) continue;
      const data = (this.store.get(type, id) ?? null) as Entity | null;
      if (data && PRIVATE.has(type) && (data as { user_id?: ID }).user_id !== this.me) continue;
      if (full && (!data || type === 'completion' || (type === 'task' && (data as Task).checked))) continue;
      changes.push({ type, id, data });
    }
    return { sync_token: String(this.store.rev), full_sync: full, user: this.profile(), users: structuredClone(this.users), changes, results };
  }

  private settings() { return this.store.get('user_settings', this.me)!; }

  private completed(q: URLSearchParams) {
    const [from, to, project_id, task_id, user_id, parent_id] = ['from', 'to', 'project_id', 'task_id', 'user_id', 'parent_id'].map((k) => q.get(k));
    const below = (id: ID): boolean => { const parent = this.store.get('task', id)?.parent_id; return !!parent && (parent === parent_id || below(parent)); };
    const completions = this.store.list('completion', {}).filter((c) =>
      (!from || c.completed_at >= new Date(from).toISOString()) && (!to || c.completed_at < new Date(to).toISOString())
      && (!project_id || c.project_id === project_id) && (!task_id || c.task_id === task_id) && (!user_id || c.user_id === user_id) && (!parent_id || below(c.task_id)))
      .sort((a, b) => (a.completed_at < b.completed_at ? 1 : -1));
    const tasks = [...new Set(completions.map((c) => c.task_id))].flatMap((id) => this.store.get('task', id) ?? []).filter((t) => t.checked);
    return { completions, tasks, next_cursor: null };
  }

  private activityList(q: URLSearchParams) {
    const preset = q.get('preset');
    const events = [q.get('event'), preset === 'my_completed' || preset === 'recently_completed' ? 'task.completed' : preset === 'recently_added' ? 'task.added' : null].filter((e) => e !== null);
    const results = this.activity.filter((a) =>
      events.every((e) => a.event === e || a.event.startsWith(`${e}.`))
      && (['project_id', 'task_id', 'user_id'] as const).every((k) => !q.get(k) || a[k] === q.get(k))
      && (!q.get('workspace_id') || (a.project_id && this.store.get('project', a.project_id)?.workspace_id === q.get('workspace_id')))
      && (!q.get('from') || a.at >= q.get('from')!) && (!q.get('to') || a.at < q.get('to')!)
      && (preset !== 'my_completed' || a.user_id === this.me)
      && (preset !== 'my_favorites' || this.store.get('project_pref', `${a.project_id}:${this.me}`)?.is_favorite))
      .sort((a, b) => (a.at === b.at ? b.id - a.id : a.at < b.at ? 1 : -1));
    return { results, next_cursor: null };
  }

  /** Karma is calculated from the completed tasks alone; the real server also counts added tasks and more. */
  private productivity() {
    const s = this.settings();
    const dayOf = (at: string) => toLocal(at, s.timezone).slice(0, 10);
    const today = dayOf(new Date().toISOString());
    const done = this.store.list('completion', { user_id: this.me }).sort((a, b) => (a.completed_at < b.completed_at ? -1 : 1));
    const met: Record<'day' | 'week', LocalDate[]> = { day: [], week: [] };
    const count = new Map<string, number>();
    const days = new Map<LocalDate, { points: number; reasons: Map<KarmaReason, number> }>();
    let points = START_POINTS;
    const add = (day: LocalDate, reason: KarmaReason) => {
      const delta = award(points, reason);
      points += delta;
      const reasons = days.get(day)?.reasons ?? new Map<KarmaReason, number>();
      days.set(day, { points, reasons: reasons.set(reason, (reasons.get(reason) ?? 0) + delta) });
    };
    for (const c of done) {
      const day = dayOf(c.completed_at);
      add(day, completionReason(c.due && dueLocal(c.due, s.timezone).date, day));
      for (const [kind, key, goal] of [['day', day, s.daily_goal], ['week', weekStart(day, s.week_start), s.weekly_goal]] as const) {
        const before = count.get(kind + key) ?? 0;
        count.set(kind + key, before + 1);
        if (!reachesGoal(before, goal)) continue;
        met[kind].push(key);
        add(day, kind === 'day' ? 'daily_goal' : 'weekly_goal');
      }
    }
    const bar = (from: LocalDate, to: LocalDate) => {
      const rows = new Map<ID, number>();
      for (const c of done) if (dayOf(c.completed_at) >= from && dayOf(c.completed_at) <= to) rows.set(c.project_id, (rows.get(c.project_id) ?? 0) + 1);
      const projects = [...rows].map(([project_id, n]) => {
        const project = this.store.get('project', project_id);
        return { project_id, count: n, name: project?.name ?? null, color: project?.color ?? 'charcoal' };
      }).sort((a, b) => b.count - a.count);
      return { from, to, total: projects.reduce((sum, p) => sum + p.count, 0), projects };
    };
    const known = [...days.keys()].sort();
    const graph = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6)).map((day) => {
      const last = known.findLast((d) => d <= day);
      return { day, points: last ? days.get(last)!.points : START_POINTS, reasons: [...(days.get(day)?.reasons ?? [])].map(([reason, p]) => ({ reason, points: p })) };
    });
    const { key, min, next } = level(points);
    const change = graph[6]!.points - graph[0]!.points;
    const bars = graph.map(({ day }) => bar(day, day));
    const week = weekStart(today, s.week_start);
    const weeks = [-21, -14, -7, 0].map((n) => bar(addDays(week, n), addDays(week, n + 6)));
    return {
      enabled: s.karma_enabled, paused: false, joined_at: this.created_at, completed_total: done.length,
      karma: { points, level: key, level_min: min, level_next: next, trend: change > 0 ? 'up' : change < 0 ? 'down' : 'steady', graph },
      daily: { goal: s.daily_goal, done: bars[6]!.total, streaks: dailyStreaks(met.day, today, s.days_off, []), repairable: false, bars },
      weekly: { goal: s.weekly_goal, done: weeks[3]!.total, streaks: weeklyStreaks(met.week, today, s.week_start, []), repairable: false, bars: weeks },
    };
  }

  private insights(project_id: ID) {
    const { timezone } = this.settings();
    const today = toLocal(new Date().toISOString(), timezone).slice(0, 10);
    const late = ({ due }: Task) => {
      if (!due) return false;
      const local = dueLocal(due, timezone);
      return local.time ? dueInstant(due, timezone) < Date.now() : local.date < today;
    };
    const open = this.store.list('task', { project_id, checked: false }).filter((x) => !x.content.startsWith('* '));
    const at_risk = open.filter((x) => late(x) || x.postponed_count >= 3);
    const share = at_risk.length / open.length;
    return {
      open: open.length, completed: this.store.list('task', { project_id, checked: true }).length,
      health: !open.length ? 'pending' : share < 0.1 ? 'excellent' : share < 0.25 ? 'on_track' : share < 0.5 ? 'at_risk' : 'critical',
      at_risk, recently_completed: this.store.list('completion', { project_id }).sort((a: Completion, b: Completion) => (a.completed_at < b.completed_at ? 1 : -1)).slice(0, 10),
      assigned: this.store.list('project_member', { project_id }).map((m) => ({ user_id: m.user_id, open: open.filter((x) => x.assignee_id === m.user_id).length })),
    };
  }

  private useTemplate(b: { template_id?: ID; gallery_id?: string; lang?: 'en' | 'de'; name?: string; project_id?: ID; workspace_id?: ID }) {
    const s = this.settings();
    const found = GALLERY.find((g) => g.id === b.gallery_id);
    const own = b.template_id ? this.store.get('template', b.template_id) : undefined;
    const source = found ? inLanguage(found, b.lang ?? s.lang) : own && { projects: [own], labels: [], filters: [] };
    if (!source) throw new DemoError(404, 'not_found');
    const known = new Set(this.store.list('label', { user_id: this.me }).map((l) => l.name));
    const addLabels = (names: string[]) => {
      for (const name of names) if (!known.has(name)) { known.add(name); this.runAll([['label_add', { id: crypto.randomUUID(), name }]]); }
    };
    addLabels(source.labels);
    this.runAll(source.filters.map(([name, query]) => ['filter_add', { id: crypto.randomUUID(), name, query, lang: b.lang ?? s.lang }]));
    return {
      projects: source.projects.map(({ name, color, layout, csv }: { name: string; color: keyof typeof COLORS; layout: Layout; csv: string }) => {
        const project_id = b.project_id ?? crypto.randomUUID();
        if (!b.project_id) this.runAll([
          ['project_add', { id: project_id, name: b.name ?? name, color, ...(b.workspace_id && { workspace_id: b.workspace_id }) }],
          ['view_options_set', { view: `project:${project_id}`, everyone: true, layout }],
        ]);
        const { commands, labels } = csvToCommands(csv, { project_id }, { now: nowContext(new Date().toISOString(), s), lang: s.lang, newId: () => crypto.randomUUID() });
        addLabels(labels);
        for (const c of commands) this.run(c);
        return { project_id, tasks: commands.filter((c) => c.type === 'task_add').length };
      }),
    };
  }

  private search(q: string) {
    const text = q.toLowerCase();
    return { tasks: this.store.list('task', {}).filter((x) => `${x.content}\n${x.description}`.toLowerCase().includes(text)).slice(0, 50) };
  }

  /** The answer as an object, a text for downloads, or undefined for 204. */
  handle(method: string, path: string, q: URLSearchParams, body: unknown): unknown {
    const [, collection, id = '', part] = path.split('/');
    switch (`${method} ${path}`) {
      case 'POST /sync': return this.sync(body as SyncRequest);
      case 'POST /auth/logout': return undefined;
      case 'GET /info': return {
        name: 'Dump.it', version: 'Demo', registration_open: false, vapid_key: null,
        features: { smtp: false, ai: false, ai_transcribe: false, mail_to_task: false, push: false, public_projects: false, geocoder: false },
      };
      case 'GET /me': return { ...this.profile(), email_verified: true, two_factor: false, created_at: this.created_at };
      case 'PATCH /me': {
        const { name, status } = body as Partial<UserPublic>;
        Object.assign(this.users[0]!, { ...(name !== undefined && { name }), ...(status !== undefined && { status }) });
        return this.profile();
      }
      case 'GET /completed': return this.completed(q);
      case 'GET /search': return this.search(q.get('q') ?? '');
      case 'GET /activity': return this.activityList(q);
      case 'GET /productivity': return this.productivity();
      case 'GET /templates/gallery': return { results: GALLERY.map((g) => inLanguage(g, q.get('lang') === 'de' ? 'de' : 'en')) };
      case 'POST /templates/use': return this.useTemplate(body as Parameters<DemoServer['useTemplate']>[0]);
    }
    if (collection === 'github') return this.github.handle(method, path, q, body);
    if (method === 'GET' && EMPTY.test(path)) return { results: [] };
    if (method === 'GET' && collection === 'projects' && this.store.get('project', id)) {
      if (part === 'insights') return this.insights(id);
      if (part === 'export') return exportProjectCsv(this.store, id, { users: this.users });
    }
    if (method === 'GET' && collection === 'tasks' && !part) {
      const task = this.store.get('task', id);
      if (task) return task;
      throw new DemoError(404, 'not_found');
    }
    if (method === 'GET' && (collection === 'projects' || collection === 'public')) throw new DemoError(404, 'not_found');
    throw new DemoError(501, 'demo');
  }

  readonly fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const { pathname, searchParams } = new URL(url, 'http://demo');
    try {
      const body = typeof init.body === 'string' ? JSON.parse(init.body) as unknown : undefined;
      const answer = this.handle(init.method!, decodeURIComponent(pathname.replace('/api/v1', '')), searchParams, body);
      return answer === undefined ? new Response(null, { status: 204 }) : typeof answer === 'string' ? new Response(answer) : Response.json(answer);
    } catch (e) {
      const { status, code } = e instanceof DemoError ? e : { status: e instanceof CommandError ? 400 : 500, code: e instanceof CommandError ? e.code : 'internal' };
      if (status === 500) console.error(e);
      return Response.json({ error: { code, message: String(e) } }, { status });
    }
  };
}

export function startDemo(): void {
  const server = new DemoServer(detectLang(), Intl.DateTimeFormat().resolvedOptions().timeZone);
  configureApi({ fetch: server.fetch });
  writeLocal('dumpit.session', { server: '', token: 'demo', user_id: server.me });
  if (/^#\/(login|register)/.test(location.hash)) location.hash = '/'; // after logging out
}
