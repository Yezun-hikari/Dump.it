import { useEffect, useState, type KeyboardEvent } from 'react';
import { getLang, t } from '../../i18n/index.ts';
import { api, ApiError, apiUrl, publicUrl } from '../../lib/api.ts';
import { errorText, useAction, useSettings, useSyncStatus, useUser } from '../../lib/hooks.ts';
import { openOverlay } from '../../lib/overlays.ts';
import { platform, type DumpitNative, type ShortcutId } from '../../lib/platform.ts';
import { getClient } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Button, Checkbox, confirm, Dialog, FormError, IconButton, Input, MenuButton, Select, Switch } from '../../ui/index.ts';
import { accelerator } from './accelerator.ts';
import { Group, Loaded, Note, Row, Rows, save, SecretDialog, useInfo, useRemote, when } from './parts.tsx';

// ---------- administration ----------
interface AdminSettings { registration: 'open' | 'invite' | 'closed'; public_projects: boolean }
interface AdminUser { id: string; email: string; name: string; is_admin: boolean; is_disabled: boolean; two_factor: boolean; created_at: string; last_used_at: string | null }
interface Backup { id: string; created_at: string; size: number; files: number }

function UserDialog({ onClose, onDone }: { onClose(): void; onDone(link: string): void }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [lang, setLang] = useState(getLang());
  const [admin, setAdmin] = useState(false);
  const [error, setError] = useState('');
  const [create, busy] = useAction(async () => {
    setError('');
    onDone((await api.post<{ reset_link: string }>('/admin/users', { email: email.trim(), name: name.trim(), lang, is_admin: admin })).reset_link);
  }, (e) => setError(e instanceof ApiError && e.code === 'conflict' ? t('auth.email_taken') : errorText(e)));
  return (
    <Dialog title={t('settings.user_add')} size="s" onClose={onClose} onSubmit={() => { void create(); }} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" busy={busy}>{t('settings.create')}</Button></>
    }>
      <p>{t('settings.user_add_text')}</p>
      <FormError>{error}</FormError>
      <Input label={t('common.name')} value={name} required autoFocus maxLength={100} autoComplete="off" onChange={(e) => setName(e.target.value)} />
      <Input label={t('auth.email')} type="email" value={email} required autoComplete="off" onChange={(e) => setEmail(e.target.value)} />
      <Select label={t('settings.language')} value={lang} options={[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }]} onChange={setLang} />
      <Checkbox label={t('settings.user_admin')} checked={admin} onChange={setAdmin} />
    </Dialog>
  );
}

function Users() {
  const me = useUser().id;
  const users = useRemote<{ results: AdminUser[] }>('/admin/users');
  const [adding, setAdding] = useState(false);
  const [link, setLink] = useState<{ url: string; days: boolean } | null>(null);
  const [run] = useAction(async (action: () => Promise<unknown>, question?: Parameters<typeof confirm>[0]) => {
    if (question && !(await confirm(question))) return;
    await action();
    await users.reload();
  }, (e) => toast(e instanceof ApiError && e.code === 'conflict' ? t('settings.user_last_admin') : errorText(e), { kind: 'error' }));
  const patch = (u: AdminUser, change: object) => () => api.patch(`/admin/users/${u.id}`, change);
  return (
    <Group title={t('settings.users')}>
      <Loaded from={users}>{({ results }) => (
        <Rows empty="">{results.map((u) => (
          <Row key={u.id} title={u.name} meta={[u.email, u.is_admin && t('settings.user_is_admin'), u.is_disabled && t('settings.user_is_disabled'), u.two_factor && t('settings.tfa_short'), u.last_used_at ? t('settings.last_used', { time: when(u.last_used_at) }) : t('settings.never_used')].filter(Boolean).join(' · ')}>
            <MenuButton label={`${t('common.more')}: ${u.name}`} items={() => [
              { label: t('settings.user_reset'), icon: 'link', onSelect: () => { void run(async () => setLink({ url: (await api.post<{ reset_link: string }>(`/admin/users/${u.id}/reset-link`)).reset_link, days: false })); } },
              u.two_factor && { label: t('settings.user_tfa_off'), icon: 'lock', onSelect: () => { void run(patch(u, { two_factor: false }), { title: t('settings.user_tfa_title', { name: u.name }), text: t('settings.user_tfa_text'), confirm: t('settings.turn_off'), danger: true }); } },
              { label: t(u.is_admin ? 'settings.user_unadmin' : 'settings.user_make_admin'), icon: 'star', onSelect: () => { void run(patch(u, { is_admin: !u.is_admin }), { title: t(u.is_admin ? 'settings.user_unadmin_title' : 'settings.user_admin_title', { name: u.name }), text: t('settings.user_admin_text'), confirm: t('common.ok') }); } },
              u.id !== me && { label: t(u.is_disabled ? 'settings.user_enable' : 'settings.user_disable'), icon: u.is_disabled ? 'check' : 'close', onSelect: () => { void run(patch(u, { is_disabled: !u.is_disabled }), u.is_disabled ? undefined : { title: t('settings.user_disable_title', { name: u.name }), text: t('settings.user_disable_text'), confirm: t('settings.user_disable') }); } },
              u.id !== me && { label: t('common.delete'), icon: 'trash', danger: true, onSelect: () => { void run(() => api.delete(`/admin/users/${u.id}`), { title: t('settings.user_delete_title', { name: u.name }), text: t('settings.user_delete_text'), confirm: t('common.delete'), danger: true }); } },
            ]} />
          </Row>
        ))}</Rows>
      )}</Loaded>
      <div><Button icon="person_add" onClick={() => setAdding(true)}>{t('settings.user_add')}</Button></div>
      {adding && <UserDialog onClose={() => setAdding(false)} onDone={(url) => { setAdding(false); setLink({ url, days: true }); void users.reload(); }} />}
      {link && <SecretDialog title={t('settings.reset_link')} label={t('settings.reset_link')} text={t(link.days ? 'settings.reset_link_week' : 'settings.reset_link_day')} value={link.url} onClose={() => setLink(null)} />}
    </Group>
  );
}

