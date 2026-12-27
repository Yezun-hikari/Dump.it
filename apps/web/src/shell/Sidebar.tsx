import { useDroppable } from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { COLORS, type ID, type Project, type Task } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { githubStatus, githubUnread } from '../lib/github.ts';
import { dispatch, useFilterEnv, useInbox, useList, useSettings, useVersion } from '../lib/hooks.ts';
import { openOverlay } from '../lib/overlays.ts';
import { routePath, routeView, useRoute, viewPath } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { localValue } from '../lib/store.ts';
import { teamSortItems, useTeamSort } from '../lib/teamSort.ts';
import { countOpen, favoriteViews, isArchived, tasksOrNone, viewInfo, type ViewInfo } from '../lib/views.ts';
import { Icon, IconButton, Menu, MenuButton, projectIcon, type Anchor, type MenuItems } from '../ui/index.ts';
import { dragData, type DragData } from './dnd.tsx';
import { folderMenuItems, projectMenuItems } from './projectMenu.tsx';
import { buildTeam, buildTree, isFolder } from './tree.ts';
import { usePersonalDrag, useTeamDrag } from './useTreeDrag.tsx';

/** Open sections and folders of the sidebar on this device. */
const closed = localValue<string[]>('dumpit.sidebar.closed', []);
const toggleClosed = (id: string) => closed.set(closed.get().includes(id) ? closed.get().filter((x) => x !== id) : [...closed.get(), id]);

/** Open tasks per project, plus those of Today. */
function useCounts(): Map<string, number> {
  const tasks = useList('task', { checked: false });
  const env = useFilterEnv();
  return useMemo(() => {
    const byProject = new Map<ID, Task[]>();
    for (const task of tasks) {
      const list = byProject.get(task.project_id);
      if (list) list.push(task);
      else byProject.set(task.project_id, [task]);
    }
    const counts = new Map([...byProject].map(([id, list]) => [`project:${id}`, countOpen(tasksOrNone(`project:${id}`, list, env))]));
    counts.set('today', countOpen(tasksOrNone('today', tasks, env)));
    return counts;
  }, [tasks, env]);
}

export function NavRow({ info, path = viewPath(info.view), active, count, badge, menu, before, level = 0, rowRef, className = '', ...drag }: {
  info: Pick<ViewInfo, 'title' | 'icon' | 'color' | 'view'>; path?: string; active: boolean; count?: number; menu?: () => MenuItems; before?: ReactNode; level?: number;
  badge?: { text: string; label: string }; // instead of the open tasks
  rowRef?: (el: HTMLElement | null) => void; className?: string; style?: React.CSSProperties; listeners?: object; attributes?: object;
}) {
  const [context, setContext] = useState<Anchor | null>(null);
  const { listeners, attributes, style } = drag;
  return (
    <div ref={rowRef} className={`nav-row ${active ? 'active' : ''} ${className}`} style={{ ...style, ['--level' as string]: level }}
      onContextMenu={menu && ((e) => { e.preventDefault(); setContext({ x: e.clientX, y: e.clientY }); })}>
      <a href={`#${path}`} draggable={false} data-nav="" {...attributes} {...listeners} role={undefined} aria-current={active ? 'page' : undefined}>
        <Icon name={info.icon} size={20} color={info.color && COLORS[info.color]} />
        <span className="nav-title">{info.title}</span>
        {!!count && <span className="nav-count" aria-label={t('shell.open_tasks', { n: count })}>{count}</span>}
        {badge && <span className="nav-count"><span aria-hidden="true">{badge.text}</span><span className="sr-only">{badge.label}</span></span>}
      </a>
      {menu && <MenuButton items={menu} label={`${t('common.more')}: ${info.title}`} className="nav-menu" />}
      {before}
      {context && menu && <Menu items={menu()} anchor={context} label={info.title} onClose={() => setContext(null)} />}
    </div>
  );
}

/** A view on which tasks can be dropped. */
function DropRow(props: Parameters<typeof NavRow>[0]) {
  const { info } = props;
  const data: DragData = { kind: 'nav', id: info.view, view: info.view, label: info.title };
  const { setNodeRef, isOver } = useDroppable({ id: `nav:${info.view}`, data });
  return <NavRow {...props} rowRef={setNodeRef} className={isOver ? 'drop' : ''} />;
}

