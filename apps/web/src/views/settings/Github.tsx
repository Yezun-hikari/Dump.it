import { useEffect, useRef, useState } from 'react';
import { GITHUB_LIMITS, GITHUB_REPO, type GithubDevice, type GithubDevicePoll, type GithubRepo, type GithubStatus } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api, ApiError } from '../../lib/api.ts';
import { githubErrorText, githubFailed, githubStatus, githubUsable, loadGithubStatus, noteGithubError, setGithubStatus } from '../../lib/github.ts';
import { errorText, useAction } from '../../lib/hooks.ts';
import { platform } from '../../lib/platform.ts';
import { Button, Checkbox, confirm, Dialog, FormError, Icon, InlineMarkdown, Input, PasswordInput, Spinner } from '../../ui/index.ts';
import { useDebounced } from '../github/parts.tsx';
import { copy, Group, Loaded, Note, Row, useRemote } from './parts.tsx';

function DeviceDialog({ onClose }: { onClose(): void }) {
  const [device, setDevice] = useState<GithubDevice | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const done = useRef(onClose);
  useEffect(() => { done.current = onClose; });
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    setDevice(null);
    setError(null);
    const fail = (e: unknown) => { if (active) setError(e); };
    const connected = (status: GithubStatus) => {
      setGithubStatus(status); // also when the dialog was closed meanwhile: the server is connected now
      if (active) done.current();
    };
    const wait = (seconds: number) => {
      if (!active) return;
      timer = setTimeout(() => {
        api.post<GithubDevicePoll>('/github/device/poll').then((r) => {
          if (r.state === 'pending') return wait(r.interval);
          connected(r.status);
        }, async (e: unknown) => { // everything else is a problem on the way, not the end of the attempt
          const status = e instanceof ApiError && e.status;
          if (status === 400) return fail(e);
          // The server knows no attempt: it is over, or it succeeded and that answer was lost. A connection that has to be renewed is no success.
          const now = status === 404 && await api.get<GithubStatus>('/github').catch(() => null);
          if (!now) wait(seconds);
          else if (githubUsable(now)) connected(now);
          else fail({ code: 'github_expired' });
        });
      }, seconds * 1000);
    };
    api.post<GithubDevice>('/github/device').then((d) => { if (active) { setDevice(d); wait(d.interval); } }, fail);
    return () => { active = false; clearTimeout(timer); };
  }, [attempt]);
  return (
    <Dialog title={t('github.connect')} size="s" onClose={onClose} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button>{!!error && <Button variant="primary" onClick={() => setAttempt(attempt + 1)}>{t('common.retry')}</Button>}</>
    }>
      {error ? <FormError>{errorText(error)}</FormError> : !device ? <Spinner /> : (
        <>
          <p>{t('github.device_text')}</p>
          <div className="gh-code"><output aria-label={t('github.device_code')}>{device.user_code}</output><Button icon="copy" onClick={() => copy(device.user_code)}>{t('common.copy')}</Button></div>
          <Button variant="primary" icon="external" data-autofocus onClick={() => platform.openExternal(device.verification_uri)}>{t('github.device_open')}</Button>
          <p className="gh-waiting" role="status"><span className="spinner" aria-hidden="true" />{t('github.device_waiting')}</p>
        </>
      )}
    </Dialog>
  );
}

function Connect({ status }: { status: GithubStatus }) {
  const [device, setDevice] = useState(false);
  const [token, setToken] = useState('');
  const [error, setError] = useState('');
  const [save, busy] = useAction(async () => {
    setError('');
    setGithubStatus(await api.post<GithubStatus>('/github/token', { token: token.trim() }));
  }, (e) => { noteGithubError(e); setError(githubErrorText(e)); });
  return (
    <>
      <Group title={t('github.connect')} text={t(status.device_flow ? 'github.connect_text' : 'github.no_device_flow')}>
        {status.device_flow && <div><Button variant="primary" onClick={() => setDevice(true)}>{t('github.connect')}</Button></div>}
      </Group>
      <Group title={t('github.token')} text={<InlineMarkdown text={t('github.token_text')} />}>
        <ul className="gh-help">
          <li><InlineMarkdown text={t('github.token_classic')} /></li>
          <li><InlineMarkdown text={t('github.token_fine')} /></li>
        </ul>
        <FormError>{error}</FormError>
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); if (token.trim() && !busy) void save(); }}>
          <PasswordInput label={t('github.token_label')} value={token} required autoComplete="off" onChange={(e) => setToken(e.target.value)} />
          <Button type="submit" busy={busy}>{t('github.token_save')}</Button>
        </form>
      </Group>
      {device && <DeviceDialog onClose={() => setDevice(false)} />}
    </>
  );
}

