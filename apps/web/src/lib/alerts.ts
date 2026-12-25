import { useEffect, useRef } from 'react';
import type { Completion, Notification, NotificationType } from '@dumpit/shared';
import { t, type MessageKey } from '../i18n/index.ts';
import { useFilterEnv, useList, useSettings, useUser } from './hooks.ts';
import { plainText } from './native-sync.ts';
import { platform } from './platform.ts';
import { refreshPush } from './push.ts';
import { routePath, viewPath } from './router.ts';
import { getClient } from './session.ts';
import { leader } from './sync.ts';
import { countOpen, tasksOrNone } from './views.ts';

/** The same lists as in the server's features/messaging/deliver.ts, for types without an entry in the settings. */
const INBOX_ONLY: NotificationType[] = ['karma_level', 'sync_notice'];
const MAIL: NotificationType[] = ['item_assigned', 'note_added', 'share_invitation_accepted', 'workspace_invitation_accepted', 'removed_from_workspace', 'workspace_deleted'];
export const defaultChannels = (type: NotificationType) => ({ push: !INBOX_ONLY.includes(type), email: MAIL.includes(type) });

export function notificationText(n: Notification): string {
  const { store, user_id, meta } = getClient();
  const name = (id: string | null) => meta.users.find((u) => u.id === id)?.name || t('notifications.somebody');
  if (n.type === 'karma_level') return t('notifications.karma_level', { what: t(`productivity.level_${n.text}` as MessageKey) });
  const assignee = n.type === 'item_assigned' && n.task_id ? store.get('task', n.task_id)?.assignee_id : undefined;
  const params = { who: name(n.actor_id), what: plainText(n.text) };
  if (assignee && assignee !== user_id) return t('notifications.item_assigned_other', { ...params, assignee: name(assignee) });
  if (n.type === 'user_removed_from_project' && store.get('project_member', `${n.project_id}:${user_id}`)) return t('notifications.user_removed_other', params);
  return t(`notifications.${n.type}`, params);
}

/** Where the object of a notification is, or null when it can no longer be seen. */
export function notificationRoute(n: Notification): string | null {
  const { store, user_id } = getClient();
  if (n.type === 'karma_level') return '/productivity';
  const member = n.project_id && store.get('project_member', `${n.project_id}:${user_id}`);
  // Completed tasks are not in the store; the dialog loads them.
  if (n.task_id && member) return routePath('project', n.project_id!, { task: n.task_id });
  if (member) return viewPath(`project:${n.project_id}`);
  return n.workspace_id && store.get('workspace', n.workspace_id) ? viewPath(`workspace:${n.workspace_id}`) : null;
}

const FRESH = 10 * 60_000;
/** True when `time` ("08:00") has passed between two looks at the clock. After a longer sleep the message is out of date. */
export function hasPassed(time: string | null, before: string, now: string): boolean {
  if (!time) return false;
  const at = `${now.slice(0, 10)}T${time}:00`;
  return before < at && at <= now && Date.parse(`${now}Z`) - Date.parse(`${at}Z`) <= 50 * 60_000;
}

/**
 * Shared work, morning overview and evening review while the app is open, for devices without push messages.
 * With both, the equal tag replaces the first message by the second.
 */
export function useAlerts(completed: Completion[]): void {
  const env = useFilterEnv();
  const { status } = useUser();
  const settings = useSettings();
  const tasks = useList('task', { checked: false });
  const list = useList('notification', { user_id: env.user_id });
  const first = leader.use();
  const { now } = env.ctx;

  useEffect(refreshPush, []);

  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    const known = seen.current;
    seen.current = new Set(list.map((n) => n.id));
    if (!known || !first) return;
    if (status?.pause_notifications && (!status.ends_at || status.ends_at > new Date().toISOString())) return;
    for (const n of list) {
      if (known.has(n.id) || !n.is_unread || INBOX_ONLY.includes(n.type) || Date.now() - Date.parse(n.created_at) > FRESH) continue;
      if (!(platform.kind === 'android' ? (settings.notify.matrix[n.type] ?? defaultChannels(n.type)).push : settings.notify.desktop)) continue;
      platform.notify({ tag: `notification:${n.id}`, title: notificationText(n), route: n.invitation ? '/notifications' : notificationRoute(n) ?? '/notifications' });
    }
  }, [list, first, status, settings]);

  const last = useRef(now);
  useEffect(() => {
    const before = last.current;
    last.current = now;
    if (!first) return;
    for (const [kind, time] of [['morning', settings.morning_overview], ['evening', settings.evening_review]] as const) {
      if (!hasPassed(time, before, now)) continue;
      const n = countOpen(tasksOrNone('today', tasks, env));
      const body = kind === 'morning' ? t('notifications.morning_text', { n }) : `${t('notifications.evening_done', { n: completed.length })} ${t('notifications.evening_left', { n })}`;
      platform.notify({ tag: `${kind}:${now.slice(0, 10)}`, title: t(`notifications.${kind}`), body, route: '/today' });
    }
  }, [now, first, settings, tasks, env, completed]);
}
