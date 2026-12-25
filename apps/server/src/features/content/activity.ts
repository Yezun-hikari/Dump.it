import { Readable } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { type Comment, type DomainEvent, type EngineContext, type ID, type Lang, type Project, type Section, type Task, toLocal } from '@dumpit/shared';
import { visibleScopes } from '../../access.ts';
import type { AppContext } from '../../context.ts';
import { invalid } from '../../errors.ts';
import { decodeCursor, encodeCursor, pageSize, query } from '../../http.ts';
import { attachment } from './files.ts';

const EVENTS: Record<string, string[]> = {
  task: ['added', 'updated', 'deleted', 'completed', 'uncompleted', 'moved'],
  comment: ['added', 'updated', 'deleted'],
  project: ['added', 'updated', 'deleted', 'archived', 'unarchived', 'moved', 'left', 'member_removed'],
  section: ['added', 'updated', 'deleted', 'archived', 'unarchived'],
};
const TYPES = Object.entries(EVENTS).flatMap(([object, verbs]) => verbs.map((verb) => `${object}.${verb}`));
/** An update that changes nothing of this is not logged. */
const TRACKED: Record<string, string[]> = {
  task: ['content', 'description', 'due', 'deadline', 'assignee_id'], comment: ['content', 'file'], project: ['name'], section: ['name', 'project_id'],
};

/** Everything as it was at that moment. */
interface Snapshot {
  name: string; project_name: string | null; task_name?: string; parent_id?: ID; priority?: number;
  is_occurrence?: true; member_id?: ID; from_project_id?: ID;
  changes?: Record<string, [before: unknown, after: unknown]>;
  member_ids?: ID[]; // project.deleted: who may still see the entry
}