function Section({ id, title, actions, children }: { id: string; title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  const open = !closed.use().includes(id);
  const name = typeof title === 'string' ? title : '';
  return (
    <section className="nav-section" aria-label={name || undefined}>
      <header>
        <h2>{title}</h2>
        {actions}
        <IconButton icon={open ? 'chevron_down' : 'chevron_right'} size={16} label={t('shell.section_toggle', { name })} aria-expanded={open} onClick={() => toggleClosed(id)} />
      </header>
      {open && children}
    </section>
  );
}

type Shown = ReturnType<typeof useTeamDrag>[number];
/** A project or folder in one of the trees. Tasks can be dropped on projects. */
function TreeRow({ kind, row, active, count, fixed = false, menu, onToggle }: { kind: string; row: Shown; active: boolean; count?: number; fixed?: boolean; menu?: () => MenuItems; onToggle(): void }) {
  const { id, item, is_collapsed } = row;
  const folder = isFolder(item);
  const data: DragData = { kind, id, label: item.name, ...(!folder && { view: `project:${id}` }) };
  const { setNodeRef, listeners, attributes, transform, transition, isDragging, isOver, active: dragged } = useSortable({ id: `${kind}:${id}`, data, disabled: { draggable: fixed } });
  const sorting = dragData(dragged)?.kind === kind;
  const look = {
    className: `${isDragging ? 'dragging' : ''} ${isOver && !sorting ? 'drop' : ''}`,
    style: { transform: transform && sorting ? `translate3d(0, ${transform.y}px, 0)` : undefined, transition },
  };
  const drag = fixed ? {} : { listeners, attributes };
  if (folder) {
    return (
      <div ref={setNodeRef} {...look} className={`nav-row nav-folder ${look.className}`}>
        <button type="button" data-nav="" {...drag.attributes} {...drag.listeners} role={undefined} aria-expanded={!is_collapsed} onClick={onToggle}><Icon name="folder" /><span className="nav-title">{item.name}</span><Icon name={is_collapsed ? 'chevron_right' : 'chevron_down'} size={16} /></button>
        {menu && <MenuButton items={menu} label={`${t('common.more')}: ${item.name}`} className="nav-menu" />}
      </div>
    );
  }
  return (
    <NavRow rowRef={setNodeRef} {...drag} {...look} active={active} count={count} level={row.shown}
      info={{ view: `project:${id}`, title: item.name, icon: projectIcon(item.icon), color: item.color }} menu={menu}
      before={row.has_children && (
        <IconButton icon={is_collapsed ? 'chevron_right' : 'chevron_down'} size={16} className="nav-toggle" aria-expanded={!is_collapsed} label={t(is_collapsed ? 'shell.expand' : 'shell.collapse')} onClick={onToggle} />
      )} />
  );
}

function ProjectTree({ projects, view, counts }: { projects: Project[]; view: string; counts: Map<string, number> }) {
  const { user_id } = getClient();
  const prefs = useList('project_pref', { user_id });
  const rows = usePersonalDrag('project', useMemo(() => buildTree(projects, prefs), [projects, prefs]));
  return (
    <SortableContext items={rows.map((r) => `project:${r.id}`)} strategy={verticalListSortingStrategy}>
      {rows.map((r) => (
        <TreeRow key={r.id} kind="project" row={r} active={view === `project:${r.id}`} count={counts.get(`project:${r.id}`)} menu={() => projectMenuItems(r.item)}
          onToggle={() => dispatch({ type: 'project_pref_update', args: { id: r.id, is_collapsed: !r.is_collapsed } })} />
      ))}
    </SortableContext>
  );
}

function Team({ id, view, projects, counts }: { id: ID; view: string; projects: Project[]; counts: Map<string, number> }) {
  const { user_id } = getClient();
  const info = viewInfo(`workspace:${id}`);
  const role = useList('workspace_member', { workspace_id: id, user_id })[0]?.role;
  const folders = useList('folder', { workspace_id: id });
  const shut = closed.use();
  const sort = useTeamSort(id);
  const kind = `team-${id}`;
  const rows = useTeamDrag(kind, buildTeam(projects, folders, shut, sort));
  const editable = role !== 'guest';
  return (
    <Section id={id} title={<a href={`#${viewPath(`workspace:${id}`)}`} data-nav="">{info.title}</a>} actions={
      <>
        <MenuButton icon="sliders" label={`${t('collab.sort')}: ${info.title}`} items={() => teamSortItems(id)} />
        {editable && (
          <MenuButton icon="plus" label={`${t('common.add')}: ${info.title}`} items={() => [
            { label: t('shell.project_add'), icon: 'hash', onSelect: () => openOverlay('project', { workspace_id: id }) },
            { label: t('shell.folder_add'), icon: 'folder', onSelect: () => openOverlay('name', { kind: 'folder', workspace_id: id }) },
          ]} />
        )}
      </>
    }>
      <SortableContext items={rows.map((r) => `${kind}:${r.id}`)} strategy={verticalListSortingStrategy}>
        {rows.map((r) => {
          const { item } = r;
          return (
            <TreeRow key={r.id} kind={kind} row={r} fixed={role !== 'admin' || sort !== 'manual'} active={view === `project:${r.id}`} count={counts.get(`project:${r.id}`)} onToggle={() => toggleClosed(r.id)}
              menu={isFolder(item) ? (editable ? () => folderMenuItems(item) : undefined) : () => projectMenuItems(item)} />
          );
        })}
      </SortableContext>
      {!rows.length && <p className="nav-empty">{t('shell.workspace_no_projects')}</p>}
    </Section>
  );
}

function GithubSection({ view }: { view: string }) {
  const route = useRoute();
  const { data } = githubStatus.use();
  const unread = githubUnread.use();
  if (!data?.connected) return null;
  const rows = ['assigned', 'mentioned', 'created', 'pulls', ...(unread?.supported ? ['unread'] : []), ...data.repos].map((id) => `github:${id}`);
  const n = unread?.count ?? 0;
  const badge = n > 0 ? { text: `${n}${unread!.has_more ? '+' : ''}`, label: t('github.n_unread', { n }) } : undefined;
  return (
    <Section id="github" title={t('github.title')}>
      {data.needs_reconnect
        ? <NavRow info={{ view: '', title: t('github.reconnect'), icon: 'warning' }} path={routePath(route.name, route.id, { ...route.query, settings: 'github' })} active={false} />
        : rows.map((v) => <NavRow key={v} info={viewInfo(v)} active={view === v} badge={v === 'github:unread' ? badge : undefined} />)}
    </Section>
  );
}

/** Pages of the sidebar that the user can hide. The Inbox and the search have fixed places. */
export const SIDEBAR_PAGES = ['inbox', 'today', 'upcoming', 'assigned', 'filters-labels', 'reporting'] as const;

/** Everything that can be navigated to: content of the sidebar, and on phones the page "Browse". */
export function NavList() {
  const { user_id } = getClient();
  const route = useRoute();
  const { sidebar } = useSettings();
  const inbox = useInbox();
  const version = useVersion('project', 'project_pref', 'project_member', 'label', 'filter', 'workspace', 'workspace_member');
  const allCounts = useCounts();
  const counts = sidebar.show_counts ? allCounts : new Map<string, number>();
  const { projects, favorites, teams } = useMemo(() => {
    const { store } = getClient();
    return {
      projects: store.list('project_member', { user_id }).flatMap((m) => store.get('project', m.project_id) ?? []).filter((p) => !isArchived(p.id)),
      favorites: favoriteViews(),
      teams: store.list('workspace_member', { user_id }).flatMap((m) => store.get('workspace', m.workspace_id) ?? []).sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [user_id, version]);
  const view = routeView(route) === `project:${inbox?.id}` ? 'inbox' : routeView(route);

  // One keyboard list: arrows move between the entries.
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || document.body.dataset.dragging) return;
    const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-nav]')];
    const i = all.indexOf(document.activeElement as HTMLElement);
    const next = all[i + (e.key === 'ArrowDown' ? 1 : -1)];
    if (i < 0 || !next) return;
    e.preventDefault();
    next.focus();
  };
  const favoriteMenu = (v: string): MenuItems => {
    const { store } = getClient();
    const id = v.slice(v.indexOf(':') + 1);
    if (v.startsWith('project:')) return projectMenuItems(store.get('project', id)!);
    const label = v.startsWith('label:') ? store.list('label', { user_id, name: id })[0]?.id : undefined;
    return [{ label: t('shell.favorite_remove'), icon: 'star', onSelect: () => { dispatch({ type: label ? 'label_update' : 'filter_update', args: { id: label ?? id, is_favorite: false } }); } }];
  };

  return (
    <nav aria-label={t('shell.navigation')} className="nav-list" onKeyDown={onKeyDown}>
      <div className="nav-section">
        {SIDEBAR_PAGES.filter((p) => !sidebar.hidden.includes(p)).map((p) => (
          <DropRow key={p} info={viewInfo(p)} active={view === p} count={p === 'inbox' ? counts.get(`project:${inbox?.id}`) : counts.get(p)}
            menu={p === 'inbox' && inbox ? () => projectMenuItems(inbox) : undefined} />
        ))}
      </div>
      {favorites.length > 0 && (
        <Section id="favorites" title={t('shell.favorites')}>
          {favorites.map((v) => <NavRow key={v} info={viewInfo(v)} active={view === v} count={counts.get(v)} menu={() => favoriteMenu(v)} />)}
        </Section>
      )}
      <GithubSection view={view} />
      <Section id="projects" title={t('shell.my_projects')} actions={
        <MenuButton icon="plus" label={t('common.add')} items={() => [
          { label: t('shell.project_add'), icon: 'hash', onSelect: () => openOverlay('project') },
          { label: t('shell.workspace_add'), icon: 'person_2', onSelect: () => openOverlay('name', { kind: 'workspace' }) },
          { label: t('views.templates'), icon: 'template', onSelect: () => { location.hash = '/templates'; } },
        ]} />
      }>
        <ProjectTree projects={projects} view={view} counts={counts} />
      </Section>
      {teams.map((w) => <Team key={w.id} id={w.id} view={view} counts={counts} projects={projects.filter((p) => p.workspace_id === w.id)} />)}
    </nav>
  );
}
