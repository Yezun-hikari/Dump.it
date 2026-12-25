import type { ID, ProjectRole, Store } from '../types.ts';

const ACTIONS = {
  view: 'complete_only', comment: 'complete_only', complete: 'complete_only',
  edit_task: 'edit_only',
  add_task: 'read_write', delete_task: 'read_write', manage_sections: 'read_write', edit_project: 'read_write',
  manage_members: 'admin', manage_project: 'admin',
  delete_project: 'creator',
} as const satisfies Record<string, ProjectRole>;
export type ProjectAction = keyof typeof ACTIONS;

const RANK: Record<ProjectRole, number> = { complete_only: 0, edit_only: 1, read_write: 2, admin: 3, creator: 4 };

export const can = (role: ProjectRole, action: ProjectAction): boolean => RANK[role] >= RANK[ACTIONS[action]];

/** Role after applying the wider rights: everybody who may write in a personal project, and team admins, count as admin. */
export function projectRole(store: Store, project_id: ID, user_id: ID): ProjectRole | null {
  const member = store.get('project_member', `${project_id}:${user_id}`);
  const project = store.get('project', project_id);
  if (!member || !project) return null;
  if (project.workspace_id === null) return member.role === 'read_write' ? 'admin' : member.role;
  const team = store.get('workspace_member', `${project.workspace_id}:${user_id}`);
  return team?.role === 'admin' && member.role !== 'creator' ? 'admin' : member.role;
}
