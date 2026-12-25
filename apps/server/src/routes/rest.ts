import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  activeProjects, FilterError, MemoryStore, nowContext, parseDate, parseQuickAdd, runFilter,
  type Command, type Completion, type Entity, type EntityType, type ID, type Lang, type Project, type QuickAddResult,
} from '@dumpit/shared';
import { getVisible, knownUsers, present, VISIBLE_SQL, visibleParams, visibleScopes } from '../access.ts';
import { type EntityRow, now, parseRow } from '../db.ts';
import { ApiError, invalid, notFound } from '../errors.ts';
import { decodeCursor, encodeCursor, type IdParams, pageSize, query } from '../http.ts';
import { inboxOf, NOT_ARCHIVE, sync } from '../sync.ts';

type Args = Record<string, unknown>;
const command = (type: string, args: Args): Command => ({ uuid: randomUUID(), type, args });

/** Resource, entity type, fields that can be filtered with ?field=value, extra POST actions (= command verbs). */
const RESOURCES: [string, EntityType, string[], string[]][] = [
  ['tasks', 'task', ['project_id', 'section_id', 'parent_id', 'assignee_id'], ['complete', 'uncomplete', 'move', 'duplicate']],
  ['projects', 'project', ['workspace_id'], ['archive', 'unarchive', 'join', 'leave']],
  ['sections', 'section', ['project_id'], ['archive', 'unarchive', 'move']],
  ['labels', 'label', [], []],
  ['comments', 'comment', ['project_id', 'task_id'], []],
  ['filters', 'filter', ['workspace_id'], []],
  ['reminders', 'reminder', ['task_id', 'project_id'], []],
];

