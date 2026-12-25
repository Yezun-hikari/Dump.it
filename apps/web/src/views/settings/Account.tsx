import { useMemo, useRef, useState } from 'react';
import { t } from '../../i18n/index.ts';
import { api, ApiError } from '../../lib/api.ts';
import { errorText, useAction, useUser, type Me } from '../../lib/hooks.ts';
import { openOverlay } from '../../lib/overlays.ts';
import { platform } from '../../lib/platform.ts';
import { getClient, logout } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Avatar, Button, Checkbox, Dialog, FormError, Input, PasswordInput } from '../../ui/index.ts';
import { copy, CopyField, Group, Loaded, Note, PasswordDialog, RemoveButton, Row, Rows, useInfo, useRemote, when } from './parts.tsx';
import { qrCode, qrPath } from './qr.ts';
import { activeStatus } from './Status.tsx';

interface FullMe extends Me { email_verified: boolean; two_factor: boolean; created_at: string }
interface Session { id: string; name: string; created_at: string; last_used_at: string | null; current: boolean }
type Open = 'email' | 'password' | 'setup' | 'disable' | 'codes' | 'delete' | null;
const refresh = () => { void getClient().sync(); }; // the profile arrives with the next answer

function Profile() {
  const user = useUser();
  const [name, setName] = useState(user.name);
  const file = useRef<HTMLInputElement>(null);
  const [rename, renaming] = useAction(async () => { await api.patch('/me', { name }); refresh(); toast(t('settings.saved')); });
  const [upload, uploading] = useAction(async (picture: File | null) => {
    if (picture) {
      const form = new FormData();
      form.append('file', picture, picture.name);
      await api.put('/me/avatar', form);
    } else await api.delete('/me/avatar');
    refresh();
  }, (e) => toast(e instanceof ApiError && ['invalid', 'limit'].includes(e.code) ? t('settings.avatar_invalid') : errorText(e), { kind: 'error' }));
  const status = activeStatus(user.status);
  return (
    <Group title={t('settings.profile')}>
      <div className="avatar-row">
        <Avatar user={user} size={64} status={false} />
        <div>
          <div className="set-actions">
            <Button icon="upload" busy={uploading} onClick={() => file.current!.click()}>{t('settings.avatar_upload')}</Button>
            {user.avatar_file_id && <Button variant="ghost" disabled={uploading} onClick={() => { void upload(null); }}>{t('settings.avatar_remove')}</Button>}
          </div>
          <p className="hint">{t('settings.avatar_hint')}</p>
          <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
        </div>
      </div>
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void rename(); }}>
        <Input label={t('common.name')} value={name} required maxLength={100} autoComplete="name" onChange={(e) => setName(e.target.value)} />
        <Button type="submit" busy={renaming} disabled={!name.trim() || name.trim() === user.name}>{t('common.save')}</Button>
      </form>
      <ul className="set-rows">
        <Row title={t('settings.status')} meta={status ? `${status.emoji} ${status.message}` : t('settings.status_none')}>
          <Button onClick={() => openOverlay('status')}>{t(status ? 'common.edit' : 'settings.status_set')}</Button>
        </Row>
      </ul>
    </Group>
  );
}

function EmailDialog({ code, onClose, onDone }: { code: boolean; onClose(): void; onDone(): void }) {
  const smtp = useInfo()?.features.smtp;
  const [email, setEmail] = useState('');
  const [repeat, setRepeat] = useState('');
  return (
    <PasswordDialog title={t('settings.email_change')} text={smtp === undefined ? undefined : t(smtp ? 'settings.email_text' : 'settings.email_text_no_mail')} submit={t('common.save')} code={code} onClose={onClose}
      errors={{ conflict: t('auth.email_taken'), repeat: t('settings.email_differs') }}
      action={async (credentials) => {
        if (email.trim() !== repeat.trim()) throw new ApiError(400, 'repeat', '');
        const { state } = await api.post<{ state: string }>('/auth/email', { ...credentials, email: email.trim() });
        toast(t(state === 'changed' ? 'settings.saved' : 'settings.email_sent'));
        onDone();
      }}>
      <Input label={t('settings.email_new')} type="email" required autoFocus autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <Input label={t('settings.email_repeat')} type="email" required autoComplete="off" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
    </PasswordDialog>
  );
}

