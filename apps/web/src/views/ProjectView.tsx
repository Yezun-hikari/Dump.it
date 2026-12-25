import { useEffect, useMemo, useState } from 'react';
import type { ID, Project } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { useEntity, useFilterEnv, useInbox, useList, useSettings, useUsers, useVersion } from '../lib/hooks.ts';
import { openOverlay } from '../lib/overlays.ts';
import { navigate, routePath, setQuery } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { useShortcut } from '../lib/shortcuts.ts';
import { isArchived, tasksOf, viewInfo } from '../lib/views.ts';
import { projectMenuItems } from '../shell/projectMenu.tsx';
import { ViewHeader } from '../shell/ViewHeader.tsx';
import { Avatar, Button, Dialog, EmptyState, Icon, IconButton, InlineMarkdown, MenuButton } from '../ui/index.ts';
import type { PageProps } from './index.tsx';
import { Progress } from './collab/TeamProjects.tsx';
import { TemplateBar } from './collab/TemplateBar.tsx';
import { Loaded, useRemote } from './settings/parts.tsx';
import { CommentThread } from './task/index.ts';
import { membersOf } from './task/logic.ts';
import { useCompletedOf } from './tasks/completed.ts';
import { DisplayMenu } from './tasks/DisplayMenu.tsx';
import { mayEdit } from './tasks/host.tsx';
import { useViewOptions } from './tasks/options.ts';
import { TaskItem } from './tasks/index.ts';
import { ViewBody } from './tasks/ViewBody.tsx';
import '../styles/collab.css';

interface Insights { open: number; completed: number; health: 'pending' | 'excellent' | 'on_track' | 'at_risk' | 'critical'; at_risk: { id: ID }[]; recently_completed: { id: ID; content: string }[]; assigned: { user_id: ID; open: number }[] }

function InsightsDialog({ project, onClose }: { project: Project; onClose(): void }) {
  const { store } = getClient();
  const users = useUsers();
  const data = useRemote<Insights>(`/projects/${project.id}/insights`, useVersion('task'));
  return (
    <Dialog title={t('tasks.insights')} onClose={onClose}>
      <Loaded from={data}>{(d) => (
        <div className="insights">
          <p><Progress done={d.completed} all={d.completed + d.open} /> <span className={`health ${d.health}`}>{t(`collab.health_${d.health}`)}</span></p>
          {d.assigned.length > 1 && <><h3>{t('tasks.insight_people')}</h3><ul>{d.assigned.map((a) => { const u = users.find((x) => x.id === a.user_id); return u && <li key={u.id} className="insight-person"><Avatar user={u} size={22} status={false} />{u.name}<span>{a.open}</span></li>; })}</ul></>}
          {d.at_risk.length > 0 && <><h3>{t('tasks.insight_risk')}</h3>{d.at_risk.slice(0, 20).map(({ id }) => { const task = store.get('task', id); return task && <TaskItem key={id} task={task} showProject={false} />; })}</>}
          {d.recently_completed.length > 0 && <><h3>{t('tasks.insight_recent')}</h3><ul>{d.recently_completed.map((c) => <li key={c.id}><InlineMarkdown text={c.content} /></li>)}</ul></>}
        </div>
      )}</Loaded>
    </Dialog>
  );
}

/** Mounted before the list, so that keys with two meanings go to the focused task first. */
function ProjectShortcuts({ project, onComments, onInsights }: { project: Project; onComments(): void; onInsights(): void }) {
  useShortcut('share_project', () => openOverlay('project_share', { id: project.id }), !project.is_inbox);
  useShortcut('project_comments', onComments);
  useShortcut('toggle_insights', onInsights);
  useShortcut('project_actions', () => document.querySelector<HTMLElement>('.view-actions .project-menu')?.click());
  return null;
}