export function restRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const { db, store } = app;

  const settings = (req: FastifyRequest) => store.get('user_settings', req.user.id)!;
  const context = (req: FastifyRequest) => nowContext(now(), settings(req));
  const jsonBody = (req: FastifyRequest): Args => {
    const value = req.body ?? {};
    if (typeof value !== 'object' || Array.isArray(value)) throw invalid('The body must be a JSON object');
    return value as Args;
  };
  const language = (req: FastifyRequest, value: unknown): Lang => {
    if (value === undefined) return settings(req).lang;
    if (value !== 'de' && value !== 'en') throw invalid('lang must be de or en');
    return value;
  };

  /** Convenience for tasks and reminders: {"due_string": "every monday 9:00", "due_lang": "en"} instead of a complete due object. */
  const withDue = (req: FastifyRequest): Args => {
    const { due_string, due_lang, ...args } = jsonBody(req);
    if (due_string === undefined) return args;
    if (typeof due_string !== 'string') throw invalid('due_string must be a text');
    if (args.due !== undefined) throw invalid('Use either due or due_string');
    const due = due_string === '' ? null : parseDate(due_string, language(req, due_lang), context(req));
    if (due_string !== '' && !due) throw invalid('due_string was not understood');
    return { ...args, due };
  };

  /** A project also shows its place in the personal tree of the caller, "archived for me" included. */
  const withPref = (entity: Entity, user_id: ID): Entity => {
    const pref = store.get('project_pref', `${entity.id}:${user_id}`);
    return pref ? { ...(entity as Project), parent_id: pref.parent_id, is_favorite: pref.is_favorite, is_archived: (entity as Project).is_archived || pref.is_archived } : entity;
  };
  const find = (type: EntityType, id: ID, user_id: ID) => {
    const entity = getVisible(db, user_id, type, id);
    return entity && (type === 'project' ? withPref(entity, user_id) : entity);
  };

  for (const [path, type, filters, actions] of RESOURCES) {
    const read = (req: FastifyRequest, id: ID) => {
      const entity = find(type, id, req.user.id);
      if (!entity) throw notFound(type);
      return entity;
    };

    api.get(`/${path}`, async (req) => {
      const limit = pageSize(req);
      const [after = ''] = decodeCursor(req, 1) ?? [];
      const visible = visibleScopes(db, req.user.id);
      let sql = `SELECT * FROM entity WHERE type = ? AND deleted = 0 AND checked = 0 AND id > ? AND ${VISIBLE_SQL}`;
      const params: (string | number)[] = [type, after, ...visibleParams(visible)];
      for (const field of filters) {
        const value = query(req, field);
        if (value === undefined) continue;
        sql += ` AND json_extract(data, '$.${field}') = ?`;
        params.push(value);
      }
      const label = type === 'task' ? query(req, 'label') : undefined;
      if (label !== undefined) {
        sql += ` AND EXISTS (SELECT 1 FROM json_each(data, '$.labels') l WHERE l.value = ?)`;
        params.push(label);
      }
      const rows = db.all<EntityRow>(`${sql} ORDER BY id LIMIT ?`, ...params, limit + 1);
      const page = rows.slice(0, limit);
      return { results: page.map((r) => (type === 'project' ? withPref(present(r, visible), req.user.id) : present(r, visible))), next_cursor: rows.length > limit ? encodeCursor([page.at(-1)!.id]) : null };
    });

    api.get<IdParams>(`/${path}/:id`, async (req) => read(req, req.params.id));

    api.post(`/${path}`, async (req, reply) => {
      const args = { id: randomUUID() as unknown, ...withDue(req) };
      app.run(req.user.id, req.client, [command(`${type}_add`, args)]);
      return reply.code(201).send(read(req, args.id as ID));
    });

    api.patch<IdParams>(`/${path}/:id`, async (req) => {
      app.run(req.user.id, req.client, [command(`${type}_update`, { ...withDue(req), id: req.params.id })]);
      return read(req, req.params.id);
    });

    api.delete<IdParams>(`/${path}/:id`, async (req, reply) => {
      app.run(req.user.id, req.client, [command(`${type}_delete`, { ...jsonBody(req), id: req.params.id })]);
      return reply.code(204).send();
    });

    for (const action of actions) {
      api.post<IdParams>(`/${path}/:id/${action}`, async (req) => {
        app.run(req.user.id, req.client, [command(`${type}_${action}`, { ...jsonBody(req), id: req.params.id })]);
        // After leaving a project there is nothing left to show.
        return find(type, req.params.id, req.user.id) ?? { ok: true };
      });
    }
  }

  api.post('/tasks/quick', async (req, reply) => {
    const { text, lang } = jsonBody(req);
    if (typeof text !== 'string' || !text.trim() || text.length > 20_000) throw invalid('text is required');
    const user_id = req.user.id;
    const { smart_date } = settings(req);
    const env = { store, user_id, users: knownUsers(db, user_id), ctx: context(req) };
    const projects = [...activeProjects(env).values()];
    const labels = store.list('label', { user_id });
    const q = parseQuickAdd(text, {
      lang: language(req, lang), ctx: env.ctx, smart_date, projects,
      sections: projects.flatMap((p) => store.list('section', { project_id: p.id, is_archived: false })),
      labels, users: env.users, default_project_id: inboxOf(app, user_id).id,
    });
    const id = randomUUID();
    app.run(user_id, req.client, quickAddCommands(q, id, labels.map((l) => l.name)));
    return reply.code(201).send(getVisible(db, user_id, 'task', id));
  });

  /** Filters look up many related rows per task, which is far quicker in memory than one SQLite query each. */
  const snapshot = (user_id: ID): MemoryStore => {
    const memory = new MemoryStore();
    for (const row of db.all<EntityRow>(`SELECT * FROM entity WHERE deleted = 0 AND ${VISIBLE_SQL} AND ${NOT_ARCHIVE}`, ...visibleParams(visibleScopes(db, user_id)))) {
      memory.put(row.type, parseRow(row));
    }
    return memory;
  };

  api.get('/tasks/filter', async (req) => {
    const text = query(req, 'query');
    if (!text || text.length > 1024) throw invalid('query is required, at most 1024 characters');
    const user_id = req.user.id;
    const memory = snapshot(user_id);
    try {
      return { lists: runFilter(text, language(req, query(req, 'lang')), memory.list('task', {}), { store: memory, user_id, users: knownUsers(db, user_id), ctx: context(req) }) };
    } catch (error) {
      if (error instanceof FilterError) throw invalid(error.message);
      throw error;
    }
  });

  const instant = (req: FastifyRequest, name: string, fallback: string) => {
    const value = query(req, name);
    if (value === undefined) return fallback;
    if (Number.isNaN(Date.parse(value))) throw invalid(`${name} must be a date and time`);
    return new Date(value).toISOString();
  };

  /** Newest first. `tasks` are the completed tasks the completions belong to, as far as they are still completed. */
  api.get('/completed', async (req) => {
    const limit = pageSize(req);
    const [before_at, before_id] = decodeCursor(req, 2) ?? ['9999', ''];
    const scopes = JSON.stringify(visibleScopes(db, req.user.id).full);
    let sql = `SELECT data, rev FROM entity WHERE type = 'completion' AND deleted = 0 AND scope IN (SELECT value FROM json_each(?))
      AND json_extract(data, '$.completed_at') >= ? AND json_extract(data, '$.completed_at') < ? AND (json_extract(data, '$.completed_at'), id) < (?, ?)`;
    const params: (string | number)[] = [scopes, instant(req, 'from', ''), instant(req, 'to', '9999'), before_at!, before_id!];
    for (const field of ['project_id', 'task_id', 'user_id'] as const) {
      const value = query(req, field);
      if (value === undefined) continue;
      sql += ` AND ${field} = ?`;
      params.push(value);
    }
    const parent_id = query(req, 'parent_id');
    if (parent_id !== undefined) {
      // CROSS JOIN keeps this order; otherwise SQLite reads all tasks again for every sub-task.
      const child = `type = 'task' AND deleted = 0 AND scope IN (SELECT value FROM json_each(?))`;
      sql += ` AND task_id IN (WITH RECURSIVE sub (id) AS (SELECT id FROM entity WHERE ${child} AND parent_id = ?
        UNION SELECT entity.id FROM sub CROSS JOIN entity ON entity.parent_id = sub.id WHERE ${child}) SELECT id FROM sub)`;
      params.push(scopes, parent_id, scopes);
    }
    const rows = db.all<EntityRow>(`${sql} ORDER BY json_extract(data, '$.completed_at') DESC, id DESC LIMIT ?`, ...params, limit + 1);
    const completions: Completion[] = rows.slice(0, limit).map(parseRow<'completion'>);
    const tasks = db.all<EntityRow>(
      `SELECT data, rev FROM entity WHERE type = 'task' AND deleted = 0 AND checked = 1 AND id IN (SELECT value FROM json_each(?)) AND scope IN (SELECT value FROM json_each(?))`,
      JSON.stringify(completions.map((c) => c.task_id)), scopes).map(parseRow<'task'>);
    const last = completions.at(-1);
    return { completions, tasks, next_cursor: rows.length > limit && last ? encodeCursor([last.completed_at, last.id]) : null };
  });

  api.get('/search', async (req) => {
    const q = query(req, 'q')?.trim();
    if (!q || q.length > 200) throw invalid('q is required, at most 200 characters');
    const completed = query(req, 'completed') === 'true';
    const visible = visibleScopes(db, req.user.id);
    const find = (type: EntityType, ...fields: string[]) =>
      db.all<EntityRow>(
        `SELECT * FROM entity WHERE type = ? AND deleted = 0 AND checked <= ? AND ${VISIBLE_SQL}
         AND (${fields.map((f) => `instr(fold(json_extract(data, '$.${f}')), fold(?)) > 0`).join(' OR ')}) ORDER BY checked, rev DESC LIMIT 50`,
        type, Number(completed), ...visibleParams(visible), ...fields.map(() => q)).map((row) => present(row, visible));
    return {
      tasks: find('task', 'content', 'description'), projects: find('project', 'name'), sections: find('section', 'name'),
      comments: find('comment', 'content'), labels: find('label', 'name'), filters: find('filter', 'name'),
    };
  });

  api.post('/sync', { bodyLimit: 8 * 1024 * 1024, config: { readable: true } }, async (req) => {
    const { commands } = jsonBody(req);
    if (req.token.kind === 'read' && Array.isArray(commands) && commands.length) throw new ApiError('forbidden', 'This API token is read-only');
    return sync(app, req.user.id, req.client, req.body);
  });
}

/** Everything a line of quick add means. Labels that do not exist yet are created. Also for tasks that arrive by mail. */
export function quickAddCommands(q: QuickAddResult, id: ID, known_labels: string[]): Command[] {
  return [
    ...q.labels.filter((name) => !known_labels.includes(name)).map((name) => command('label_add', { id: randomUUID(), name })),
    command('task_add', {
      id, content: q.content, description: q.description, labels: q.labels, due: q.due ?? null, deadline: q.deadline, duration: q.duration,
      ...(q.priority && { priority: q.priority }), ...(q.project && { project_id: q.project }), ...(q.section && { section_id: q.section }), ...(q.assignee && { assignee_id: q.assignee }),
    }),
    ...q.reminders.map(({ type, minute_offset, due, is_urgent, location }) => command('reminder_add', {
      id: randomUUID(), task_id: id, type, is_urgent, ...(minute_offset !== null && { minute_offset }), ...(due && { due }), ...(location && { location }),
    })),
  ];
}
