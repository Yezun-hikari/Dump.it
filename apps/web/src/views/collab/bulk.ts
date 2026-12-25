import { can, projectRole, type ID, type Store } from '@dumpit/shared';

interface Command { type: string; args: Record<string, unknown> }
export interface Bulk { commands: Command[]; done: ID[]; skipped: ID[] }

/** Personal projects bring their sub-projects along, so a sub-project needs no own command when one above it is chosen. */
function tops(store: Store, user_id: ID, ids: ID[], comes: (id: ID) => boolean): ID[] {
  const parent = (id: ID) => (store.get('project', id)?.workspace_id ? null : store.get('project_pref', `${id}:${user_id}`)?.parent_id ?? null);
  return ids.filter((id) => {
    if (comes(id)) for (let up = parent(id); up; up = parent(up)) if (ids.includes(up) && comes(up)) return false;
    return true;
  });
}
const collect = (ids: ID[], command: (id: ID) => Command | null): Bulk => {
  const all = ids.map((id) => [id, command(id)] as const);
  return { commands: all.flatMap(([, c]) => c ?? []), done: all.flatMap(([id, c]) => (c ? id : [])), skipped: all.flatMap(([id, c]) => (c ? [] : id)) };
};

/** Into a team, or into a folder of it. Projects of other teams have to become personal first and are skipped. */
export function moveProjects(store: Store, user_id: ID, ids: ID[], workspace_id: ID, folder_id: ID | null): Bulk {
  return collect(tops(store, user_id, ids, (id) => projectRole(store, id, user_id) === 'creator'), (id) => {
    const project = store.get('project', id)!;
    const role = projectRole(store, id, user_id);
    if (project.workspace_id) return project.workspace_id === workspace_id && role && can(role, 'edit_project') ? { type: 'project_update', args: { id, folder_id } } : null;
    if (role !== 'creator') return null;
    // With sub-projects it becomes a folder itself.
    const parts = store.list('project_pref', { user_id, parent_id: id }).some((p) => !p.is_archived && projectRole(store, p.project_id, user_id) === 'creator');
    return { type: 'project_move_to_workspace', args: { id, workspace_id, ...(folder_id && !parts && { folder_id }) } };
  });
}
export function archiveProjects(store: Store, user_id: ID, ids: ID[]): Bulk {
  return collect(tops(store, user_id, ids, () => true), (id) => {
    const role = projectRole(store, id, user_id);
    return role && (!store.get('project', id)!.workspace_id || can(role, 'manage_project')) ? { type: 'project_archive', args: { id } } : null;
  });
}
