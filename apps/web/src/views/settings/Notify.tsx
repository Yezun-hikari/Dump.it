import { useState } from 'react';
import type { NotificationType, UserSettings } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { defaultChannels } from '../../lib/alerts.ts';
import { api } from '../../lib/api.ts';
import { errorText, useAction, useSettings } from '../../lib/hooks.ts';
import { platform } from '../../lib/platform.ts';
import { disablePush, enablePush, pushSupport, pushUser } from '../../lib/push.ts';
import { getClient } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Input, Select, Switch } from '../../ui/index.ts';
import { Group, Loaded, Note, RemoveButton, Row, Rows, save, useInfo, useRemote, when } from './parts.tsx';

interface Device { id: string; name: string; kind: 'web' | 'unifiedpush'; created_at: string; last_used_at: string | null; current: boolean }
interface TestResult { results: { id: string; name: string; ok: boolean; error?: string }[] }

function duration(minutes: number): string {
  if (minutes < 60) return t('settings.minutes', { n: minutes });
  return minutes % 1440 ? t('settings.hours', { n: minutes / 60 }) : t('settings.days', { n: minutes / 1440 });
}
/** Offers the usual values and the current one, which may come from another client. */
const durations = (values: number[], current: number | null) =>
  [...new Set([...values, ...(current === null ? [] : [current])])].sort((a, b) => a - b).map((m) => ({ value: m, label: m ? duration(m) : t('settings.at_time') }));

/** Permission of the browser or system on this device. */
function Permission() {
  const [state, setState] = useState(platform.notificationState());
  const [ask] = useAction(async () => { await platform.requestNotificationPermission(); setState(platform.notificationState()); });
  if (state === 'granted') return null;
  if (state === 'unsupported') return <Note>{t(window.isSecureContext ? 'settings.notify_unsupported' : 'settings.notify_insecure')}</Note>;
  if (state === 'denied') return <Note>{t('settings.notify_denied')}</Note>;
  return <div className="note note-action"><span>{t('settings.notify_ask')}</span><Button variant="primary" onClick={() => { void ask(); }}>{t('settings.notify_allow')}</Button></div>;
}
function MailHint() {
  const info = useInfo();
  return info && !info.features.smtp && <Note>{t('settings.no_smtp')}</Note>;
}

export function Reminders() {
  const s = useSettings();
  const device = platform.native?.device_id;
  const channel = (key: keyof UserSettings['reminder_channels']) => (
    <Switch label={t(`settings.channel_${key}`)} hint={t(`settings.channel_${key}_hint`)} checked={s.reminder_channels[key]} onChange={(on) => save({ reminder_channels: { ...s.reminder_channels, [key]: on } })} />
  );
  const [testHere] = useAction(async () => {
    if (platform.notificationState() !== 'granted' && !(await platform.requestNotificationPermission())) return toast(t('settings.notify_denied'), { kind: 'error' });
    platform.notify({ tag: 'test', title: t('common.app_name'), body: t('settings.test_text'), route: '/' });
    toast(t('settings.test_sent'));
  });
  const [testPush, testing] = useAction(async () => {
    const { results } = await api.post<TestResult>('/push/test');
    const bad = results.filter((r) => !r.ok);
    if (!results.length) toast(t('settings.test_no_device'), { kind: 'error' });
    else if (bad.length) toast(t('settings.test_failed', { names: bad.map((b) => b.name).join(', ') }), { kind: 'error' });
    else toast(t('settings.test_devices', { n: results.length }));
  });
  return (
    <>
      <Permission />
      <Group title={t('settings.channels')}>{channel('push')}{channel('desktop')}{channel('email')}<MailHint /></Group>
      <Group title={t('settings.reminder_times')}>
        <Select label={t('settings.auto_reminder')} hint={t('settings.auto_reminder_hint')} value={s.auto_reminder ?? -1} onChange={(v) => save({ auto_reminder: v < 0 ? null : v })}
          options={[{ value: -1, label: t('settings.auto_reminder_off') }, ...durations([0, 5, 10, 15, 30, 60, 120, 1440], s.auto_reminder)]} />
        <Select label={t('settings.snooze')} hint={t('settings.snooze_hint')} value={s.snooze_minutes} options={durations([5, 10, 15, 30, 60, 120], s.snooze_minutes)} onChange={(snooze_minutes) => save({ snooze_minutes })} />
      </Group>
      <Group title={t('settings.urgent')} text={t('settings.urgent_text')}>
        {device
          ? <Switch label={t('settings.urgent_here')} checked={s.urgent_device_id === device} onChange={(on) => save({ urgent_device_id: on ? device : null })} />
          : <p>{t(s.urgent_device_id ? 'settings.urgent_other' : 'settings.urgent_none')}</p>}
        {s.urgent_device_id && s.urgent_device_id !== device && <div><Button onClick={() => save({ urgent_device_id: null })}>{t('settings.urgent_clear')}</Button></div>}
      </Group>
      <Group title={t('settings.test')} text={t('settings.test_hint')}>
        <div className="set-actions">
          <Button disabled={platform.notificationState() === 'unsupported'} onClick={() => { void testHere(); }}>{t('settings.test_here')}</Button>
          <Button busy={testing} onClick={() => { void testPush(); }}>{t('settings.test_push')}</Button>
        </div>
      </Group>
    </>
  );
}

