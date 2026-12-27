import { FilterError, runFilter, todayTasks, upcomingTasks, type Color, type FilterEnv, type ID, type Task } from '@dumpit/shared';
import { t, type MessageKey } from '../i18n/index.ts';
import type { IconName } from '../ui/icons.ts';
import { projectIcon } from '../ui/icons.ts';
import { getClient } from './session.ts';

/** Archived for everybody or only for me. */
export function isArchived(project_id: ID): boolean {
  const { store, user_id } = getClient();
  return !!store.get('project', project_id)?.is_archived || !!store.get('project_pref', `${project_id}:${user_id}`)?.is_archived;
}

/** Open tasks a view shows, unsorted; `arrange` sorts and groups them. An invalid filter query throws FilterError. */
export function tasksOf(view: string, tasks: Task[], env: FilterEnv): Task[] {
  const [kind, id] = [view.split(':', 1)[0], view.slice(view.indexOf(':') + 1)];
  switch (kind) {
    case 'today': return todayTasks(tasks, env);
    case 'upcoming': return upcomingTasks(tasks, env);
    case 'assigned': return runFilter('assigned to: me', 'en', tasks, env)[0]!.tasks;
    case 'project': return tasks.filter((x) => x.project_id === id && !x.checked && !(x.section_id && env.store.get('section', x.section_id)?.is_archived));
    case 'label': return runFilter('all', 'en', tasks, env)[0]!.tasks.filter((x) => x.labels.includes(id));
    case 'filter': {
      const filter = env.store.get('filter', id);
      return filter ? [...new Set(runFilter(filter.query, filter.lang, tasks, env).flatMap((l) => l.tasks))] : [];
    }
    default: return [];
  }
}
/** Same, for places without room for an error message. */
export function tasksOrNone(view: string, tasks: Task[], env: FilterEnv): Task[] {
  try { return tasksOf(view, tasks, env); } catch (e) {
    if (e instanceof FilterError) return [];
    throw e;
  }
}
/** Tasks that can be ticked; "* " marks headings. */
export const countOpen = (tasks: Task[]) => tasks.filter((x) => !x.content.startsWith('* ')).length;

export interface ViewInfo { view: string; title: string; icon: IconName; color?: Color; exists: boolean }
const FIXED: Record<string, { title: MessageKey; icon: IconName }> = {
  inbox: { title: 'views.inbox', icon: 'inbox' }, today: { title: 'views.today', icon: 'today' }, upcoming: { title: 'views.upcoming', icon: 'upcoming' },
  assigned: { title: 'views.assigned', icon: 'assigned' }, 'filters-labels': { title: 'views.filters_labels', icon: 'filter' },
  reporting: { title: 'views.reporting', icon: 'activity' }, productivity: { title: 'views.productivity', icon: 'trophy' },
  notifications: { title: 'views.notifications', icon: 'bell' }, search: { title: 'views.search', icon: 'search' },
  templates: { title: 'views.templates', icon: 'template' }, projects: { title: 'views.projects', icon: 'hash' }, browse: { title: 'views.browse', icon: 'browse' },
  github: { title: 'github.title', icon: 'issue_open' }, 'github:assigned': { title: 'github.assigned', icon: 'assigned' }, 'github:mentioned': { title: 'github.mentioned', icon: 'comment' },
  'github:created': { title: 'github.created', icon: 'edit' }, 'github:pulls': { title: 'github.pulls', icon: 'pull' }, 'github:unread': { title: 'github.unread', icon: 'bell' },
};
/** Name and icon of a view key or page. Reads the store: use it with `useVersion('project', 'filter', 'label', 'workspace')`. */
export function viewInfo(view: string): ViewInfo {
  const fixed = FIXED[view];
  if (fixed) return { view, title: t(fixed.title), icon: fixed.icon, exists: true };
  const { store, user_id } = getClient();
  const [kind, id] = [view.split(':', 1)[0], view.slice(view.indexOf(':') + 1)];
  if (kind === 'project') {
    const p = store.get('project', id);
    if (p?.is_inbox && p.owner_id === user_id) return { view, title: t('views.inbox'), icon: 'inbox', exists: true };
    return { view, title: p?.name ?? t('views.project'), icon: projectIcon(p?.icon ?? null), color: p?.color, exists: !!p };
  }
  if (kind === 'label') return { view, title: id, icon: 'label', color: store.list('label', { user_id, name: id })[0]?.color, exists: true };
  if (kind === 'filter') {
    const f = store.get('filter', id);
    return { view, title: f?.name ?? t('views.filter'), icon: 'filter', color: f?.color, exists: !!f };
  }
  if (kind === 'github') return { view, title: id, icon: 'book', exists: true };
  if (kind === 'workspace') return { view, title: store.get('workspace', id)?.name ?? t('views.workspace'), icon: 'person_2', exists: !!store.get('workspace', id) };
  return { view, title: t('views.not_found'), icon: 'warning', exists: false };
}

/** View keys of my favourites in sidebar order: projects, labels, filters. */
export function favoriteViews(): string[] {
  const { store, user_id } = getClient();
  const sorted = <T extends { order_key: string }>(rows: T[]) => rows.sort((a, b) => (a.order_key < b.order_key ? -1 : 1));
  return [
    ...sorted(store.list('project_pref', { user_id, is_favorite: true })).filter((p) => store.get('project', p.project_id) && !isArchived(p.project_id)).map((p) => `project:${p.project_id}`),
    ...sorted(store.list('label', { user_id, is_favorite: true })).map((l) => `label:${l.name}`),
    ...sorted(store.list('filter', {})).filter((f) => (f.workspace_id ? f.favorite_user_ids?.includes(user_id) : f.is_favorite)).map((f) => `filter:${f.id}`),
  ];
}
