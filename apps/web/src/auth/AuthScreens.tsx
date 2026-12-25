import { useEffect, useState, type ReactNode } from 'react';
import { getLang, t } from '../i18n/index.ts';
import { api, ApiError, normalizeServerUrl } from '../lib/api.ts';
import { deviceTimezone, errorText } from '../lib/hooks.ts';
import { deviceName, platform } from '../lib/platform.ts';
import { getRoute, navigate, routePath, type Route } from '../lib/router.ts';
import { enter, getServer, session, setServer, type ServerInfo } from '../lib/session.ts';
import { toast } from '../lib/toast.ts';
import { useTitle } from '../shell/ViewHeader.tsx';
import { Button, FormError, Input, Logo, PasswordInput, Spinner } from '../ui/index.ts';

type Session = Parameters<typeof enter>[0];
const MIN_PASSWORD = 8;
const device = () => deviceName(navigator.userAgent, platform.kind !== 'web');
const is = (e: unknown, ...codes: string[]) => e instanceof ApiError && codes.includes(e.code);

function Card({ title, children, onSubmit }: { title: string; children: ReactNode; onSubmit?(): void }) {
  useTitle(title);
  const content = <><h1>{title}</h1>{children}</>;
  return (
    <main id="main" className="auth">
      <div className="auth-card">
        <p className="auth-brand"><Logo size={36} />{t('common.app_name')}</p>
        {onSubmit ? <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>{content}</form> : content}
        {platform.needsServerUrl && getServer() && getRoute().name !== 'server' && <p className="auth-server">{getServer()} · <a href="#/server">{t('auth.server_change')}</a></p>}
      </div>
    </main>
  );
}

/** Busy state and error text of a form. `text` translates codes that mean something special in this form. */
function useSubmit(text: (e: unknown) => string | undefined = () => undefined) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await action(); } catch (e) { setError(text(e) ?? errorText(e)); } finally { setBusy(false); }
  };
  return { busy, error, run };
}

function useServerInfo(): ServerInfo | null {
  const [info, setInfo] = useState<ServerInfo | null>(null);
  useEffect(() => { api.get<ServerInfo>('/info').then(setInfo, () => {}); }, []);
  return info;
}

/** Where to go after the login: only our own routes, because it becomes the part behind "#". */
const next = (route: Route) => (route.query.next?.startsWith('/') ? route.query.next : undefined);
async function finish(result: Session, target: string | undefined) {
  // Pages such as a project stay where they are, so that a link works after the login.
  if (target) navigate(target, { replace: true });
  await enter(result);
}
const withNext = (name: string, route: Route) => `#${routePath(name, '', { next: route.query.next })}`;

function Login({ route, expired }: { route: Route; expired: boolean }) {
  const info = useServerInfo();
  const [email, setEmail] = useState(route.query.email ?? '');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'password' | 'code'>('password');
  const { busy, error, run } = useSubmit((e) => (
    is(e, 'unauthorized') ? t('auth.wrong_login') : is(e, 'two_factor_invalid') ? t('auth.wrong_code') : undefined));
  const submit = () => run(async () => {
    let result: Session;
    try {
      result = await api.post<Session>('/auth/login', { email: email.trim(), password, device: device(), ...(step === 'code' && { code: code.trim() }) });
    } catch (e) {
      if (!is(e, 'two_factor_required')) throw e;
      return setStep('code');
    }
    await finish(result, next(route));
  });
  if (step === 'code') {
    return (
      <Card key="code" title={t('auth.code_title')} onSubmit={() => { void submit(); }}>
        <FormError>{error}</FormError>
        <Input label={t('auth.code')} hint={t('auth.code_hint')} value={code} onChange={(e) => setCode(e.target.value)} autoFocus autoComplete="one-time-code" autoCapitalize="none" required />
        <Button type="submit" variant="primary" busy={busy}>{t('common.continue')}</Button>
        <Button variant="ghost" onClick={() => { setStep('password'); setCode(''); }}>{t('common.back')}</Button>
      </Card>
    );
  }
  return (
    <Card key="password" title={t('auth.login_title')} onSubmit={() => { void submit(); }}>
      {expired && <p className="note">{t('auth.expired')}</p>}
      <FormError>{error}</FormError>
      <Input label={t('auth.email')} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus autoComplete="username" required />
      <PasswordInput label={t('auth.password')} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
      <Button type="submit" variant="primary" busy={busy}>{t('auth.login')}</Button>
      <p><a href="#/forgot">{t('auth.forgot')}</a></p>
      {(info?.registration_open || next(route)) && <p>{t('auth.no_account')} <a href={withNext('register', route)}>{t('auth.register')}</a></p>}
    </Card>
  );
}