function Repos({ status }: { status: GithubStatus }) {
  const [text, setText] = useState('');
  const q = useDebounced(text.trim());
  const found = useRemote<{ results: GithubRepo[] }>(`/github/repos${q ? `?q=${encodeURIComponent(q)}` : ''}`);
  const [listed, setListed] = useState(status.repos); // what was chosen while the page is open, so that rows do not jump away
  const [error, setError] = useState('');
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const latest = useRef(0);
  const { repos } = status;
  const full = repos.length >= GITHUB_LIMITS.repos;
  const toggle = (name: string, on: boolean) => {
    const next = on ? [...repos, name] : repos.filter((r) => r !== name);
    const call = ++latest.current;
    setError('');
    setListed((old) => [...new Set([...old, name])]);
    setGithubStatus({ ...status, repos: next });
    // One after the other, because every request contains the whole list.
    queue.current = queue.current.then(() => api.put<GithubStatus>('/github/repos', { repos: next })).then((saved) => {
      if (on && !saved.repos.includes(name)) { // GitHub knows it by another name
        setListed((old) => old.filter((r) => r !== name));
        setText((now) => (now.trim() === name ? '' : now));
      }
      if (call === latest.current) setGithubStatus(saved);
    }, async (e: unknown) => {
      setError(`${name}: ${e instanceof ApiError && e.code === 'not_found' ? t('github.repo_unknown') : githubErrorText(e)}`);
      setListed((old) => old.filter((r) => r !== name || !on));
      await loadGithubStatus();
    });
  };
  const has = (list: string[], name: string) => list.some((r) => r.toLowerCase() === name.toLowerCase());
  const info = new Map(found.data?.results.map((r) => [r.name, r]));
  const own = [...new Set([...listed, ...repos])].filter((r) => r.toLowerCase().includes(text.trim().toLowerCase()));
  const others = [...info.keys()].filter((r) => !has(own, r) && r.toLowerCase().includes(text.trim().toLowerCase()));
  const typed = text.trim();
  const rows = [...own, ...others, ...(GITHUB_REPO.test(typed) && !has([...own, ...others], typed) ? [typed] : [])];
  return (
    <Group title={t('github.repos')} text={t('github.repos_text', { n: GITHUB_LIMITS.repos })}>
      <Input label={t('github.repo_search')} value={text} type="search" autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="owner/name" onChange={(e) => setText(e.target.value)} />
      <FormError>{error}</FormError>
      {full && <p className="hint" role="status">{t('github.repos_full', { n: GITHUB_LIMITS.repos })}</p>}
      <Loaded from={found}>{() => (rows.length ? (
        <ul className="gh-repos">
          {rows.map((name) => {
            const on = has(repos, name);
            const repo = info.get(name);
            const hint = [repo?.is_private && t('github.private'), repo?.description, !repo && !on && t('github.repo_typed')].filter(Boolean).join(' · ');
            return <li key={name}><Checkbox label={name} hint={hint || undefined} checked={on} disabled={!on && full} onChange={(v) => toggle(repos.find((r) => r.toLowerCase() === name.toLowerCase()) ?? name, v)} /></li>;
          })}
        </ul>
      ) : <p className="hint" role="status">{t('github.repos_none')}</p>)}</Loaded>
    </Group>
  );
}

function Connection({ status }: { status: GithubStatus }) {
  const [disconnect, busy] = useAction(async () => {
    const text = <InlineMarkdown text={t(status.method === 'oauth' ? 'github.disconnect_oauth' : 'github.disconnect_token')} />;
    if (!await confirm({ title: t('github.disconnect_title'), text: <p>{text}</p>, confirm: t('github.disconnect'), danger: true })) return;
    await api.delete('/github');
    setGithubStatus({ ...status, connected: false, needs_reconnect: false, login: null, method: null, repos: [] });
  }, githubFailed);
  return (
    <Group title={t('github.connection')} text={t('github.connection_text')}>
      <ul className="set-rows">
        <Row title={status.login ?? 'GitHub'} meta={t(status.method === 'oauth' ? 'github.method_oauth' : 'github.method_token')}>
          <Button busy={busy} onClick={() => { void disconnect(); }}>{t('github.disconnect')}</Button>
        </Row>
      </ul>
    </Group>
  );
}

export function Github() {
  const { data, error } = githubStatus.use();
  useEffect(() => { void loadGithubStatus(); }, []); // another device may have changed it
  return (
    <Loaded from={{ data: error && !data?.connected ? undefined : data, error, reload: loadGithubStatus }}>{(status) => (
      <>
        {status.connected && <Connection status={status} />}
        {status.needs_reconnect && <Note><span className="gh-note"><Icon name="warning" size={18} />{t('github.reconnect_text')}</span></Note>}
        {!status.connected || status.needs_reconnect ? <Connect status={status} /> : <Repos key={status.login} status={status} />}
      </>
    )}</Loaded>
  );
}