function NewPasswordDialog({ code, onClose, onDone }: { code: boolean; onClose(): void; onDone(): void }) {
  const [next, setNext] = useState('');
  return (
    <PasswordDialog title={t('settings.password_change')} text={t('settings.password_text')} submit={t('common.save')} code={code} onClose={onClose} errors={{ invalid: t('auth.weak_password') }}
      action={async (credentials) => {
        await api.post('/auth/password', { ...credentials, new_password: next });
        toast(t('settings.password_done'));
        onDone();
      }}>
      <PasswordInput label={t('auth.new_password')} hint={t('auth.password_hint')} required minLength={8} autoFocus autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
    </PasswordDialog>
  );
}

function CodesDialog({ codes, onClose }: { codes: string[]; onClose(): void }) {
  const text = codes.join('\n');
  return (
    <Dialog title={t('settings.codes_title')} size="s" onClose={onClose} footer={<Button variant="primary" onClick={onClose}>{t('settings.codes_saved')}</Button>}>
      <Note>{t('settings.codes_text')}</Note>
      <ul className="codes">{codes.map((c) => <li key={c}><code>{c}</code></li>)}</ul>
      <div className="set-actions">
        <Button icon="copy" onClick={() => copy(text)}>{t('common.copy')}</Button>
        <Button icon="download" onClick={() => { void platform.saveFile('dumpit-recovery-codes.txt', new Blob([`${text}\n`], { type: 'text/plain' })); }}>{t('settings.download')}</Button>
      </div>
    </Dialog>
  );
}

