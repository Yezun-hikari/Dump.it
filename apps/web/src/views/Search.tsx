import { useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react';
import { COLORS, FilterError, fold, runFilter, type Comment, type Task } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { useAction, useFilterEnv, useList, useSettings, useUsers, useVersion } from '../lib/hooks.ts';
import { plainText } from '../lib/native-sync.ts';
import { openOverlay } from '../lib/overlays.ts';
import { getRoute, routePath, setQuery, viewPath } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { isArchived } from '../lib/views.ts';
import { ViewHeader } from '../shell/ViewHeader.tsx';
import { Button, EmptyState, Icon, IconButton, projectIcon, type IconName } from '../ui/index.ts';
import '../styles/search.css';
import { when } from './settings/parts.tsx';
import { rank, score } from './search/find.ts';
import { addSearch, clearSearches, removeSearch, useRecent } from './search/recent.ts';
import { sectionPath } from './tasks/BlockHead.tsx';
import { TaskItem } from './tasks/index.ts';
import { HostProvider } from './tasks/host.tsx';
import { WithInfo } from './tasks/TaskItem.tsx';
import type { PageProps } from './index.tsx';

const FEW = 10;

/** The part of a long text around the first hit. */
function Excerpt({ text, query }: { text: string; query: string }) {
  const plain = plainText(text).replace(/\s+/g, ' ');
  const word = query.trim().split(/\s+/)[0]!;
  const at = fold(plain).indexOf(fold(word)); // folding keeps the length for everything but rare ligatures
  const from = Math.max(0, at - 60);
  if (at < 0) return plain.slice(0, 160);
  return <>{from > 0 && '…'}{plain.slice(from, at)}<mark>{plain.slice(at, at + word.length)}</mark>{plain.slice(at + word.length, at + 120)}{plain.length > at + 120 && '…'}</>;
}

function Group<T>({ title, rows, action, children }: { title: string; rows: T[]; action?: ReactNode; children(row: T): ReactNode }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  return (
    <section className="search-group" aria-label={title}>
      <h2>{title} <small>{rows.length}</small></h2>
      {action}
      {(all ? rows : rows.slice(0, FEW)).map(children)}
      {!all && rows.length > FEW && <Button variant="ghost" onClick={() => setAll(true)}>{t('search.show_all', { n: rows.length })}</Button>}
    </section>
  );
}
function Hit({ path, icon, color, hint, done, children }: { path: string; icon: IconName; color?: string; hint?: ReactNode; done?: boolean; children: ReactNode }) {
  return <a className={`search-hit ${done ? 'done' : ''}`} href={`#${path}`}><Icon name={icon} color={color} /><span><span>{children}</span>{hint && <small>{hint}</small>}</span></a>;
}

/** `?q=` words or a filter query, `&completed=1` also asks the server for completed tasks. */
export default function Search({ route }: PageProps) {
  const q = (route.query.q ?? '').trim();
  const completed = route.query.completed === '1';
  const [text, setText] = useState(q);
  const recent = useRecent();
  useEffect(() => setText((old) => (old.trim() === q ? old : q)), [q]);
  useEffect(() => {
    const timer = setTimeout(() => { if (text.trim() !== (getRoute().query.q ?? '')) setQuery({ q: text.trim() || undefined }, { replace: true }); }, 250);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => { // only what somebody stopped at, not every letter
    if (q.length < 2) return;
    const timer = setTimeout(() => addSearch(q), 2000);
    return () => clearTimeout(timer);
  }, [q]);
  return (
    <>
      <ViewHeader title={t('views.search')} />
      <div className="page">
        <form role="search" className="search-box" onSubmit={(e) => { e.preventDefault(); if (text.trim()) { addSearch(text.trim()); setQuery({ q: text.trim() }, { replace: true }); } }}>
          <Icon name="search" />
          <input className="input" value={text} aria-label={t('search.search_label')} placeholder={t('search.search_placeholder')} autoFocus={!q} autoComplete="off" spellCheck={false} enterKeyHint="search" onChange={(e) => setText(e.target.value)} />
          {text && <IconButton icon="close" label={t('search.clear')} onClick={(e) => { setText(''); e.currentTarget.parentElement?.querySelector('input')?.focus(); }} />}
        </form>
        {q ? <WithInfo><HostProvider><Results q={q} completed={completed} /></HostProvider></WithInfo> : recent.searches.length > 0 ? (
          <section className="search-group">
            <h2>{t('search.recent')}</h2>
            <ul>
              {recent.searches.map((s) => (
                <li key={s} className="search-hit"><Icon name="clock" /><span><a href={`#${routePath('search', '', { q: s })}`}>{s}</a></span><IconButton icon="close" label={t('search.recent_remove', { q: s })} onClick={() => removeSearch(s)} /></li>
              ))}
            </ul>
            <Button variant="ghost" onClick={clearSearches}>{t('search.recent_clear')}</Button>
          </section>
        ) : <EmptyState icon="search" title={t('search.start')} text={t('search.start_text')} />}
      </div>
    </>
  );
}

function Results({ q, completed }: { q: string; completed: boolean }) {
  const { store, user_id } = getClient();
  const query = useDeferredValue(q);
  const env = useFilterEnv();
  const { lang } = useSettings();
  const users = useUsers();
  const tasks = useList('task', { checked: false });
  const version = useVersion('comment');
  const found = useMemo(() => {
    const projects = store.list('project', {}).filter((p) => store.get('project_member', `${p.id}:${user_id}`) && !isArchived(p.id));
    const open = new Set(projects.map((p) => p.id));
    const visible = tasks.filter((x) => open.has(x.project_id) && !(x.section_id && store.get('section', x.section_id)?.is_archived));
    let lists: { title: string; tasks: Task[] }[] = [];
    try { lists = runFilter(query, lang, tasks, env); } catch (e) { if (!(e instanceof FilterError)) throw e; }
    const byContent = rank(visible, (x) => x.content, query, 500);
    const named = new Set(byContent);
    return {
      lists, byContent,
      byDescription: rank(visible.filter((x) => x.description && !named.has(x)), (x) => `${x.content} ${x.description}`, query, 500),
      projects: rank(projects.filter((p) => !p.is_inbox), (p) => p.name, query, 100),
      sections: rank(store.list('section', {}).filter((s) => open.has(s.project_id) && !s.is_archived), (s) => s.name, query, 100),
      comments: rank(store.list('comment', {}).filter((c) => open.has(c.project_id)), (c) => `${c.content} ${c.file?.name ?? ''}`, query, 200).sort((a, b) => b.created_at.localeCompare(a.created_at)),
      labels: rank([...new Set([...store.list('label', { user_id }).map((l) => l.name), ...visible.flatMap((x) => x.labels)])], (l) => l, query, 100),
      filters: rank(store.list('filter', {}), (f) => f.name, query, 100),
      folders: rank(store.list('folder', {}), (f) => f.name, query, 100),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands for the comments in the store
  }, [store, user_id, query, tasks, env, lang, version]);

  const place = (project_id: string) => { const p = store.get('project', project_id); return p?.is_inbox ? t('views.inbox') : p?.name; };
  const row = (x: Task) => <TaskItem key={x.id} task={x} />;
  const taskPath = (project_id: string, task: string) => routePath('project', project_id, { task });
  const nothing = !found.lists.length && Object.values(found).every((g) => !g.length);
  return (
    <>
      <p className="sr-only" role="status">{t('search.found', { n: Object.entries(found).reduce((n, [k, g]) => n + (k === 'lists' ? found.lists.reduce((m, l) => m + l.tasks.length, 0) : g.length), 0) })}</p>
      {found.lists.map((l, i) => (
        l.tasks.length ? (
          <Group key={i} title={t('search.group_query', { title: l.title })} rows={l.tasks} action={i === 0 && <Button icon="filter" onClick={() => openOverlay('filter', { query })}>{t('search.save_filter')}</Button>}>{row}</Group>
        ) : <section key={i} className="search-group"><h2>{t('search.group_query', { title: l.title })} <small>0</small></h2></section>
      ))}
      <Group title={t('search.group_tasks')} rows={found.byContent}>{row}</Group>
      <Group title={t('search.group_descriptions')} rows={found.byDescription}>{(x) => <Hit key={x.id} path={taskPath(x.project_id, x.id)} icon="check" hint={<Excerpt text={x.description} query={query} />}>{plainText(x.content)}</Hit>}</Group>
      <Group title={t('search.group_projects')} rows={found.projects}>{(p) => <Hit key={p.id} path={viewPath(`project:${p.id}`)} icon={projectIcon(p.icon)} color={COLORS[p.color]} hint={p.workspace_id && store.get('workspace', p.workspace_id)?.name}>{p.name}</Hit>}</Group>
      <Group title={t('search.group_sections')} rows={found.sections}>{(s) => <Hit key={s.id} path={sectionPath(s)} icon="list" hint={place(s.project_id)}>{s.name}</Hit>}</Group>
      <Group title={t('search.group_comments')} rows={found.comments}>{(c: Comment) => (
        <Hit key={c.id} path={c.task_id ? taskPath(c.project_id, c.task_id) : viewPath(`project:${c.project_id}`)} icon="comment"
          hint={<>{users.find((u) => u.id === c.author_id)?.name ?? t('collab.former_user')} · {when(c.created_at)} · {c.task_id ? plainText(store.get('task', c.task_id)?.content ?? place(c.project_id) ?? '') : `${place(c.project_id)}: ${t('search.project_comment')}`}</>}>
          <Excerpt text={c.content || (c.file?.name ?? '')} query={query} />
        </Hit>
      )}</Group>
      <Group title={t('search.group_labels')} rows={found.labels}>{(l) => <Hit key={l} path={viewPath(`label:${l}`)} icon="label" color={COLORS[store.list('label', { user_id, name: l })[0]?.color ?? 'charcoal']}>{l}</Hit>}</Group>
      <Group title={t('search.group_filters')} rows={found.filters}>{(f) => <Hit key={f.id} path={viewPath(`filter:${f.id}`)} icon="filter" color={COLORS[f.color]} hint={f.query}>{f.name}</Hit>}</Group>
      <Group title={t('search.group_folders')} rows={found.folders}>{(f) => <Hit key={f.id} path={viewPath(`workspace:${f.workspace_id}`)} icon="folder" hint={store.get('workspace', f.workspace_id)?.name}>{f.name}</Hit>}</Group>
      {nothing && <EmptyState icon="search" title={t('search.nothing', { q })} text={t('search.nothing_text')} />}
      <Completed key={q} q={q} start={completed} />
    </>
  );
}

/** Completed tasks are not on this device, the server searches them. */
function Completed({ q, start }: { q: string; start: boolean }) {
  const { store } = getClient();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [run, busy] = useAction(async () => {
    const answer = await api.get<{ tasks: Task[] }>('/search', { q, completed: true });
    const done = answer.tasks.filter((x) => x.checked);
    getClient().remember('task', done);
    setTasks(done);
  });
  useEffect(() => {
    if (!start || q.length > 200) return;
    const timer = setTimeout(() => { void run(); }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per search text, see `key`
  }, []);
  const place = (id: string) => { const p = store.get('project', id); return p?.is_inbox ? t('views.inbox') : p?.name; };
  if (!tasks) return q.length > 200 ? null : <p className="search-group"><Button icon="checkmark_line_3" busy={busy} onClick={() => { setQuery({ completed: '1' }, { replace: true }); void run(); }}>{t('search.completed_search')}</Button></p>;
  if (!tasks.length) return <p className="hint search-group">{t('search.completed_none')}</p>;
  return (
    <Group title={t('search.group_completed')} rows={tasks}>
      {(x) => <Hit key={x.id} done path={routePath('project', x.project_id, { task: x.id })} icon="check" hint={<>{place(x.project_id)}{x.completed_at && ` · ${when(x.completed_at)}`}</>}>{plainText(x.content)}</Hit>}
    </Group>
  );
}
