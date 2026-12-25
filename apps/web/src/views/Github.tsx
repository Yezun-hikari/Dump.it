import { useCallback, useEffect, useRef, useState } from 'react';
import { GITHUB_REPO, type GithubItem, type GithubItems, type GithubUnreadItem } from '@dumpit/shared';
import { hasMessage, t } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { githubFailed, githubItem, githubStatus, githubUnread, githubUsable, loadGithubUnread, noteGithubError } from '../lib/github.ts';
import { navigate, routePath, useRoute } from '../lib/router.ts';
import { openOverlay } from '../lib/overlays.ts';
import { viewInfo } from '../lib/views.ts';
import { ViewHeader } from '../shell/ViewHeader.tsx';
import { Button, EmptyState, Icon, IconButton, Link, Spinner, Tabs } from '../ui/index.ts';
import { mergeItem, type ListParams } from './github/data.ts';
import { Connected, Label, Person, Problem, StateIcon, useDebounced } from './github/parts.tsx';
import type { PageProps } from './index.tsx';
import { when } from './settings/parts.tsx';
import '../styles/search.css';

const FIXED = ['assigned', 'mentioned', 'created', 'pulls'] as const;

/** `/github/<filter>` or `/github/<owner>%2F<name>`. */
export default function Github({ route }: PageProps) {
  const id = route.id || 'assigned';
  const repo = GITHUB_REPO.test(id) ? id : undefined;
  const filter = repo ? 'repo' as const : FIXED.find((f) => f === id);
  if (!filter && id !== 'unread') {
    return <><ViewHeader title={t('views.not_found')} /><EmptyState icon="warning" title={t('views.not_found')} text={t('views.not_found_text')}><Button onClick={() => navigate('/github')}>{t('github.title')}</Button></EmptyState></>;
  }
  const title = repo ?? `GitHub: ${viewInfo(`github:${id}`).title}`;
  return filter ? <List title={title} filter={filter} repo={repo} /> : <Unread title={title} />;
}

function Header({ title, busy, repo, onReload }: { title: string; busy: boolean; repo?: string; onReload(): void }) {
  const { data } = githubStatus.use();
  return (
    <ViewHeader title={title} actions={data?.connected && !data.needs_reconnect && (
      <>
        <IconButton icon="sync" label={t('github.reload')} disabled={busy} onClick={onReload} />
        <Button icon="plus" onClick={() => openOverlay('github_new', { repo })}>{t('github.new')}</Button>
      </>
    )} />
  );
}

function RowLink({ repo, number, title }: { repo: string; number: number; title: string }) {
  const { name, id, query } = useRoute();
  return <a href={`#${routePath(name, id, { ...query, issue: `${repo}/${number}` })}`}>{title}</a>;
}
function Row({ item }: { item: GithubItem }) {
  return (
    <li className="gh-row">
      <StateIcon item={item} />
      <div>
        <p><RowLink {...item} />{item.labels.map((l) => <Label key={l.name} label={l} />)}</p>
        <small>{item.repo}#{item.number} · {t('github.updated', { date: when(item.updated_at) })}</small>
      </div>
      {item.assignees.length > 0 && <span className="gh-avatars"><span className="sr-only">{t('github.assignees')}: </span>{item.assignees.slice(0, 3).map((a) => <Person key={a} login={a} size={22} />)}</span>}
      {item.comment_count > 0 && <span className="gh-count"><Icon name="comment" size={16} /><span aria-hidden="true">{item.comment_count}</span><span className="sr-only">{t('github.n_comments', { n: item.comment_count })}</span></span>}
    </li>
  );
}

/** `stale`: an entry left the list, so the next page would begin one entry too late. */
type Loaded = GithubItems & { params: ListParams; stale?: boolean };
/** The list for the parameters. An answer for earlier ones is thrown away. `params` has to keep its identity. Without `login` nothing is loaded. */
function useItems(params: ListParams, login: string | null) {
  const [list, setList] = useState<Loaded | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  const shown = useRef(list);
  useEffect(() => { shown.current = list; });
  const load = useCallback(async (cursor?: string) => {
    const call = ++latest.current;
    setBusy(true);
    setError(null);
    try {
      const page = await api.get<GithubItems>('/github/items', { ...params, cursor });
      if (call !== latest.current) return;
      setList((old) => {
        const before = cursor && old?.params === params ? old.items : [];
        const known = new Set(before.map((x) => `${x.repo}#${x.number}`));
        return { ...page, params, stale: !!cursor && old?.stale, items: [...before, ...page.items.filter((x) => !known.has(`${x.repo}#${x.number}`))] };
      });
    } catch (e) {
      if (call !== latest.current) return;
      if (shown.current?.params === params) githubFailed(e); // what is there stays
      else { noteGithubError(e); setError(e); }
    }
    setBusy(false);
  }, [params]);
  useEffect(() => {
    if (login) void load();
    return () => { // another account must not see this list
      latest.current++;
      setList(null);
    };
  }, [load, login]);
  useEffect(() => githubItem.subscribe(() => {
    const item = githubItem.get();
    if (!item) return;
    setList((old) => {
      if (!old) return old;
      const items = mergeItem(old.items, item, old.params, githubStatus.get().data?.login ?? null);
      return { ...old, items, stale: old.stale || items.length < old.items.length };
    });
  }), []);
  return { list: list?.params === params ? list : null, error, busy, load };
}

