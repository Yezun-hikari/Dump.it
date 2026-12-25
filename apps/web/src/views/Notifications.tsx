import { useState } from 'react';
import type { Notification, NotificationType } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { notificationRoute, notificationText } from '../lib/alerts.ts';
import { api, ApiError } from '../lib/api.ts';
import { dispatch, errorText, useAction, useIsMobile, useList, useUsers, useVersion } from '../lib/hooks.ts';
import { navigate, setQuery } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { localValue } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';
import { ViewHeader } from '../shell/ViewHeader.tsx';
import { Avatar, Button, EmptyState, Icon, IconButton, Tabs } from '../ui/index.ts';
import type { IconName } from '../ui/icons.ts';
import { when } from './settings/parts.tsx';
import '../styles/settings.css';
import '../styles/productivity.css';

const ICONS: Partial<Record<NotificationType, IconName>> = { karma_level: 'trophy', sync_notice: 'info' };
/** Phones come back to the tab that was used last. */
const lastTab = localValue<'unread' | 'all'>('dumpit.notifications.tab', 'unread');
const PAGE = 50;

function Item({ n }: { n: Notification }) {
  const actor = useUsers().find((u) => u.id === n.actor_id);
  const route = notificationRoute(n);
  const setUnread = (unread: boolean) => dispatch({ type: unread ? 'notification_unread' : 'notification_read', args: { id: n.id } });
  const [answer, busy] = useAction(async (accept: boolean) => {
    await api.post(`/invitations/${n.invitation!.id}/${accept ? 'accept' : 'reject'}`, {});
    await getClient().sync();
    if (accept) toast(t('notifications.accepted', { what: n.text }));
  }, (e) => {
    const gone = e instanceof ApiError && e.code === 'not_found';
    toast(gone ? t('notifications.invitation_gone') : errorText(e), { kind: 'error' });
    if (gone) setUnread(false);
  });
  const text = notificationText(n);
  const icon = ICONS[n.type];
  return (
    <li className={n.is_unread ? 'notification unread' : 'notification'}>
      {icon ? <span className="notification-icon"><Icon name={icon} /></span> : <Avatar user={actor} size={32} status={false} />}
      <div>
        {route ? <a href={`#${route}`} onClick={() => { if (n.is_unread) setUnread(false); }}>{text}</a> : <p>{text}</p>}
        <small>{n.is_unread && <span className="sr-only">{t('notifications.unread')}, </span>}<time dateTime={n.created_at}>{when(n.created_at)}</time></small>
        {n.invitation?.state === 'invited' && (
          <div className="set-actions">
            <Button variant="primary" busy={busy} onClick={() => { void answer(true); }}>{t('auth.invite_accept')}</Button>
            <Button disabled={busy} onClick={() => { void answer(false); }}>{t('auth.invite_reject')}</Button>
          </div>
        )}
        {n.invitation && n.invitation.state !== 'invited' && <p className="hint">{t(`notifications.invitation_${n.invitation.state}`)}</p>}
      </div>
      <IconButton icon={n.is_unread ? 'check' : 'envelope'} label={t(n.is_unread ? 'notifications.mark_read' : 'notifications.mark_unread')} onClick={() => setUnread(!n.is_unread)} />
    </li>
  );
}

export default function Notifications() {
  const mobile = useIsMobile();
  const [tab, setTab] = useState(mobile ? lastTab.get() : 'unread');
  const [shown, setShown] = useState(PAGE);
  useVersion('project', 'project_member', 'workspace', 'task');
  const all = [...useList('notification', { user_id: getClient().user_id })].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const unread = all.filter((n) => n.is_unread);
  const list = tab === 'unread' ? unread : all;
  return (
    <>
      <ViewHeader title={t('views.notifications')} actions={
        <>
          <IconButton icon="checkmark_line_3" label={t('notifications.read_all')} disabled={!unread.length} onClick={() => dispatch({ type: 'notification_read_all', args: {} })} />
          <IconButton icon="settings" label={t('notifications.settings')} onClick={() => setQuery({ settings: 'notifications' })} />
        </>
      } />
      <div className="page">
        <Tabs label={t('views.notifications')} value={tab} onChange={(id) => { setTab(id); lastTab.set(id); setShown(PAGE); }}
          tabs={[{ id: 'unread', label: `${t('notifications.unread')}${unread.length ? ` (${unread.length})` : ''}` }, { id: 'all', label: t('notifications.all') }]}>
          {list.length
            ? <ul className="notifications">{list.slice(0, shown).map((n) => <Item key={n.id} n={n} />)}</ul>
            : <EmptyState icon="bell" title={t(tab === 'unread' ? 'notifications.none_unread' : 'notifications.none')} text={t('notifications.none_text')}><Button onClick={() => navigate('/')}>{t('views.go_home')}</Button></EmptyState>}
          {list.length > shown && <Button onClick={() => setShown(shown + PAGE)}>{t('notifications.more')}</Button>}
        </Tabs>
      </div>
    </>
  );
}
