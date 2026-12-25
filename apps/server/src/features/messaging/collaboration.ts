import type { Comment, DomainEvent, EngineContext, ID, Notification, NotificationType, Project, Task, Workspace } from '@dumpit/shared';
import type { AppContext } from '../../context.ts';
import { notify } from '../../notify.ts';
import { getUser } from '../../users.ts';

type Entry = { to: (ID | null | undefined)[]; type: NotificationType; fields: Partial<Notification>; removed?: ID };

function entries(app: AppContext, { type, project_id, object_id, before, after, extra }: DomainEvent, actor: ID): Entry | null {
  const { store } = app;
  const members = () => store.list('project_member', { project_id: project_id! }).map((m) => m.user_id);
  const project = (type: NotificationType, to: ID[], removed?: ID): Entry =>
    ({ to, type, fields: { project_id, text: ((after ?? before) as Project).name }, ...(removed && { removed }) });
  const user_id = extra?.user_id as ID;
  switch (type) {
    case 'task.assigned': {
      const task = after as Task;
      if (store.get('project', task.project_id)?.template_id) return null; // editing a template gives nobody work
      return { to: [task.assignee_id, task.created_by_id], type: 'item_assigned', fields: { project_id, task_id: task.id, text: task.content } };
    }
    case 'task.completed': case 'task.uncompleted': {
      const task = before as Task;
      return { to: [task.assigned_by_id, task.assignee_id], type: type === 'task.completed' ? 'item_completed' : 'item_uncompleted', fields: { project_id, task_id: task.id, text: task.content } };
    }
    case 'comment.added': case 'comment.updated': {
      const comment = after as Comment;
      const known = (before as Comment | undefined)?.notify_user_ids ?? [];
      const text = (comment.task_id ? store.get('task', comment.task_id)?.content : store.get('project', comment.project_id)?.name) ?? '';
      return { to: comment.notify_user_ids.filter((id) => !known.includes(id)), type: 'note_added', fields: { project_id, task_id: comment.task_id, comment_id: comment.id, text } };
    }
    case 'project.left': return project('user_left_project', members());
    case 'project.member_removed': return project('user_removed_from_project', [...members(), user_id], user_id);
    // For everybody it exists only in teams, otherwise people archive for themselves.
    case 'project.archived': return extra?.for_user_id ? null : project('project_archived', members());
    case 'project.moved': return project('project_moved', members());
    case 'workspace.member_removed':
      return user_id === actor ? null : { to: [user_id], type: 'removed_from_workspace', fields: { workspace_id: object_id, text: store.get('workspace', object_id)?.name ?? '' } };
    case 'workspace.deleted': return { to: extra!.member_ids as ID[], type: 'workspace_deleted', fields: { workspace_id: object_id, text: (before as Workspace).name } };
    default: return null;
  }
}

/** Entries for the inbox of everybody concerned, never for the one who did it. */
export function notifyAbout(app: AppContext, events: DomainEvent[], ctx: EngineContext): void {
  // Completing a parent or archiving a section completes many tasks at once: one message per person is enough.
  const told = new Set<string>();
  const ordered = [...events].sort((a, b) => Number(Boolean(a.extra?.root_id)) - Number(Boolean(b.extra?.root_id)));
  app.transaction(() => {
    for (const event of ordered) {
      const entry = entries(app, event, ctx.user_id);
      if (!entry) continue;
      const batch = String(event.extra?.root_id ?? event.extra?.section_id ?? event.object_id);
      for (const id of new Set(entry.to)) {
        const key = `${id} ${entry.type} ${batch}`;
        if (!id || id === ctx.user_id || told.has(key) || !getUser(app, id)) continue;
        // A former assigner or creator may have left the project since.
        if (event.type.startsWith('task.') && !app.store.get('project_member', `${event.project_id}:${id}`)) continue;
        told.add(key);
        notify(app, id, entry.type, { actor_id: ctx.user_id, ...entry.fields }, entry.removed);
      }
    }
  });
}