function QrCode({ text, label }: { text: string; label: string }) {
  const modules = useMemo(() => qrCode(text), [text]);
  if (!modules) return null; // the key below it is enough
  const size = modules.length + 8;
  return (
    <svg className="qr" viewBox={`-4 -4 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect x="-4" y="-4" width={size} height={size} fill="#fff" /><path d={qrPath(modules)} fill="#000" />
    </svg>
  );
}

function SetupDialog({ onClose, onDone }: { onClose(): void; onDone(codes: string[]): void }) {
  const [secret, setSecret] = useState<{ secret: string; otpauth_url: string } | null>(null);
  const [code, setCode] = useState('');
  const [others, setOthers] = useState(true);
  const [error, setError] = useState('');
  const [enable, busy] = useAction(async () => {
    setError('');
    const { recovery_codes } = await api.post<{ recovery_codes: string[] }>('/auth/2fa/enable', { code: code.trim(), logout_others: others });
    onDone(recovery_codes);
  }, (e) => setError(e instanceof ApiError && e.code === 'two_factor_invalid' ? t('auth.wrong_code') : errorText(e)));
  if (!secret) {
    return <PasswordDialog title={t('settings.tfa_setup')} text={t('settings.tfa_text')} submit={t('common.continue')} code={false} onClose={onClose}
      action={async (credentials) => setSecret(await api.post('/auth/2fa/setup', credentials))} />;
  }
  return (
    <Dialog title={t('settings.tfa_setup')} size="s" onClose={onClose} onSubmit={() => { void enable(); }} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" busy={busy}>{t('settings.tfa_enable')}</Button></>
    }>
      <p>{t('settings.tfa_scan')}</p>
      <QrCode text={secret.otpauth_url} label={t('settings.tfa_qr')} />
      <CopyField label={t('settings.tfa_key')} value={secret.secret} />
      <FormError>{error}</FormError>
      <Input label={t('settings.tfa_code')} value={code} required autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" onChange={(e) => setCode(e.target.value)} />
      <Checkbox label={t('settings.tfa_others')} checked={others} onChange={setOthers} />
    </Dialog>
  );
}

function Security({ me, reload }: { me: FullMe; reload(): Promise<void> }) {
  const [open, setOpen] = useState<Open>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const sessions = useRemote<{ results: Session[] }>('/auth/sessions');
  const close = () => setOpen(null);
  const done = () => { close(); refresh(); void reload(); void sessions.reload(); };
  const common = { code: me.two_factor, onClose: close };
  return (
    <>
      <Group title={t('settings.login_data')}>
        <ul className="set-rows">
          <Row title={me.email} meta={t(me.email_verified ? 'settings.email_verified' : 'settings.email_unverified')}><Button onClick={() => setOpen('email')}>{t('settings.change')}</Button></Row>
          <Row title={t('auth.password')} meta={t('settings.password_meta')}><Button onClick={() => setOpen('password')}>{t('settings.change')}</Button></Row>
          <Row title={t('settings.tfa')} meta={t(me.two_factor ? 'settings.tfa_on' : 'settings.tfa_off')}>
            {me.two_factor && <Button onClick={() => setOpen('codes')}>{t('settings.codes_new')}</Button>}
            <Button onClick={() => setOpen(me.two_factor ? 'disable' : 'setup')}>{t(me.two_factor ? 'settings.turn_off' : 'settings.turn_on')}</Button>
          </Row>
        </ul>
      </Group>
      <Group title={t('settings.sessions')} text={t('settings.sessions_text')}>
        <Loaded from={sessions}>{({ results }) => (
          <Rows empty="">{results.map((s) => (
            <Row key={s.id} title={s.name} meta={s.current ? t('settings.session_current') : t('settings.last_used', { time: when(s.last_used_at ?? s.created_at) })}>
              {!s.current && <RemoveButton label={t('shell.logout')} title={t('settings.session_end', { name: s.name })} path={`/auth/sessions/${s.id}`} onDone={sessions.reload} />}
            </Row>
          ))}</Rows>
        )}</Loaded>
      </Group>
      <Group title={t('settings.account_delete')} text={t('settings.account_delete_text')}>
        <div><Button variant="danger" onClick={() => setOpen('delete')}>{t('settings.account_delete')}</Button></div>
      </Group>

      {open === 'email' && <EmailDialog {...common} onDone={done} />}
      {open === 'password' && <NewPasswordDialog {...common} onDone={done} />}
      {open === 'setup' && <SetupDialog onClose={close} onDone={(list) => { setCodes(list); done(); }} />}
      {open === 'disable' && <PasswordDialog {...common} title={t('settings.tfa_disable')} text={t('settings.tfa_disable_text')} submit={t('settings.turn_off')} danger
        action={async (c) => { await api.post('/auth/2fa/disable', c); done(); }} />}
      {open === 'codes' && <PasswordDialog {...common} title={t('settings.codes_new')} text={t('settings.codes_new_text')} submit={t('common.continue')}
        action={async (c) => { setCodes((await api.post<{ recovery_codes: string[] }>('/auth/recovery-codes', c)).recovery_codes); done(); }} />}
      {open === 'delete' && <PasswordDialog {...common} title={t('settings.account_delete')} text={t('settings.account_delete_sure')} submit={t('settings.account_delete')} danger errors={{ conflict: t('settings.account_last_admin') }}
        action={async (c) => { await api.delete('/auth/account', c); await logout(); }} />}
      {codes && <CodesDialog codes={codes} onClose={() => setCodes(null)} />}
    </>
  );
}

export function Account() {
  const me = useRemote<FullMe>('/me', useUser().email);
  return (
    <>
      <Profile />
      <Loaded from={me}>{(data) => <Security me={data} reload={me.reload} />}</Loaded>
    </>
  );
}
