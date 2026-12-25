import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { type Color, COLORS, type Comment, type EntityMap, type EntityType, exportProjectCsv, type ID, type Lang, LIMITS, type Project, type Store, type Task, toLocal } from '@dumpit/shared';
import { getVisible } from '../../access.ts';
import { now } from '../../db.ts';
import { invalid, notFound } from '../../errors.ts';
import { body, type IdParams, oneOf, query, str } from '../../http.ts';
import { GALLERY, type GalleryItem } from './gallery.ts';
import { command, importAsProject, importInto } from './transfer.ts';

const cells = (...values: (string | number)[]) => values.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(',');

/**
 * Plain text of the gallery as CSV. `# Section`, one task per line with two spaces per level, `> description` of the line
 * before. Behind a task ` | p1` and ` | every friday`.
 */
export function toCsv(text: string, lang: Lang): string {
  const rows: (string | number)[][] = [];
  for (const line of text.split('\n')) {
    const content = line.trim();
    if (!content) continue;
    if (content.startsWith('# ')) rows.push(['section', content.slice(2), '', '', '', '', '']);
    else if (content.startsWith('> ')) rows.at(-1)![2] = content.slice(2);
    else {
      const [name = '', ...options] = content.split(' | ');
      const priority = options.find((o) => /^p[1-4]$/.test(o))?.[1] ?? 4;
      const date = options.find((o) => !/^p[1-4]$/.test(o)) ?? '';
      rows.push(['task', name, '', priority, 1 + (line.length - line.trimStart().length) / 2, date, lang]);
    }
  }
  return [cells('TYPE', 'CONTENT', 'DESCRIPTION', 'PRIORITY', 'INDENT', 'DATE', 'DATE_LANG'), ...rows.map((r) => cells(...r))].join('\n');
}

/** One language of a gallery entry, ready to show and to use. */
const inLanguage = (item: GalleryItem, lang: Lang) => ({
  id: item.id, kind: item.projects.length > 1 ? 'setup' : 'project', category: item.category, color: item.projects[0]!.color, layout: item.projects[0]!.layout ?? 'list', ...item[lang],
  projects: item.projects.map((p) => ({ name: p[lang].name, color: p.color, layout: p.layout ?? 'list' as const, csv: toCsv(p[lang].tasks, lang) })),
  labels: item.labels?.[lang] ?? [], filters: item.filters?.[lang] ?? [],
});

/** Templates must not contain who wrote something; people can be assigned only within a team. */
function anonymous(store: Store, team: boolean): Store {
  const clean = <T extends EntityType>(type: T, row: EntityMap[T]): EntityMap[T] => {
    if (type === 'task') return { ...row, created_by_id: null, ...(!team && { assignee_id: null }) } as unknown as EntityMap[T] & Task;
    return type === 'comment' ? { ...row, author_id: null } as unknown as EntityMap[T] & Comment : row;
  };
  return {
    get: (type, id) => store.get(type, id), list: (type, where) => store.list(type, where).map((row) => clean(type, row)),
    put: () => { throw new Error('read only'); }, remove: () => { throw new Error('read only'); },
  };
}

