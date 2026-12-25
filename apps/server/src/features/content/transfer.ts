import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  can, type Color, type Command, csvToCommands, type CsvImport, type EngineContext, type Entity, exportProjectCsv, type ID, keyBetween,
  type Layout, LIMITS, nowContext, projectRole, toLocal, type UserPublic,
} from '@dumpit/shared';
import { getVisible, knownUsers, present, VISIBLE_SQL, visibleParams, visibleScopes } from '../../access.ts';
import type { AppContext } from '../../context.ts';
import { type EntityRow, now } from '../../db.ts';
import { ApiError, invalid, notFound, statusOf } from '../../errors.ts';
import { baseUrl, type IdParams, query } from '../../http.ts';
import { inboxOf, me } from '../../sync.ts';
import { attachment, uploadedBuffer } from './files.ts';
import { decode, writeZip, type ZipInput, ZipReader } from './zip.ts';

const CSV_MB = 5;
const ARCHIVE_MB = 50;
const MAX_FILES = 1000;
const MAX_ROWS = 10_000;
const MAX_LABELS = 1000; // each one is compared with all others
const MAX_PROBLEMS = 200;

export const command = (type: string, args: Record<string, unknown>): Command => ({ uuid: randomUUID(), type, args });
export interface ImportReport { tasks: number; sections: number; comments: number; problems: CsvImport['problems']; problem_count: number }
interface Plan { commands: Command[]; layout: Layout | null; description: string; report: ImportReport }

/** Commands for a CSV file, including the labels the user does not have yet. */
function plan(app: AppContext, user_id: ID, csv: string, project_id: ID, members: UserPublic[], more_labels: string[] = []): Plan {
  const { store } = app;
  const settings = store.get('user_settings', user_id)!;
  const { commands, problems, layout, description, labels } = csvToCommands(csv, { project_id }, { now: nowContext(now(), settings), lang: settings.lang, newId: randomUUID, members });
  if (commands.length > MAX_ROWS) throw new ApiError('limit', `The file has more than ${MAX_ROWS} rows`);
  if (labels.length > MAX_LABELS) throw new ApiError('limit', `The file has more than ${MAX_LABELS} labels`);

  // Without a key the engine looks for the last place each time, which gets slow for thousands of rows.
  const last = (rows: { order_key: string }[]) => rows.reduce<string | null>((a, b) => (a === null || b.order_key > a ? b.order_key : a), null);
  let taskKey = last(store.list('task', { project_id, checked: false }).filter((t) => t.section_id === null && t.parent_id === null));
  let sectionKey = last(store.list('section', { project_id }));
  const count = { task_add: 0, section_add: 0, comment_add: 0 };
  for (const { type, args } of commands) {
    count[type as keyof typeof count]++;
    if (type === 'section_add') args.order_key = sectionKey = keyBetween(sectionKey, null);
    else if (type === 'task_add' && args.order_key === undefined) args.order_key = taskKey = keyBetween(taskKey, null);
  }
  const known = new Set(store.list('label', { user_id }).map((l) => l.name));
  return {
    commands: [...[...new Set([...more_labels, ...labels])].filter((name) => !known.has(name)).map((name) => command('label_add', { id: randomUUID(), name })), ...commands], layout, description,
    report: { tasks: count.task_add, sections: count.section_add, comments: count.comment_add, problems: problems.slice(0, MAX_PROBLEMS), problem_count: problems.length },
  };
}

type Who = { id: ID; client: EngineContext['client'] };

/** Adds the content of a CSV file to a project. All or nothing. */
export function importInto(app: AppContext, user: Who, project_id: ID, csv: string): ImportReport {
  const project = getVisible(app.db, user.id, 'project', project_id);
  const role = projectRole(app.store, project_id, user.id);
  if (!project || !role) throw notFound('Project');
  if (!can(role, 'add_task')) throw new ApiError('forbidden', 'Your role in this project does not allow this');
  const members = new Set(app.store.list('project_member', { project_id }).map((m) => m.user_id));
  const assignable = project.workspace_id !== null || members.size > 1 ? knownUsers(app.db, user.id).filter((u) => members.has(u.id)) : [];
  const { commands, report } = plan(app, user.id, csv, project_id, assignable);
  app.run(user.id, user.client, commands);
  return report;
}