function List({ title, filter, repo }: { title: string; filter: ListParams['filter']; repo?: string }) {
  const [state, setState] = useState<'open' | 'closed'>('open');
  const [type, setType] = useState<'issue' | 'pr'>('issue');
  const [text, setText] = useState('');
  const q = useDebounced(text.trim(), 400);
  const [params, setParams] = useState<ListParams>({ filter, ...(repo && { repo, type }), state });
  const next: ListParams = { filter, ...(repo && { repo, type }), state, ...(q && { q }) };
  if (JSON.stringify(next) !== JSON.stringify(params)) setParams(next);
  const { data } = githubStatus.use();
  const { list, error, busy, load } = useItems(params, githubUsable(data) ? data!.login : null);
  const pulls = filter === 'pulls' || (!!repo && type === 'pr');
  return (
    <>
      <Header title={title} busy={busy} repo={repo} onReload={() => { void load(); }} />
      <div className="page">
        <Connected>
          <form role="search" className="search-box" onSubmit={(e) => e.preventDefault()}>
            <Icon name="search" />
            <input className="input" value={text} aria-label={t('github.search')} placeholder={t('github.search')} maxLength={200} autoComplete="off" spellCheck={false} enterKeyHint="search" onChange={(e) => setText(e.target.value)} />
            {text && <IconButton icon="close" label={t('search.clear')} onClick={(e) => { setText(''); e.currentTarget.parentElement?.querySelector('input')?.focus(); }} />}
          </form>
          {repo && (
            <div className="pills gh-types" role="group" aria-label={t('github.type')}>
              {(['issue', 'pr'] as const).map((x) => <button key={x} type="button" className={`pill ${type === x ? 'set' : ''}`} aria-pressed={type === x} onClick={() => setType(x)}><Icon name={x === 'pr' ? 'pull' : 'issue_open'} size={16} />{t(x === 'pr' ? 'github.pulls' : 'github.issues')}</button>)}
            </div>
          )}
          <Tabs label={t('github.state')} value={state} onChange={(id) => setState(id)} tabs={[{ id: 'open', label: t('github.tab_open') }, { id: 'closed', label: t('github.tab_closed') }]}>
            <p className="sr-only" role="status">{list ? t('github.found', { n: list.total }) : ''}</p>
            {error ? <Problem error={error} onRetry={() => { void load(); }} />
              : !list ? <div className="page-loading"><Spinner /></div>
                : !list.items.length ? <EmptyState icon={pulls ? 'pull' : 'issue_open'} title={t(q ? 'github.none_found' : pulls ? 'github.none_pulls' : 'github.none')} text={q ? undefined : t('github.none_text')} />
                  : <ul className="gh-list">{list.items.map((x) => <Row key={`${x.repo}#${x.number}`} item={x} />)}</ul>}
            {list?.next_cursor && <Button busy={busy} onClick={() => { void load(list.stale ? undefined : list.next_cursor!); }}>{t('github.more')}</Button>}
          </Tabs>
        </Connected>
      </div>
    </>
  );
}

function UnreadRow({ item }: { item: GithubUnreadItem }) {
  const reason = `github.reason_${item.reason}`;
  return (
    <li className="gh-row">
      <span className="gh-state"><Icon name={item.is_pr ? 'pull' : 'issue_open'} /><span className="sr-only">{t(item.is_pr ? 'github.pull' : 'github.issue')}</span></span>
      <div>
        <p><RowLink {...item} /></p>
        <small>{item.repo}#{item.number} · {hasMessage(reason) && `${t(reason)} · `}<time dateTime={item.updated_at}>{when(item.updated_at)}</time></small>
      </div>
    </li>
  );
}
function Unread({ title }: { title: string }) {
  const unread = githubUnread.use();
  const { data } = githubStatus.use();
  const usable = !!data?.connected && !data.needs_reconnect;
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    setError((await loadGithubUnread()) ?? null);
    setBusy(false);
  }, []);
  useEffect(() => { if (usable) void load(); }, [usable, load]);
  useEffect(() => setError(null), [unread]); // a later refresh succeeded
  return (
    <>
      <Header title={title} busy={busy} onReload={() => { void load(); }} />
      <div className="page">
        <Connected>
          {error ? <Problem error={error} onRetry={() => { void load(); }} />
            : !unread ? <div className="page-loading"><Spinner /></div>
              : !unread.supported ? <EmptyState icon="bell" title={t('github.unread_unsupported')} text={t('github.unread_unsupported_text')} />
                : !unread.items.length ? <EmptyState icon="bell" title={t('github.none_unread')} text={t('github.none_unread_text')} />
                  : <ul className="gh-list">{unread.items.map((x) => <UnreadRow key={x.thread_id} item={x} />)}</ul>}
          {unread?.has_more && <p className="hint gh-more">{t('github.unread_more')} <Link url="https://github.com/notifications">{t('github.open')}</Link></p>}
        </Connected>
      </div>
    </>
  );
}
