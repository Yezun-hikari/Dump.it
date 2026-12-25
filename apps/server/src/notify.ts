import { randomUUID } from 'node:crypto';
import type { ID, Notification, NotificationType } from '@dumpit/shared';
import type { AppContext } from './context.ts';
import { now } from './db.ts';
import { deliver } from './features/messaging/deliver.ts';

/** Adds an entry to the notification inbox of a user and queues push and mail. Call it inside app.transaction(). `removed`: only for user_removed_from_project. */
export function notify(app: AppContext, user_id: ID, type: NotificationType, fields: Partial<Notification>, removed?: ID): void {
  const at = now();
  const entry: Notification = {
    id: randomUUID(), created_at: at, updated_at: at, user_id, type, actor_id: null, is_unread: true,
    project_id: null, task_id: null, comment_id: null, workspace_id: null, invitation: null, text: '', ...fields,
  };
  app.store.put('notification', entry);
  deliver(app, entry, removed);
}