const size = (bytes: number) => new Intl.NumberFormat(getLang(), { style: 'unit', unit: bytes < 1e6 ? 'kilobyte' : bytes < 1e9 ? 'megabyte' : 'gigabyte', maximumFractionDigits: 1 }).format(bytes / (bytes < 1e6 ? 1e3 : bytes < 1e9 ? 1e6 : 1e9));

function Backups() {
  const list = useRemote<{ results: Backup[] }>('/backups');
  const [create, creating] = useAction(async () => { await api.post('/backups'); await list.reload(); });
  // Through a link, because a backup may be too large for the memory of the page.
  const [download] = useAction(async (id: string) => {
    const { token } = await api.get<{ token: string }>(`/backups/${id}/token`);
    const href = new URL(apiUrl(`/backups/${id}`, { token }), location.href).href;
    if (platform.native) platform.openExternal(href);
    else Object.assign(document.createElement('a'), { href, download: '' }).click();
  });
  return (
    <Group title={t('settings.server_backups')} text={t('settings.server_backups_text')}>
      <Loaded from={list}>{({ results }) => (
        <Rows empty={t('settings.server_backups_none')}>{results.map((b) => (
          <Row key={b.id} title={when(b.created_at)} meta={`${size(b.size)} · ${t('settings.backup_files', { n: b.files })}`}>
            <IconButton icon="download" label={t('settings.download')} onClick={() => { void download(b.id); }} />
          </Row>
        ))}</Rows>
      )}</Loaded>
      <div><Button icon="plus" busy={creating} onClick={() => { void create(); }}>{t('settings.backup_create')}</Button></div>
    </Group>
  );
}

export function Admin() {
  const settings = useRemote<AdminSettings>('/admin/settings');
  const info = useInfo();
  const [set] = useAction(async (change: Partial<AdminSettings>) => { await api.patch('/admin/settings', change); await settings.reload(); });
  return (
    <>
      <Group title={t('settings.access')}>
        <Loaded from={settings}>{(s) => (
          <>
            <Select label={t('settings.registration')} hint={t(`settings.registration_${s.registration}_hint`)} value={s.registration} onChange={(registration) => { void set({ registration }); }}
              options={(['open', 'invite', 'closed'] as const).map((r) => ({ value: r, label: t(`settings.registration_${r}`) }))} />
            <Switch label={t('settings.public_projects')} hint={t('settings.public_projects_hint')} checked={s.public_projects} onChange={(public_projects) => { void set({ public_projects }); }} />
          </>
        )}</Loaded>
        {info && !info.features.smtp && <Note>{t('settings.admin_no_smtp')}</Note>}
      </Group>
      <Users />
      <Backups />
    </>
  );
}

// ---------- desktop ----------
const SHORTCUTS: ShortcutId[] = ['quick_add', 'ramble', 'toggle_app'];