function Register({ route }: { route: Route }) {
  const info = useServerInfo();
  const target = next(route);
  const [, page = '', id = '', token = ''] = /^\/(invite|join)(?:\/([^?]+))?\?token=([^&]+)/.exec(target ?? '') ?? [];
  const [name, setName] = useState('');
  const [email, setEmail] = useState(route.query.email ?? '');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit((e) => (
    is(e, 'conflict') ? t('auth.email_taken') : is(e, 'forbidden') ? t('auth.registration_closed') : is(e, 'invalid') ? t('auth.weak_password') : undefined));
  const submit = () => run(async () => {
    const secret = decodeURIComponent(token);
    const result = await api.post<Session>('/auth/register', {
      name: name.trim(), email: email.trim(), password, lang: getLang(), timezone: deviceTimezone(), device: device(),
      ...(page === 'invite' && { invitation: { id: decodeURIComponent(id), secret } }), ...(page === 'join' && { workspace_token: secret }),
    });
    await finish(result, '/'); // the server has accepted the invitation together with the registration
  });
  return (
    <Card title={t('auth.register_title')} onSubmit={() => { void submit(); }}>
      {info && !info.registration_open && !page && <p className="note">{t('auth.registration_closed')}</p>}
      <FormError>{error}</FormError>
      <Input label={t('auth.your_name')} value={name} onChange={(e) => setName(e.target.value)} autoFocus autoComplete="name" maxLength={100} required />
      <Input label={t('auth.email')} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
      <PasswordInput label={t('auth.password')} hint={t('auth.password_hint')} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={MIN_PASSWORD} required />
      <Button type="submit" variant="primary" busy={busy}>{t('auth.register')}</Button>
      <p>{t('auth.have_account')} <a href={withNext('login', route)}>{t('auth.login')}</a></p>
    </Card>
  );
}

function Forgot() {
  const info = useServerInfo();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useSubmit();
  return (
    <Card title={t('auth.forgot_title')} onSubmit={() => { void run(async () => { await api.post('/auth/forgot', { email: email.trim() }); setSent(true); }); }}>
      {info?.features.smtp === false ? <p>{t('auth.no_mail')}</p> : sent ? <p role="status">{t('auth.forgot_sent')}</p> : (
        <>
          <p>{t('auth.forgot_text')}</p>
          <FormError>{error}</FormError>
          <Input label={t('auth.email')} type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus autoComplete="username" required />
          <Button type="submit" variant="primary" busy={busy}>{t('auth.send_link')}</Button>
        </>
      )}
      <p><a href="#/login">{t('auth.login')}</a></p>
    </Card>
  );
}

function Reset({ route }: { route: Route }) {
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit((e) => (is(e, 'invalid') ? t('auth.weak_password') : is(e, 'not_found', 'unauthorized', 'forbidden') ? t('auth.link_invalid') : undefined));
  return (
    <Card title={t('auth.reset_title')} onSubmit={() => {
      void run(async () => {
        await api.post('/auth/reset', { token: route.query.token ?? '', password });
        toast(t('auth.reset_done'));
        navigate('/login', { replace: true });
      });
    }}>
      <FormError>{error}</FormError>
      <PasswordInput label={t('auth.new_password')} hint={t('auth.password_hint')} value={password} onChange={(e) => setPassword(e.target.value)} autoFocus autoComplete="new-password" minLength={MIN_PASSWORD} required />
      <Button type="submit" variant="primary" busy={busy}>{t('common.save')}</Button>
    </Card>
  );
}

/** A button and not automatic, because mail programs open links in advance. */
function ConfirmEmail({ route }: { route: Route }) {
  const [done, setDone] = useState(false);
  const { busy, error, run } = useSubmit((e) => (is(e, 'not_found', 'unauthorized', 'invalid') ? t('auth.link_invalid') : undefined));
  return (
    <Card title={t('auth.confirm_title')}>
      <FormError>{error}</FormError>
      {done
        ? <><p role="status">{t('auth.confirm_done')}</p><Button variant="primary" onClick={() => navigate('/', { replace: true })}>{t('auth.to_app')}</Button></>
        : <Button variant="primary" busy={busy} autoFocus onClick={() => { void run(async () => { await api.post('/auth/email/confirm', { token: route.query.token ?? '' }); setDone(true); }); }}>{t('common.continue')}</Button>}
    </Card>
  );
}

const LoginLinks = ({ route, email }: { route: Route; email?: string }) => {
  const query = { next: routePath(route.name, route.id, { token: route.query.token }), email };
  return (
    <>
      <p>{t('auth.invite_login')}</p>
      <div className="auth-actions">
        <Button variant="primary" onClick={() => navigate(routePath('login', '', query))}>{t('auth.login')}</Button>
        <Button onClick={() => navigate(routePath('register', '', query))}>{t('auth.register')}</Button>
      </div>
    </>
  );
};