function ProjectPage({ project, comments }: { project: Project; comments: boolean }) {
  const { store, user_id } = getClient();
  const view = `project:${project.id}`;
  useVersion('project_member', 'project_pref');
  const env = useFilterEnv();
  const users = useUsers();
  useSettings();
  const { options, changed } = useViewOptions(view);
  const all = useList('task', { project_id: project.id });
  const show_completed = options.show_completed && options.layout !== 'calendar';
  const { more, load } = useCompletedOf(project.id, show_completed);
  const lists = useMemo(() => [{ title: '', tasks: show_completed ? all : tasksOf(view, all, env) }], [all, show_completed, view, env]);
  const archived = isArchived(project.id);
  // Without the right to change tasks (guests who may only comment) everything can still be opened.
  const context = useMemo(() => ({ view, project_id: project.id, readonly: archived }), [view, project.id, archived]);
  const [open, setOpen] = useState<'comments' | 'insights' | null>(comments ? 'comments' : null);
  useEffect(() => { if (comments) setOpen('comments'); }, [comments]);
  const n = useList('comment', { project_id: project.id, task_id: null }).length;
  const members = membersOf(store, project.id, users);
  const title = viewInfo(view).title;
  const close = () => { setOpen(null); if (comments) setQuery({ comment: undefined, comments: undefined }, { replace: true }); };
  return (
    <>
      <ProjectShortcuts project={project} onComments={() => setOpen('comments')} onInsights={() => setOpen('insights')} />
      <ViewHeader title={title} actions={
        <>
          {!project.is_inbox && (
            <button type="button" className="share-button" aria-label={t('shell.project_share')} data-tip={t('shell.project_share')} onClick={() => openOverlay('project_share', { id: project.id })}>
              {members.length > 1 ? members.slice(0, 3).map((u) => <Avatar key={u.id} user={u} size={24} status={false} />) : <Icon name="person_add" />}{members.length > 3 && <small>+{members.length - 3}</small>}
            </button>
          )}
          <button type="button" className="icon-btn count-button" aria-label={`${t('tasks.comments_project')}${n ? ` (${n})` : ''}`} data-tip={t('tasks.comments_project')} onClick={() => setOpen('comments')}><Icon name="comment" />{n > 0 && <small aria-hidden="true">{n}</small>}</button>
          <DisplayMenu options={options} context={context} changed={changed} />
          <MenuButton className="project-menu" label={t('common.more')} items={() => [...projectMenuItems(project), { separator: true }, { label: t('tasks.insights'), icon: 'insights', onSelect: () => setOpen('insights') }]} />
        </>
      }>
        {project.template_id && <TemplateBar project={project} />}
        {project.description && <p className="view-note"><InlineMarkdown text={project.description} /></p>}
        {archived && <p className="note archived-note">{t('tasks.archived_note')} {projectMenuItems(project).map((m) => m && 'label' in m && m.label === t('collab.restore') && <Button key="restore" variant="ghost" onClick={m.onSelect}>{m.label}</Button>)}</p>}
      </ViewHeader>
      <ViewBody lists={lists} options={options} context={context} more={more} onMore={load} empty={
        project.is_inbox && project.owner_id === user_id ? { icon: 'inbox', title: t('tasks.empty_inbox'), text: t('tasks.empty_inbox_text') }
          : { icon: 'list', title: t('tasks.empty_project'), text: !archived && mayEdit(project.id, 'add_task') ? t('tasks.add_first') : undefined }
      } />
      {open === 'comments' && <Dialog title={t('tasks.comments_project')} onClose={close} size="l"><CommentThread project_id={project.id} task_id={null} /></Dialog>}
      {open === 'insights' && <InsightsDialog project={project} onClose={close} />}
    </>
  );
}

export default function ProjectView({ route }: PageProps) {
  const inbox = useInbox();
  const other = useEntity('project', route.name === 'project' ? route.id : null);
  const project = route.name === 'inbox' ? inbox : other;
  const unknown = project ? null : route.id;
  // A link to a project of my team that I have not joined leads to its preview.
  useEffect(() => {
    const { store, user_id } = getClient();
    if (!unknown || !store.list('workspace_member', { user_id }).some((m) => m.role !== 'guest')) return;
    let active = true;
    api.get<{ project: Project }>(`/projects/${encodeURIComponent(unknown)}/preview`)
      .then((d) => { if (active) navigate(routePath('workspace', d.project.workspace_id!, { preview: unknown }), { replace: true }); }, () => {});
    return () => { active = false; };
  }, [unknown]);
  if (!project) {
    return (
      <>
        <ViewHeader title={t('views.not_found')} />
        <EmptyState icon="warning" title={t('views.not_found')} text={t('views.not_found_text')}><a className="btn btn-secondary" href="#/">{t('views.go_home')}</a></EmptyState>
      </>
    );
  }
  return <ProjectPage key={project.id} project={project} comments={(!!route.query.comment && !route.query.task) || !!route.query.comments} />;
}