export interface NewProject { name: string; color?: Color; icon?: string | null; layout?: Layout; description?: string; workspace_id?: ID | null; parent_id?: ID | null; access?: 'restricted'; template_id?: ID }
/** Creates a project from a CSV file, together with labels and `extra` commands. All or nothing. */
export function importAsProject(app: AppContext, user: Who, target: NewProject, csv: string, labels: string[] = [], extra: Command[] = []): ImportReport & { project_id: ID } {
  const id = randomUUID();
  const { workspace_id } = target;
  const workspace = workspace_id ? app.store.get('workspace', workspace_id) : undefined;
  // Editing a template must keep its assignees, so they join the project.
  const mentioned = (id: ID) => target.template_id !== undefined && csv.includes(`(${id})`);
  const members = workspace ? knownUsers(app.db, user.id).filter((u) => u.id === user.id
    || ((workspace.default_collaborator_ids.includes(u.id) || mentioned(u.id)) && ['admin', 'member'].includes(app.store.get('workspace_member', `${workspace.id}:${u.id}`)?.role ?? ''))) : [];
  const { commands, layout, description, report } = plan(app, user.id, csv, id, members, labels);
  app.run(user.id, user.client, [
    ...extra,
    command('project_add', {
      id, name: target.name, description: target.description || description, ...(target.color && { color: target.color }), ...(target.icon && { icon: target.icon }),
      ...(workspace_id && { workspace_id }), ...(target.parent_id && { parent_id: target.parent_id }),
      ...(target.access && { access: target.access }), ...(target.template_id && { template_id: target.template_id }),
    }),
    ...members.filter((u) => mentioned(u.id) && u.id !== user.id).map((u) => command('project_member_add', { id, user_id: u.id })),
    command('view_options_set', { view: `project:${id}`, everyone: true, layout: target.layout ?? layout ?? 'list' }),
    ...commands,
  ]);
  return { project_id: id, ...report };
}

// ---------- Todoist ----------
interface ProjectReport extends Partial<ImportReport> { name: string; project_id: ID | null; error: string | null }

/** `Work [2203306141].csv` in a folder or not. The name is only used as the name of the project. */
function projectName(file: string): string {
  // Names in an archive can have 64 KB, and the patterns below would need seconds for them.
  const name = file.split(/[/\\]/).at(-1)!.slice(-300).replace(/\.csv$/i, '').replace(/\s*\[\w+\]$/, '').replace(/[\x00-\x1f\x7f]/g, '').trim();
  return name.slice(0, LIMITS.project_name).trim() || 'Import';
}

export function importTodoist(app: AppContext, user: Who, name: string, data: Buffer): { projects: ProjectReport[]; skipped: { file: string; reason: string }[] } {
  const projects: ProjectReport[] = [];
  const skipped: { file: string; reason: string }[] = [];
  const messageOf = (error: unknown) => {
    if (statusOf((error as { code?: string }).code) === undefined) throw error;
    return (error as Error).message;
  };
  const add = (file: string, csv: Buffer) => {
    const title = projectName(file);
    try {
      const inbox = /^(inbox|eingang)$/i.test(title) ? inboxOf(app, user.id).id : null;
      const { project_id, ...report } = inbox
        ? { project_id: inbox, ...importInto(app, user, inbox, decode(csv)) } : importAsProject(app, user, { name: title }, decode(csv));
      projects.push({ name: title, project_id, error: null, ...report });
    } catch (error) {
      projects.push({ name: title, project_id: null, error: messageOf(error) });
    }
  };

  if (data.toString('latin1', 0, 2) !== 'PK') add(name, data);
  else {
    let left = ARCHIVE_MB * 1024 * 1024; // of unpacked data
    const zip = new ZipReader(data, MAX_FILES);
    for (const entry of zip.entries) {
      if (entry.name.endsWith('/')) continue;
      const file = entry.name.slice(0, 300);
      if (!/\.csv$/i.test(entry.name)) {
        skipped.push({ file, reason: 'Not a CSV file' });
        continue;
      }
      try {
        const max = Math.min(CSV_MB * 1024 * 1024, left);
        if (entry.size <= max) left -= entry.size; // before unpacking: a damaged entry costs the same time
        const csv = zip.read(entry, max);
        add(entry.name, csv);
      } catch (error) {
        skipped.push({ file, reason: messageOf(error) });
      }
    }
    if (!projects.length && !skipped.length) throw invalid('The ZIP file is empty');
  }
  return { projects, skipped };
}

