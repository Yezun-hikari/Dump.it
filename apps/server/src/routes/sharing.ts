import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AppContext } from '../context.ts';
import type { Completion, ID, Project, ProjectRole, Task, WorkspaceRole } from '@dumpit/shared';
import { dueInstant, dueLocal, nowContext } from '@dumpit/shared';
import { getVisible, toPublic, type UserRow } from '../access.ts';
import { now } from '../db.ts';
import { invalid, notFound } from '../errors.ts';
import { baseUrl, body, email, type IdParams, oneOf, str } from '../http.ts';
import { accept, cancel, close, invite, maxRole, openInvitation, pending, requireProjectAdmin, requireTeam } from '../invitations.ts';
import { getUser, joinWorkspace } from '../users.ts';

const content = ({ store }: AppContext, project_id: ID) => {
  const sections = store.list('section', { project_id, is_archived: false });
  const ids = new Set(sections.map((s) => s.id));
  return { sections, tasks: store.list('task', { project_id, checked: false }).filter((t) => t.section_id === null || ids.has(t.section_id)) };
};

/** Everything that a public link shows. */
export function publicContent(app: AppContext, token: string) {
  const project = app.store.list('project', { public_token: token })[0];
  if (!app.adminSettings().public_projects || !project || project.access !== 'public' || project.is_archived) throw notFound('Project');
  const { sections, tasks } = content(app, project.id);
  const shown = new Set<ID | null>([null, ...tasks.map((t) => t.id)]);
  return { project, sections, tasks, comments: app.store.list('comment', { project_id: project.id }).filter((c) => shown.has(c.task_id)) };
}