function ShortcutField({ id, value, onChange }: { id: ShortcutId; value: string | null; onChange(value: string | null): Promise<void> }) {
  const [recording, setRecording] = useState(false);
  const onKeyDown = (e: KeyboardEvent) => {
    if (!recording || e.key === 'Tab') return;
    e.preventDefault();
    if (e.key === 'Escape') return setRecording(false);
    const keys = accelerator(e.nativeEvent);
    if (!keys) return;
    setRecording(false);
    void onChange(keys);
  };
  const label = t(`settings.global_${id}`);
  return (
    <Row title={label} meta={recording ? t('settings.shortcut_press') : undefined}>
      <button type="button" className="shortcut" aria-label={`${label}: ${value ?? t('settings.shortcut_none')}`} data-own-escape={recording ? '' : undefined}
        onClick={() => setRecording(true)} onBlur={() => setRecording(false)} onKeyDown={onKeyDown}>
        {recording ? '…' : value?.replace('CommandOrControl', t('common.key_ctrl')).replace('Shift', t('common.key_shift')).replaceAll('+', ' + ') ?? t('settings.shortcut_none')}
      </button>
      {value && <IconButton icon="close" label={t('settings.shortcut_clear', { name: label })} onClick={() => { void onChange(null); }} />}
    </Row>
  );
}

export const hasDesktopPage = (native: DumpitNative | undefined) => !!native && !!(native.getGlobalShortcuts || native.getAutostart);
export function Desktop() {
  const { native } = platform;
  const [shortcuts, setShortcuts] = useState<Record<ShortcutId, string | null> | null>(null);
  const [start, setStart] = useState<{ enabled: boolean; minimized: boolean } | null>(null);
  useEffect(() => {
    void native?.getGlobalShortcuts?.().then(setShortcuts);
    void native?.getAutostart?.().then(setStart);
  }, [native]);
  const autostart = (value: { enabled: boolean; minimized: boolean }) => { setStart(value); void native?.setAutostart?.(value); };
  return (
    <>
      {shortcuts && (
        <Group title={t('settings.global_shortcuts')} text={t('settings.global_shortcuts_text')}>
          <ul className="set-rows">{SHORTCUTS.map((id) => (
            <ShortcutField key={id} id={id} value={shortcuts[id]} onChange={async (value) => {
              if (await native?.setGlobalShortcut?.(id, value)) setShortcuts({ ...shortcuts, [id]: value });
              else toast(t('settings.shortcut_taken'), { kind: 'error' });
            }} />
          ))}</ul>
        </Group>
      )}
      {start && (
        <Group title={t('settings.autostart')}>
          <Switch label={t('settings.autostart_on')} checked={start.enabled} onChange={(enabled) => autostart({ ...start, enabled })} />
          <Switch label={t('settings.autostart_minimized')} checked={start.minimized} disabled={!start.enabled} onChange={(minimized) => autostart({ ...start, minimized })} />
        </Group>
      )}
    </>
  );
}

// ---------- about ----------
export function About() {
  const info = useInfo();
  const { onboarding } = useSettings();
  const { online, syncing, error, pending, failed, last_sync } = useSyncStatus();
  const state = syncing ? t('shell.syncing') : !online ? t('shell.offline') : error ? t('shell.sync_error') : last_sync ? t('settings.synced', { time: when(new Date(last_sync).toISOString()) }) : t('shell.not_synced');
  return (
    <>
      <Group title={t('common.app_name')} text={t('settings.about_text')}>
        <dl className="facts">
          <dt>{t('settings.server')}</dt><dd>{publicUrl()}</dd>
          <dt>{t('settings.version_server')}</dt><dd>{info?.version ?? '…'}</dd>
          {platform.native && <><dt>{t('settings.version_app')}</dt><dd>{platform.native.version} ({platform.kind})</dd></>}
          {!platform.native && <><dt>{t('settings.connection')}</dt><dd>{t(window.isSecureContext ? 'settings.connection_secure' : 'settings.connection_insecure')}</dd></>}
        </dl>
      </Group>
      <Group title={t('settings.sync')}>
        <p role="status">{state}</p>
        {pending > 0 && <p>{t('settings.sync_pending', { n: pending })}</p>}
        {failed.length > 0 && <p>{t('shell.sync_failed', { n: failed.length })} <Button variant="ghost" onClick={() => openOverlay('sync_failed')}>{t('shell.sync_details')}</Button></p>}
        <div><Button icon="sync" busy={syncing} onClick={() => { void getClient().sync(); }}>{t('shell.sync_now')}</Button></div>
      </Group>
      <Group title={t('settings.help')}>
        <div className="set-actions">
          <Button icon="keyboard" onClick={() => openOverlay('shortcuts')}>{t('shell.shortcuts')}</Button>
          {onboarding.dismissed && <Button icon="lightbulb" onClick={() => save({ onboarding: { ...onboarding, dismissed: false } })}>{t('settings.show_onboarding')}</Button>}
        </div>
      </Group>
    </>
  );
}