interface Preview { type: 'project' | 'workspace'; email: string; inviter_name: string; name: string }
function Invite({ route }: { route: Route }) {
  const active = session.use().phase === 'active';
  const [preview, setPreview] = useState<Preview | null>(null);
  const [failed, setFailed] = useState('');
  const body = { secret: route.query.token ?? '' };
  const url = `/invitations/${encodeURIComponent(route.id)}`;
  const gone = (e: unknown) => (is(e, 'not_found', 'forbidden', 'invalid') ? t('auth.link_invalid') : undefined);
  const { busy, error, run } = useSubmit(gone);
  useEffect(() => {
    api.post<Preview>(`${url}/preview`, { secret: route.query.token ?? '' }).then(setPreview, (e: unknown) => setFailed(gone(e) ?? errorText(e)));
  }, [url, route.query.token]);
  if (!preview) {
    return <Card title={t('auth.join')}>{failed ? <><FormError>{failed}</FormError><p><a href="#/">{t('auth.to_app')}</a></p></> : <Spinner />}</Card>;
  }
  return (
    <Card title={t(`auth.invite_${preview.type}`, { name: preview.inviter_name, target: preview.name })}>
      <p>{t('auth.invite_for', { email: preview.email })}</p>
      <FormError>{error}</FormError>
      {active ? (
        <div className="auth-actions">
          <Button variant="primary" busy={busy} onClick={() => {
            void run(async () => {
              const { project_id, workspace_id } = await api.post<{ project_id: string | null; workspace_id: string | null }>(`${url}/accept`, body);
              navigate(project_id ? routePath('project', project_id) : routePath('workspace', workspace_id!), { replace: true });
            });
          }}>{t('auth.invite_accept')}</Button>
          <Button busy={busy} onClick={() => { void run(async () => { await api.post(`${url}/reject`, body); toast(t('auth.invite_rejected')); navigate('/', { replace: true }); }); }}>{t('auth.invite_reject')}</Button>
        </div>
      ) : <LoginLinks route={route} email={preview.email} />}
    </Card>
  );
}

function Join({ route }: { route: Route }) {
  const active = session.use().phase === 'active';
  const { busy, error, run } = useSubmit((e) => (is(e, 'not_found', 'forbidden', 'invalid') ? t('auth.link_invalid') : undefined));
  return (
    <Card title={t('auth.join_title')}>
      <p>{t('auth.join_text')}</p>
      <FormError>{error}</FormError>
      {active
        ? <Button variant="primary" busy={busy} onClick={() => { void run(async () => { const r = await api.post<{ workspace_id: string }>('/workspaces/join', { token: route.query.token ?? '' }); navigate(routePath('workspace', r.workspace_id), { replace: true }); }); }}>{t('auth.join')}</Button>
        : <LoginLinks route={route} />}
    </Card>
  );
}

function Server() {
  const [address, setAddress] = useState(getServer());
  const { busy, error, run } = useSubmit((e) => (is(e, 'network') ? t('auth.server_unreachable') : e instanceof TypeError ? t('common.error_bad_response') : undefined));
  const insecure = /^http:\/\/(?!localhost|127\.|\[::1\])/.test(normalizeServerUrl(address) ?? '');
  return (
    <Card title={t('auth.server_title')} onSubmit={() => {
      void run(async () => {
        const url = normalizeServerUrl(address);
        if (!url) throw new TypeError('Not an address');
        await setServer(url);
        navigate('/login', { replace: true });
      });
    }}>
      <p>{t('auth.server_text')}</p>
      <FormError>{error}</FormError>
      <Input label={t('auth.server')} hint={insecure ? t('auth.server_insecure') : undefined} value={address} onChange={(e) => setAddress(e.target.value)}
        inputMode="url" autoCapitalize="none" autoComplete="url" spellCheck={false} placeholder="https://todo.example.com" autoFocus required />
      <Button type="submit" variant="primary" busy={busy}>{t('auth.server_connect')}</Button>
    </Card>
  );
}

/** Pages that a logged-in user can open too, because they come from a link in a mail. */
export const LINK_PAGES = ['invite', 'join', 'confirm-email', 'reset'];

export function AuthScreen({ route, expired = false }: { route: Route; expired?: boolean }) {
  if (platform.needsServerUrl && !getServer()) return <Server />;
  switch (route.name) {
    case 'server': return platform.needsServerUrl ? <Server /> : <Login route={route} expired={expired} />;
    case 'register': return <Register route={route} />;
    case 'forgot': return <Forgot />;
    case 'reset': return <Reset key={route.query.token} route={route} />;
    case 'confirm-email': return <ConfirmEmail key={route.query.token} route={route} />;
    case 'invite': return <Invite key={`${route.id}${route.query.token}`} route={route} />;
    case 'join': return <Join key={route.query.token} route={route} />;
    default: return <Login route={route} expired={expired} />;
  }
}