// ---------- export ----------
const fileName = (name: string) => name.replace(/[\x00-\x1f\x7f<>:"/\\|?*]/g, '_').replace(/^\.+|[. ]+$/g, '').slice(0, 100) || 'project';

function projectCsv(app: AppContext, req: FastifyRequest, project_id: ID, relative = false): string {
  const base = baseUrl(req);
  const { timezone } = app.store.get('user_settings', req.user.id)!;
  return exportProjectCsv(app.store, project_id, {
    users: knownUsers(app.db, req.user.id), file_url: (file) => `${base}/api/v1/files/${file.id}`, ...(relative && { relative_to: toLocal(now(), timezone).slice(0, 10) }),
  });
}

/** Everything the user can see, readable for programs (JSON) and for spreadsheets (CSV). */
function* ownData(app: AppContext, req: FastifyRequest): Generator<ZipInput> {
  const { db } = app;
  const user_id = req.user.id;
  const visible = visibleScopes(db, user_id);
  const entities: Record<string, Entity[]> = {};
  for (const row of db.all<EntityRow>(`SELECT * FROM entity WHERE deleted = 0 AND ${VISIBLE_SQL} ORDER BY type, id`, ...visibleParams(visible))) (entities[row.type] ??= []).push(present(row, visible));
  yield {
    name: 'data.json', data: JSON.stringify({
      exported_at: now(), user: me(app, user_id), users: knownUsers(db, user_id), entities,
      files: db.all('SELECT id, name, size, mime, created_at FROM file WHERE user_id = ?', user_id),
      activity: db.all<{ data: string }>('SELECT id, at, type, object_id, project_id, task_id, client, data FROM activity WHERE user_id = ? ORDER BY id', user_id).map((a) => ({ ...a, data: JSON.parse(a.data) })),
      karma: db.get('SELECT points FROM karma WHERE user_id = ?', user_id) ?? null,
      karma_events: db.all('SELECT day, reason, delta, task_id, project_id FROM karma_event WHERE user_id = ? ORDER BY id', user_id),
    }, null, 1),
  };
  const names = new Set<string>();
  for (const project of entities.project ?? []) {
    const wanted = fileName((project as { name: string }).name);
    let name = wanted;
    for (let n = 2; names.has(name.toLowerCase()); n++) name = `${wanted} (${n})`;
    names.add(name.toLowerCase());
    yield { name: `projects/${name}.csv`, data: projectCsv(app, req, project.id) };
  }
}

/** `api` must have the multipart parser. */
export function transferRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const who = (req: FastifyRequest): Who => ({ id: req.user.id, client: req.client });

  api.get<IdParams>('/projects/:id/export', async (req, reply) => {
    const project = getVisible(app.db, req.user.id, 'project', req.params.id);
    if (!project) throw notFound('Project');
    const csv = projectCsv(app, req, project.id, query(req, 'relative_dates') === 'true');
    return reply.headers({ 'content-type': 'text/csv; charset=utf-8', 'content-disposition': attachment(`${fileName(project.name)}.csv`) }).send(csv);
  });
  api.post<IdParams>('/projects/:id/import', async (req) => {
    if (!getVisible(app.db, req.user.id, 'project', req.params.id)) throw notFound('Project');
    const { data } = await uploadedBuffer(req, CSV_MB);
    return importInto(app, who(req), req.params.id, decode(data));
  });
  api.post('/import/todoist', async (req) => {
    const { name, data } = await uploadedBuffer(req, ARCHIVE_MB);
    return importTodoist(app, who(req), name, data);
  });
  api.get('/export', async (req, reply) =>
    reply.headers({ 'content-type': 'application/zip', 'content-disposition': attachment(`dumpit-export-${now().slice(0, 10)}.zip`) }).send(Readable.from(writeZip(ownData(app, req)))));
}
