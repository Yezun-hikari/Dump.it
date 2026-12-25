import { can, projectRole, type Folder, type ID, type Project } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { useEffect } from 'react';
import { api, publicUrl } from '../lib/api.ts';
import { dispatch, errorText, useSyncStatus } from '../lib/hooks.ts';
import { openOverlay } from '../lib/overlays.ts';
import { platform } from '../lib/platform.ts';
import { getRoute, navigate, routePath, viewPath } from '../lib/router.ts';
import { getClient, type ServerInfo } from '../lib/session.ts';
import { createValue } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';
import { isArchived } from '../lib/views.ts';
import { confirm, type MenuItems } from '../ui/index.ts';

export async function copyLink(path: string): Promise<void> {
  try {
    await platform.copyText(`${publicUrl()}/#${path}`);
    toast(t('shell.link_copied'));
  } catch { toast(t('common.copy_failed'), { kind: 'error' }); }
}
const features = createValue<ServerInfo['features'] | null>(null);
/** Menus are built when they open and cannot wait for the server. */
export function useLoadFeatures(): void {
  const { online } = useSyncStatus();
  useEffect(() => { if (online) api.get<ServerInfo>('/info').then((r) => features.set(r.features), () => {}); }, [online]);
}
async function createAddress(project_id: ID, kind: 'mail' | 'feed') {
  try {
    const made = await api.post<{ address?: string; url?: string }>(kind === 'mail' ? '/mail-addresses' : '/feeds', { project_id });
    openOverlay('project_address', { kind, value: (made.address ?? made.url)! });
  } catch (e) { toast(errorText(e), { kind: 'error' }); }
}
const leaveView = (id: ID) => {
  const route = getRoute();
  if (route.name === 'project' && route.id === id) navigate('/', { replace: true });
};

/** Active sub-projects, all levels. */
export function descendants(id: ID): Project[] {
  const { store, user_id } = getClient();
  return store.list('project_pref', { user_id, parent_id: id }).filter((p) => !p.is_archived)
    .flatMap((p) => [store.get('project', p.project_id) ?? [], descendants(p.project_id)].flat());
}

async function archive(p: Project) {
  const subs = p.workspace_id ? [] : descendants(p.id);
  if (await confirm({
    title: t('shell.project_archive_title', { name: p.name }), confirm: t('shell.project_archive'),
    text: <><p>{t('shell.project_archive_text')}</p>{subs.length > 0 && <p>{t('shell.project_archive_subs', { names: subs.map((s) => s.name).join(', ') })}</p>}</>,
  }) && dispatch({ type: 'project_archive', args: { id: p.id } }, { toast: t('shell.project_archived') })) leaveView(p.id);
}
async function remove(p: Project) {
  if (await confirm({ title: t('shell.project_delete_title', { name: p.name }), text: t('shell.project_delete_text'), confirm: t('shell.project_delete'), danger: true })
    && dispatch({ type: 'project_delete', args: { id: p.id } })) leaveView(p.id);
}
export async function leaveProject(p: Project) {
  if (await confirm({ title: t('shell.project_leave_title', { name: p.name }), text: t('shell.project_leave_text'), confirm: t('shell.project_leave'), danger: true })
    && dispatch({ type: 'project_leave', args: { id: p.id } })) leaveView(p.id);
}

export const folderMenuItems = (f: Folder): MenuItems => [
  { label: t('shell.project_add'), icon: 'plus', onSelect: () => openOverlay('project', { workspace_id: f.workspace_id, folder_id: f.id }) },
  { label: t('shell.folder_edit'), icon: 'edit', onSelect: () => openOverlay('name', { kind: 'folder', id: f.id }) },
  {
    label: t('shell.folder_delete'), icon: 'trash', danger: true, onSelect: () => {
      void confirm({ title: t('shell.folder_delete_title', { name: f.name }), text: t('shell.folder_delete_text'), confirm: t('common.delete'), danger: true })
        .then((yes) => { if (yes) dispatch({ type: 'folder_delete', args: { id: f.id } }); });
    },
  },
];