const TYPES = [
  'item_assigned', 'item_completed', 'item_uncompleted', 'note_added', 'share_invitation_sent', 'share_invitation_accepted', 'share_invitation_rejected', 'user_left_project', 'user_removed_from_project',
  'project_archived', 'project_moved', 'workspace_invitation_created', 'workspace_invitation_accepted', 'workspace_invitation_rejected', 'removed_from_workspace', 'workspace_deleted',
] as const satisfies NotificationType[];
function Matrix() {
  const { notify } = useSettings();
  const of = (type: NotificationType) => notify.matrix[type] ?? defaultChannels(type);
  return (
    <table className="matrix">
      <thead><tr><th scope="col">{t('settings.event')}</th><th scope="col">{t('settings.column_push')}</th><th scope="col">{t('settings.column_email')}</th></tr></thead>
      <tbody>
        {TYPES.map((type) => (
          <tr key={type}>
            <th scope="row">{t(`notifications.type_${type}`)}</th>
            {(['push', 'email'] as const).map((c) => {
              // The invitation itself is always sent by mail, because it contains the link.
              if (c === 'email' && (type === 'share_invitation_sent' || type === 'workspace_invitation_created')) return <td key={c}><span className="hint">{t('settings.always')}</span></td>;
              return (
                <td key={c}><label><input type="checkbox" checked={of(type)[c]} aria-label={`${t(`notifications.type_${type}`)}: ${t(`settings.column_${c}`)}`}
                  onChange={(e) => save({ notify: { ...notify, matrix: { ...notify.matrix, [type]: { ...of(type), [c]: e.target.checked } } } })} /></label></td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PushDevices() {
  const devices = useRemote<{ results: Device[] }>('/devices');
  const support = pushSupport();
  const on = pushUser.use() === getClient().user_id;
  const [toggle, busy] = useAction(async (enable: boolean) => {
    if (!enable) await disablePush();
    else if (!(await enablePush())) return toast(t('settings.notify_denied'), { kind: 'error' });
    await devices.reload();
  }, (e) => toast(e instanceof Error && 'code' in e && typeof e.code === 'string' ? errorText(e) : t('settings.push_failed'), { kind: 'error' }));
  return (
    <Group title={t('settings.push')} text={t('settings.push_text')}>
      {support === 'ok' && <Switch label={t('settings.push_here')} checked={on} disabled={busy} onChange={(v) => { void toggle(v); }} />}
      {(support === 'insecure' || support === 'unsupported') && <Note>{t(`settings.push_${support}`)}</Note>}
      <Loaded from={devices}>{({ results }) => (
        <Rows empty={t('settings.devices_none')}>{results.map((d) => (
          <Row key={d.id} title={d.name} meta={[d.current && t('settings.device_current'), t(d.kind === 'web' ? 'settings.device_web' : 'settings.device_phone'), d.last_used_at && t('settings.last_used', { time: when(d.last_used_at) })].filter(Boolean).join(' · ')}>
            <RemoveButton label={t('settings.device_remove')} title={t('settings.device_remove_title', { name: d.name })} path={`/devices/${d.id}`}
              onDone={async () => { if (d.current && support === 'ok') await disablePush(); await devices.reload(); }} />
          </Row>
        ))}</Rows>
      )}</Loaded>
    </Group>
  );
}

export function Notifications() {
  const s = useSettings();
  const time = (key: 'morning_overview' | 'evening_review', usual: string) => (
    <div className="timed">
      <Switch label={t(`settings.${key}`)} hint={t(`settings.${key}_hint`)} checked={s[key] !== null} onChange={(on) => save({ [key]: on ? usual : null })} />
      {s[key] !== null && <Input label={t('settings.time')} type="time" value={s[key]} onChange={(e) => { if (e.target.value) save({ [key]: e.target.value }); }} />}
    </div>
  );
  return (
    <>
      <Permission />
      <Group title={t('settings.shared_work')}>
        <Switch label={t('settings.notify_desktop')} hint={t('settings.notify_desktop_hint')} checked={s.notify.desktop} onChange={(desktop) => save({ notify: { ...s.notify, desktop } })} />
        <p className="set-text">{t('settings.matrix_text')}</p>
        <Matrix />
      </Group>
      <Group title={t('settings.daily')}>
        {time('morning_overview', '08:00')}
        {time('evening_review', '19:00')}
      </Group>
      <Group title={t('settings.mails')}>
        <MailHint />
        <Switch label={t('settings.daily_digest')} hint={t('settings.daily_digest_hint')} checked={s.daily_digest} onChange={(daily_digest) => save({ daily_digest })} />
        <Switch label={t('settings.new_login_alert')} hint={t('settings.new_login_alert_hint')} checked={s.new_login_alert} onChange={(new_login_alert) => save({ new_login_alert })} />
      </Group>
      <PushDevices />
    </>
  );
}