// ---------- writing ----------
export function logActivity(events: DomainEvent[], { app, user_id, now, client }: EngineContext & { app: AppContext }): void {
  const { db, store } = app;
  db.transaction(() => {
    for (const { type, object_id, project_id, before, after, extra } of events) {
      if (!TYPES.includes(type)) continue;
      const [object, verb] = type.split('.') as [string, string];
      const row = (after ?? before) as (Task & Comment & Project & Section) | undefined;
      if (!row) continue;
      // Archiving only for oneself is nobody else's business.
      if (extra?.for_user_id && store.list('project_member', { project_id: object_id }).length > 1) continue;
      const data: Snapshot = {
        name: row.content || row.name || row.file?.name || '',
        project_name: object === 'project' ? row.name : (project_id && store.get('project', project_id)?.name) || null,
      };
      if (verb === 'updated') {
        const old = before as unknown as Record<string, unknown>;
        const changed = TRACKED[object]!.filter((key) => JSON.stringify(old[key]) !== JSON.stringify(row[key as keyof typeof row]));
        if (!changed.length) continue;
        data.changes = Object.fromEntries(changed.map((key) => [key, [old[key], row[key as keyof typeof row]]]));
      }
      if (object === 'task') {
        data.priority = row.priority;
        if (row.parent_id) data.parent_id = row.parent_id;
        if (extra?.is_occurrence) data.is_occurrence = true;
        if (verb === 'moved') data.from_project_id = (before as Task).project_id;
      }
      if (object === 'comment' && row.task_id) data.task_name = store.get('task', row.task_id)?.content ?? '';
      if (extra?.user_id) data.member_id = extra.user_id as ID;
      if (type === 'project.deleted') data.member_ids = extra!.member_ids as ID[];
      db.run('INSERT INTO activity (at, type, object_id, project_id, task_id, user_id, client, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        now, type, object_id, project_id, object === 'task' ? object_id : object === 'comment' ? row.task_id : null, user_id, client, JSON.stringify(data));
    }
  });
}

// ---------- reading ----------
interface Row { id: number; at: string; type: string; object_id: ID; project_id: ID; task_id: ID | null; user_id: ID; user_name: string | null; client: string; data: string }

const PRESETS: Record<string, { event?: string; mine?: true; favorites?: true }> = {
  all: {}, my_completed: { event: 'task.completed', mine: true }, my_favorites: { favorites: true },
  recently_added: { event: 'task.added' }, recently_completed: { event: 'task.completed' },
};

function condition(app: AppContext, req: FastifyRequest): { sql: string; params: string[] } {
  const user_id = req.user.id;
  const parts = [`(a.project_id IN (SELECT substr(value, 3) FROM json_each(?) WHERE value LIKE 'p:%')
    OR (a.type = 'project.deleted' AND EXISTS (SELECT 1 FROM json_each(a.data, '$.member_ids') m WHERE m.value = ?)))`];
  const params = [JSON.stringify(visibleScopes(app.db, user_id).full), user_id];
  const add = (sql: string, ...values: string[]) => { parts.push(sql); params.push(...values); };

  /** "a,b" = one of them, "!a,b" = none of them. */
  const list = (name: string, sql: string, value = query(req, name)) => {
    if (value === undefined) return;
    const values = value.replace(/^!/, '').split(',');
    if (name === 'event') for (const v of values) if (!TYPES.includes(v) && !Object.hasOwn(EVENTS, v)) throw invalid(`Unknown event ${v.slice(0, 50)}`);
    add(`${value.startsWith('!') ? 'NOT ' : ''}coalesce(${sql}, 0)`, JSON.stringify(values));
  };
  const IN = 'IN (SELECT value FROM json_each(?))';
  const EVENT = `EXISTS (SELECT 1 FROM json_each(?) e WHERE e.value = a.type OR a.type LIKE e.value || '.%')`;
  list('event', EVENT);
  list('project_id', `a.project_id ${IN}`);
  list('user_id', `a.user_id ${IN}`);
  list('workspace_id', `(SELECT json_extract(p.data, '$.workspace_id') FROM entity p WHERE p.type = 'project' AND p.id = a.project_id) ${IN}`);
  list('client', `a.client ${IN}`);
  list('task_id', `a.task_id ${IN}`);
  for (const [name, operator] of [['from', '>='], ['to', '<']] as const) {
    const value = query(req, name);
    if (value === undefined) continue;
    if (Number.isNaN(Date.parse(value))) throw invalid(`${name} must be a date and time`);
    add(`a.at ${operator} ?`, new Date(value).toISOString());
  }

  const name = query(req, 'preset') ?? 'all';
  if (!Object.hasOwn(PRESETS, name)) throw invalid(`preset must be one of ${Object.keys(PRESETS).join(', ')}`);
  const preset = PRESETS[name]!;
  if (preset.event) list('event', EVENT, preset.event);
  if (preset.mine) add('a.user_id = ?', user_id);
  if (preset.favorites) {
    add(`a.project_id IN (SELECT project_id FROM entity WHERE type = 'project_pref' AND user_id = ? AND deleted = 0 AND json_extract(data, '$.is_favorite') = 1)`, user_id);
  }
  return { sql: parts.join(' AND '), params };
}

/** Newest first. */
const page = (app: AppContext, { sql, params }: ReturnType<typeof condition>, before: [at: string, id: number], limit: number) =>
  app.db.all<Row>(
    `SELECT a.*, u.name AS user_name FROM activity a LEFT JOIN user u ON u.id = a.user_id WHERE ${sql} AND (a.at, a.id) < (?, ?) ORDER BY a.at DESC, a.id DESC LIMIT ?`,
    ...params, ...before, limit);
const START: [string, number] = ['9999', 0];

export function activityRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;

  api.get('/activity', async (req) => {
    const limit = pageSize(req);
    const [at, id] = decodeCursor(req, 2) ?? START;
    if (!Number.isSafeInteger(Number(id))) throw invalid('Invalid cursor');
    const rows = page(app, condition(app, req), [at!, Number(id)], limit + 1);
    const results = rows.slice(0, limit).map(({ data, type, ...row }) => {
      const { member_ids: _, ...snapshot } = JSON.parse(data) as Snapshot;
      return { ...row, event: type, ...snapshot };
    });
    const last = results.at(-1);
    return { results, next_cursor: rows.length > limit && last ? encodeCursor([last.at, String(last.id)]) : null };
  });

  api.get('/activity/export', async (req, reply) => {
    const { lang, timezone } = app.store.get('user_settings', req.user.id)!;
    const text = markdown(app, condition(app, req), lang, timezone);
    return reply.headers({ 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': attachment(lang === 'de' ? 'Aktivität.md' : 'Activity.md') }).send(Readable.from(text));
  });
}

// ---------- Markdown ----------
const WORDS: Record<Lang, Record<string, string>> = {
  en: {
    title: 'Activity', nothing: 'No entries', deleted_user: 'Deleted user', in: 'on',
    task: 'Task', comment: 'Comment', project: 'Project', section: 'Section',
    added: 'added', updated: 'changed', deleted: 'deleted', completed: 'completed', uncompleted: 'reopened', moved: 'moved',
    archived: 'archived', unarchived: 'restored', left: 'left', member_removed: 'member removed',
  },
  de: {
    title: 'Aktivität', nothing: 'Keine Einträge', deleted_user: 'Gelöschter Benutzer', in: 'zu',
    task: 'Aufgabe', comment: 'Kommentar', project: 'Projekt', section: 'Abschnitt',
    added: 'hinzugefügt', updated: 'geändert', deleted: 'gelöscht', completed: 'erledigt', uncompleted: 'wieder geöffnet', moved: 'verschoben',
    archived: 'archiviert', unarchived: 'wiederhergestellt', left: 'verlassen', member_removed: 'Mitglied entfernt',
  },
};
const plain = (text: string) => text.replace(/\s+/g, ' ').trim().replace(/[\\`*_{}[\]()#+!|<>~&-]/g, '\\$&');

async function* markdown(app: AppContext, where: ReturnType<typeof condition>, lang: Lang, timezone: string): AsyncGenerator<string> {
  const words = WORDS[lang];
  const day = new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeZone: 'UTC' });
  yield `# ${words.title}\n`;
  let current = '';
  for (let before = START; ;) {
    const rows = page(app, where, before, 500);
    for (const row of rows) {
      const local = toLocal(row.at, timezone);
      const date = local.slice(0, 10);
      if (date !== current) yield `\n## ${day.format(new Date(date))}\n\n`;
      current = date;
      const [object, verb] = row.type.split('.') as [string, string];
      const { name, task_name, project_name } = JSON.parse(row.data) as Snapshot;
      const place = object !== 'project' && project_name ? ` (${plain(project_name)})` : '';
      yield `- ${local.slice(11, 16)} **${plain(row.user_name || words.deleted_user!)}**: ${words[object]} ${words[verb]}: ${plain(name)}${task_name ? ` ${words.in} ${plain(task_name)}` : ''}${place}\n`;
    }
    const last = rows.at(-1);
    if (!last) break;
    before = [last.at, last.id];
  }
  if (!current) yield `\n${words.nothing}\n`;
}