/** Used by the sidebar and by the header of the project view. */
export function projectMenuItems(p: Project): MenuItems {
  const { store, user_id } = getClient();
  const role = projectRole(store, p.id, user_id);
  if (!role) return [];
  const path = viewPath(p.is_inbox ? 'inbox' : `project:${p.id}`);
  const link = [
    { label: t('shell.project_link'), icon: 'link' as const, onSelect: () => { void copyLink(path); } },
    platform.native?.openWindow && { label: t('shell.project_window'), icon: 'external' as const, onSelect: () => platform.native!.openWindow!(path) },
  ];
  const transfer = [
    { label: t('shell.project_template'), icon: 'template' as const, onSelect: () => openOverlay('template_save', { project_id: p.id }) },
    can(role, 'add_task') && { label: t('shell.project_import'), icon: 'upload' as const, onSelect: () => openOverlay('project_import', { id: p.id }) },
    { label: t('shell.project_export'), icon: 'download' as const, onSelect: () => openOverlay('project_export', { id: p.id }) },
    can(role, 'add_task') && !!features.get()?.mail_to_task && { label: t('collab.menu_mail'), icon: 'envelope' as const, onSelect: () => { void createAddress(p.id, 'mail'); } },
    { label: t('collab.menu_feed'), icon: 'calendar' as const, onSelect: () => { void createAddress(p.id, 'feed'); } },
    { label: t('shell.project_activity'), icon: 'activity' as const, onSelect: () => navigate(routePath('reporting', '', { project: p.id })) },
  ];
  if (p.is_inbox) return [...link, ...transfer];
  const pref = store.get('project_pref', `${p.id}:${user_id}`);
  const shared = store.list('project_member', { project_id: p.id }).length > 1;
  const canDelete = p.workspace_id ? p.is_archived && can(role, 'manage_project') : role === 'creator';
  const canMove = p.workspace_id
    ? p.owner_id === user_id && store.get('workspace_member', `${p.workspace_id}:${user_id}`)?.role === 'admin'
    : role === 'creator' && store.list('workspace_member', { user_id }).some((m) => m.role !== 'guest');
  const archived = isArchived(p.id);
  const mayArchive = !p.workspace_id || can(role, 'manage_project');
  return [
    can(role, 'edit_project') && { label: t('common.edit'), icon: 'edit', onSelect: () => openOverlay('project', { id: p.id }) },
    { label: t(pref?.is_favorite ? 'shell.project_unfavorite' : 'shell.project_favorite'), icon: 'star', onSelect: () => { dispatch({ type: 'project_pref_update', args: { id: p.id, is_favorite: !pref?.is_favorite } }); } },
    !p.workspace_id && { label: t('shell.project_sub'), icon: 'plus', onSelect: () => openOverlay('project', { parent_id: p.id }) },
    { label: t('shell.project_share'), icon: 'person_add', onSelect: () => openOverlay('project_share', { id: p.id }) },
    ...link,
    {
      label: t('shell.project_duplicate'), icon: 'copy', onSelect: () => {
        dispatch({ type: 'project_duplicate', args: { id: p.id, new_ids: { [p.id]: crypto.randomUUID() } } }, { toast: t('shell.project_duplicated') });
      },
    },
    { separator: true },
    ...transfer,
    canMove && !archived && { label: t(p.workspace_id ? 'collab.move_personal' : 'shell.project_move'), icon: 'move', onSelect: () => openOverlay('project_move', { id: p.id }) },
    { separator: true },
    mayArchive && !archived && { label: t('shell.project_archive'), icon: 'archive', onSelect: () => { void archive(p); } },
    mayArchive && archived && { label: t('collab.restore'), icon: 'undo', onSelect: () => { dispatch({ type: 'project_unarchive', args: { id: p.id } }, { toast: t('collab.restored') }); } },
    shared && role !== 'creator' && { label: t('shell.project_leave'), icon: 'logout', onSelect: () => { void leaveProject(p); } },
    canDelete && { label: t('shell.project_delete'), icon: 'trash', danger: true, onSelect: () => { void remove(p); } },
  ];
}