export function templateRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const languageOf = (user_id: ID, wanted: string | undefined): Lang => {
    if (wanted !== undefined && wanted !== 'de' && wanted !== 'en') throw invalid('lang must be de or en');
    return wanted ?? app.store.get('user_settings', user_id)!.lang;
  };

  api.get('/templates/gallery', async (req) => {
    const lang = languageOf(req.user.id, query(req, 'lang'));
    return { results: GALLERY.map((item) => inLanguage(item, lang)) };
  });

  const id = str(300, 1);
  interface Use { template_id?: ID; gallery_id?: string; lang?: Lang; name?: string; color?: Color; project_id?: ID; workspace_id?: ID; parent_id?: ID }
  api.post('/templates/use', {
    schema: body({}, {
      template_id: id, gallery_id: id, lang: oneOf('de', 'en'), name: str(LIMITS.project_name, 1), color: oneOf(...Object.keys(COLORS)), project_id: id, workspace_id: id, parent_id: id,
    }),
  }, async (req, reply) => {
    const b = req.body as Use;
    if ((b.template_id === undefined) === (b.gallery_id === undefined)) throw invalid('Give either template_id or gallery_id');
    if (b.project_id && (b.workspace_id || b.parent_id || b.name || b.color)) throw invalid('An existing project keeps its name and place');
    const user = { id: req.user.id, client: req.client };
    const place = { workspace_id: b.workspace_id ?? null, parent_id: b.parent_id ?? null };
    // Checked here because the content is read before the engine sees the project.
    if (b.workspace_id && !getVisible(app.db, user.id, 'workspace', b.workspace_id)) throw notFound('Workspace');

    if (b.template_id !== undefined) {
      const template = getVisible(app.db, user.id, 'template', b.template_id);
      if (!template) throw notFound('Template');
      const target = b.project_id ? getVisible(app.db, user.id, 'project', b.project_id) : { workspace_id: place.workspace_id };
      if (!target) throw notFound('Project');
      if (template.workspace_id !== null && template.workspace_id !== target.workspace_id) throw invalid('This template can only be used in its own team');
      if (b.project_id) return { projects: [{ project_id: b.project_id, ...importInto(app, user, b.project_id, template.csv) }] };
      const { layout, color, icon, project_description: description } = template;
      return reply.code(201).send({ projects: [importAsProject(app, user, { ...place, name: b.name ?? template.name, color: b.color ?? color, icon, layout, description }, template.csv)] });
    }

    const lang = languageOf(user.id, b.lang);
    const found = GALLERY.find((item) => item.id === b.gallery_id);
    if (!found) throw notFound('Template');
    const { kind, projects, labels, filters } = inLanguage(found, lang);
    if (b.project_id) {
      if (kind === 'setup') throw invalid('A setup creates its own projects');
      return { projects: [{ project_id: b.project_id, ...importInto(app, user, b.project_id, projects[0]!.csv) }] };
    }
    if (kind === 'setup' && (b.name || b.color)) throw invalid('A setup has several projects, they cannot be named here');
    const addFilters = filters.map(([name, text]) => command('filter_add', { id: randomUUID(), name, query: text, lang }));
    return reply.code(201).send({
      projects: projects.map((p, i) => importAsProject(app, user, { ...place, name: b.name ?? p.name, color: b.color ?? p.color, layout: p.layout }, p.csv, labels, i === 0 ? addFilters : [])),
    });
  });

  const contentOf = (project: Project, user_id: ID, team: boolean, start: string) => ({
    name: project.name, project_description: project.description, color: project.color, icon: project.icon,
    layout: app.store.get('view_options', `project:${project.id}:default`)?.layout ?? 'list',
    csv: exportProjectCsv(anonymous(app.store, team), project.id, { relative_to: toLocal(start, app.store.get('user_settings', user_id)!.timezone).slice(0, 10) }),
  });

  // The content of a template is edited as a project. The template stays as it is until that project is saved.
  api.post<IdParams>('/templates/:id/edit', async (req, reply) => {
    const template = getVisible(app.db, req.user.id, 'template', req.params.id);
    if (!template) throw notFound('Template');
    const { name, workspace_id, color, icon, layout, project_description: description } = template;
    const user = { id: req.user.id, client: req.client };
    return reply.code(201).send(importAsProject(app, user, { name, workspace_id, color, icon, layout, description, access: 'restricted', template_id: template.id }, template.csv));
  });
  api.put<IdParams>('/projects/:id/template', async (req, reply) => {
    const project = getVisible(app.db, req.user.id, 'project', req.params.id);
    if (!project?.template_id) throw notFound('Project');
    // Dates count from the day the project was made, otherwise they would move a day with every day of editing.
    const team = project.workspace_id !== null && app.store.get('template', project.template_id)?.workspace_id === project.workspace_id;
    const content = contentOf(project, req.user.id, team, project.created_at);
    app.run(req.user.id, req.client, [command('template_update', { id: project.template_id, ...content }), command('project_delete', { id: project.id })]);
    return reply.code(204).send();
  });

  api.post<IdParams>('/projects/:id/template', { schema: body({ name: str(LIMITS.project_name, 1) }, { about: str(1000), workspace_id: id }) }, async (req, reply) => {
    const { name, about, workspace_id } = req.body as { name: string; about?: string; workspace_id?: ID };
    const project = getVisible(app.db, req.user.id, 'project', req.params.id);
    if (!project) throw notFound('Project');
    const { csv, ...rest } = contentOf(project, req.user.id, workspace_id !== undefined && workspace_id === project.workspace_id, now());
    const template_id = randomUUID();
    app.run(req.user.id, req.client, [command('template_add', {
      id: template_id, ...rest, name, csv, ...(about !== undefined && { about }), ...(workspace_id && { workspace_id }),
    })]);
    return reply.code(201).send(app.store.get('template', template_id));
  });
}