export function sharingRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const { db, store } = app;
  const emails = { type: 'array', items: email, minItems: 1, maxItems: 50 };
  // Every address may cause a mail.
  const mailing = { rateLimit: { max: 30, timeWindow: '1 minute' } };
  type Invite = { emails: string[]; role?: string };

  // ---------- invitations ----------
  api.post<IdParams>('/projects/:id/invite', { config: mailing, schema: body({ emails }, { role: oneOf('admin', 'read_write', 'edit_only', 'complete_only') }) }, async (req) => {
    const b = req.body as Invite;
    const { project, role } = requireProjectAdmin(app, req.params.id, req.user.id);
    if (project.is_inbox) throw invalid('The inbox cannot be shared');
    const wanted = maxRole(role, (b.role as ProjectRole | undefined) ?? project.collaborator_role_default);
    return { results: invite(app, req.user, { project_id: project.id, workspace_id: null }, b.emails, wanted, baseUrl(req)) };
  });
  api.post<IdParams>('/workspaces/:id/invite', { config: mailing, schema: body({ emails }, { role: oneOf('admin', 'member') }) }, async (req) => {
    const b = req.body as Invite;
    const { workspace } = requireTeam(app, req.params.id, req.user.id, b.role === 'admin');
    return { results: invite(app, req.user, { project_id: null, workspace_id: workspace.id }, b.emails, (b.role as WorkspaceRole | undefined) ?? 'member', baseUrl(req)) };
  });

  const projectTarget = (req: FastifyRequest<IdParams>) => ({ project_id: requireProjectAdmin(app, req.params.id, req.user.id).project.id, workspace_id: null });
  const teamTarget = (req: FastifyRequest<IdParams>) => ({ project_id: null, workspace_id: requireTeam(app, req.params.id, req.user.id).workspace.id });
  for (const [path, target] of [['projects', projectTarget], ['workspaces', teamTarget]] as const) {
    api.get<IdParams>(`/${path}/:id/invitations`, async (req) => ({ results: pending(app, target(req)) }));
    api.delete<{ Params: { id: ID; invitation_id: ID } }>(`/${path}/:id/invitations/:invitation_id`, async (req, reply) => {
      cancel(app, target(req), req.params.invitation_id);
      return reply.code(204).send();
    });
  }

  const secret = { body: { type: ['object', 'null'], properties: { secret: str(200) } } };
  const secretOf = (req: FastifyRequest) => (req.body as { secret?: string } | null)?.secret;

  /** What the page behind an invitation link shows, also before registration. */
  api.post<IdParams>('/invitations/:id/preview', { config: { public: true, rateLimit: { max: app.config.authRateLimit, timeWindow: '1 minute' } }, schema: secret }, async (req) => {
    const inv = openInvitation(app, req.params.id, null, secretOf(req));
    return {
      type: inv.project_id ? 'project' : 'workspace', email: inv.email, role: inv.role, inviter_name: getUser(app, inv.inviter_id)?.name ?? '',
      name: (inv.project_id ? store.get('project', inv.project_id) : store.get('workspace', inv.workspace_id!))!.name,
    };
  });
  for (const [action, run] of [['accept', accept], ['reject', (a: typeof app, i: Parameters<typeof accept>[1], u: UserRow) => close(a, i, u, 'rejected')]] as const) {
    api.post<IdParams>(`/invitations/:id/${action}`, { schema: secret }, async (req) =>
      app.transaction(() => {
        const inv = openInvitation(app, req.params.id, req.user, secretOf(req));
        run(app, inv, req.user);
        return { project_id: inv.project_id, workspace_id: inv.workspace_id };
      }));
  }

  /** Invite link of a team. The token itself is set with workspace_update {invite_token}. */
  api.post('/workspaces/join', { schema: body({ token: str(200, 1) }) }, async (req) => {
    const workspace = store.list('workspace', { invite_token: (req.body as { token: string }).token })[0];
    if (!workspace) throw notFound('Invitation');
    app.transaction(() => joinWorkspace(app, workspace.id, req.user.id, 'member'));
    return { workspace_id: workspace.id };
  });

  // ---------- numbers ----------
  /** Open tasks that can be completed. "* " marks the others, which would keep every project below 100 %. */
  const openTasks = (project_id: ID) => store.list('task', { project_id, checked: false }).filter((t) => !t.content.startsWith('* '));
  const counts = (project_id: ID) =>
    db.get<{ open: number; completed: number }>(
      `SELECT count(*) FILTER (WHERE checked = 0 AND json_extract(data, '$.content') NOT LIKE '* %') AS open, count(*) FILTER (WHERE checked = 1) AS completed FROM entity WHERE type = 'task' AND project_id = ? AND deleted = 0`, project_id)!;
  const progress = (c: { open: number; completed: number }) => ({ ...c, progress: c.open + c.completed ? Math.round((100 * c.completed) / (c.open + c.completed)) : 0 });
  const isOverdue = (user_id: ID) => {
    const settings = store.get('user_settings', user_id)!;
    const today = nowContext(now(), settings).now.slice(0, 10);
    return (task: Task) => {
      if (!task.due) return false;
      const local = dueLocal(task.due, settings.timezone);
      return local.time ? dueInstant(task.due, settings.timezone) < Date.now() : local.date < today;
    };
  };

  // ---------- teams ----------
  const teamProjects = (workspace_id: ID, user_id: ID) =>
    store.list('project', { workspace_id })
      .map((project) => ({ project, role: store.get('project_member', `${project.id}:${user_id}`)?.role ?? null }))
      .filter(({ project, role }) => role !== null || project.access !== 'restricted');

  api.get<IdParams>('/workspaces/:id/projects', async (req) => {
    const { workspace } = requireTeam(app, req.params.id, req.user.id);
    return {
      results: teamProjects(workspace.id, req.user.id).map(({ project, role }) => ({
        ...project, role, member_count: store.list('project_member', { project_id: project.id }).length, ...progress(counts(project.id)),
      })),
    };
  });

  api.get<IdParams>('/workspaces/:id/people', async (req) => {
    const { workspace, role: own } = requireTeam(app, req.params.id, req.user.id);
    const tasks = teamProjects(workspace.id, req.user.id).filter(({ project }) => !project.is_archived)
      .flatMap(({ project }) => openTasks(project.id));
    const overdue = isOverdue(req.user.id);
    return {
      results: store.list('workspace_member', { workspace_id: workspace.id }).map(({ user_id, role }) => {
        const assigned = tasks.filter((t) => t.assignee_id === user_id);
        return { user: toPublic(getUser(app, user_id)!), role, assigned: assigned.length, overdue: own === 'admin' ? assigned.filter(overdue).length : null };
      }),
    };
  });

  api.get<IdParams>('/workspaces/:id/insights', async (req) => {
    const { workspace } = requireTeam(app, req.params.id, req.user.id);
    return {
      results: teamProjects(workspace.id, req.user.id).filter(({ project }) => !project.is_archived)
        .map(({ project }) => ({ project_id: project.id, name: project.name, color: project.color, status: project.status, ...progress(counts(project.id)), ...health(project, req.user.id) })),
    };
  });

  /**
   * Health of a project: the share of open tasks that are overdue or were postponed three times or more.
   * Below 10 % excellent, below 25 % on_track, below 50 % at_risk, else critical. Without open tasks pending.
   */
  const health = (project: Project, user_id: ID) => {
    const overdue = isOverdue(user_id);
    const open = openTasks(project.id);
    const late = open.filter(overdue);
    const postponed = open.filter((t) => t.postponed_count >= 3);
    const at_risk = new Set([...late, ...postponed]);
    const share = at_risk.size / open.length;
    return { health: !open.length ? 'pending' : share < 0.1 ? 'excellent' : share < 0.25 ? 'on_track' : share < 0.5 ? 'at_risk' : 'critical', at_risk_count: at_risk.size, overdue_count: late.length, postponed_count: postponed.length };
  };

  // ---------- single projects ----------
  /** Members, and everybody in the team unless the project is restricted. */
  const viewable = (project_id: ID, user_id: ID): Project => {
    const project = store.get('project', project_id);
    if (project && getVisible(db, user_id, 'project', project_id)) return project;
    const team = project?.workspace_id && project.access !== 'restricted' ? store.get('workspace_member', `${project.workspace_id}:${user_id}`) : undefined;
    if (!project || !team || team.role === 'guest') throw notFound('Project');
    return project;
  };

  api.get<IdParams>('/projects/:id/preview', async (req) => {
    const project = viewable(req.params.id, req.user.id);
    return {
      project, ...content(app, project.id),
      members: store.list('project_member', { project_id: project.id }).map((m) => ({ role: m.role, user: toPublic(getUser(app, m.user_id)!) })),
    };
  });

  api.get<IdParams>('/projects/:id/insights', async (req) => {
    const project = viewable(req.params.id, req.user.id);
    const overdue = isOverdue(req.user.id);
    const open = openTasks(project.id);
    const recent: Completion[] = store.list('completion', { project_id: project.id }).sort((a, b) => (a.completed_at < b.completed_at ? 1 : -1)).slice(0, 10);
    return {
      ...progress(counts(project.id)), ...health(project, req.user.id), recently_completed: recent,
      at_risk: open.filter((t) => overdue(t) || t.postponed_count >= 3),
      assigned: store.list('project_member', { project_id: project.id }).map((m) => ({ user_id: m.user_id, open: open.filter((t) => t.assignee_id === m.user_id).length })),
    };
  });

  /** No login. Everything that could identify somebody beyond their name stays out. */
  api.get<{ Params: { token: string } }>('/public/:token', { logLevel: 'warn', config: { public: true } }, async (req) => {
    const { project, sections, tasks, comments } = publicContent(app, req.params.token);
    const name = (id: ID | null) => (id && !project.hide_collaborator_details ? getUser(app, id)?.name ?? null : null);
    const shownComment = (c: (typeof comments)[number]) => ({ id: c.id, content: c.content, file: c.file, created_at: c.created_at, author: name(c.author_id) });
    return {
      project: { name: project.name, color: project.color, icon: project.icon, description: project.description, disable_duplication: project.disable_duplication },
      layout: store.get('view_options', `project:${project.id}:default`)?.layout ?? 'list',
      comments: comments.filter((c) => c.task_id === null).map(shownComment),
      sections: sections.map(({ id, name, description, order_key }) => ({ id, name, description, order_key })),
      tasks: tasks.map((t) => ({
        id: t.id, section_id: t.section_id, parent_id: t.parent_id, content: t.content, description: t.description, priority: t.priority, labels: t.labels,
        due: t.due, deadline: t.deadline, duration: t.duration, order_key: t.order_key, assignee: name(t.assignee_id),
        comments: comments.filter((c) => c.task_id === t.id).map(shownComment),
      })),
    };
  });
}
