import type { ID, Notification, NotificationType } from '@dumpit/shared';
import { parseStatus, type UserRow } from '../../access.ts';
import type { AppContext } from '../../context.ts';
import { type Mail, mailEnabled, sendMail } from '../../mail.ts';
import { getUser } from '../../users.ts';
import { queuePush } from './push.ts';
import { enqueue, type Sender } from './queue.ts';
import { headline, mailFooter, plainText, somebody } from './texts.ts';

/** Somebody who gets messages. An unconfirmed address may belong to a stranger, so it gets no mail. */
export function recipient(app: AppContext, user_id: ID): UserRow | undefined {
  const user = getUser(app, user_id);
  return user?.is_disabled ? undefined : user;
}

export function queueMail(app: AppContext, user: UserRow, event: string, mail: Omit<Mail, 'to'>): void {
  if (mailEnabled(app) && user.email_verified) enqueue(app, user.id, 'mail', user.id, event, mail);
}
export const sendQueuedMail: Sender = async (app, { user_id, payload }) => {
  const user = recipient(app, user_id);
  if (!user || !mailEnabled(app)) return { ok: false, gone: true };
  return (await sendMail(app, { to: user.email, ...(JSON.parse(payload) as Omit<Mail, 'to'>) })) ? { ok: true } : { ok: false, error: 'SMTP' };
};

/** Used for types that are missing in `notify.matrix`. The invitation itself already sends a mail with the link. */
const NO_PUSH: NotificationType[] = ['karma_level', 'sync_notice'];
const MAIL: NotificationType[] = ['item_assigned', 'note_added', 'share_invitation_accepted', 'workspace_invitation_accepted', 'removed_from_workspace', 'workspace_deleted'];
export const defaultChannels = (type: NotificationType) => ({ push: !NO_PUSH.includes(type), email: MAIL.includes(type) });

export const taskRoute = (id: ID) => `/?${new URLSearchParams({ task: id })}`;

/** Push and mail for a new entry of the notification inbox. Runs in the transaction that created the entry. `removed`: who was removed from the project. */
export function deliver(app: AppContext, n: Notification, removed?: ID): void {
  const { store } = app;
  const user = recipient(app, n.user_id);
  const settings = store.get('user_settings', n.user_id);
  if (!user || !settings || parseStatus(user.status)?.pause_notifications) return;
  const channels = settings.notify.matrix[n.type] ?? defaultChannels(n.type);
  const { lang } = settings;
  const name = (id: ID | null | undefined) => (id && getUser(app, id)?.name) || somebody(lang);

  const task = n.task_id ? store.get('task', n.task_id) : undefined;
  const comment = n.comment_id ? store.get('comment', n.comment_id) : undefined;
  const member = n.project_id !== null && store.get('project_member', `${n.project_id}:${n.user_id}`) !== undefined;
  const title = headline(lang, n.type, name(n.actor_id), n.text, {
    ...(n.type === 'item_assigned' && task?.assignee_id && task.assignee_id !== n.user_id && { assignee: name(task.assignee_id) }),
    ...(n.type === 'user_removed_from_project' && removed !== n.user_id && { removed: name(removed) }),
  });
  const detail = comment && (plainText(comment.content) || comment.file?.name);
  const route = task ? taskRoute(task.id) : member && n.invitation === null ? `/project/${encodeURIComponent(n.project_id!)}` : '/notifications';

  queuePush(app, user.id, { web: settings.notify.desktop && !NO_PUSH.includes(n.type), phone: channels.push }, { title, ...(detail && { body: detail }), tag: `notification:${n.id}`, route });
  if (channels.email && mailEnabled(app)) {
    const { publicUrl } = app.config;
    queueMail(app, user, n.type, { subject: title, text: [title, detail, `${publicUrl}/#${route}`, mailFooter(lang, publicUrl!)].filter(Boolean).join('\n\n') });
  }
}
