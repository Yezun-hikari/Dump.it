import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GITHUB_LIMITS, type GithubItem, type GithubLabel, type GithubRepoDetail, type GithubRepoName, type GithubUser } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api, ApiError } from '../../lib/api.ts';
import { githubDraft, githubDrafts, githubFailed, githubStatus, githubUsable, loadGithubStatus, noteGithubError } from '../../lib/github.ts';
import { errorText, useAction } from '../../lib/hooks.ts';
import { useLayer } from '../../lib/layers.ts';
import { setQuery } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Avatar, Button, confirm, EmptyState, Icon, IconButton, Popover, Spinner } from '../../ui/index.ts';
import type { IconName } from '../../ui/icons.ts';
import { search } from '../task/logic.ts';
import { PickList } from '../task/PickList.tsx';
import { TokenInput } from '../task/TokenInput.tsx';
import { Html } from './Html.tsx';
import '../../styles/task.css';
import '../../styles/github.css';

export function useDebounced<T>(value: T, ms = 300): T {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setLate(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return late;
}

// ---------- states ----------
const toSettings = () => setQuery({ settings: 'github' });
export function Problem({ error, onRetry }: { error: unknown; onRetry(): void }) {
  const offline = error instanceof ApiError && error.code === 'network';
  return <EmptyState icon={offline ? 'offline' : 'warning'} title={t(offline ? 'github.offline' : 'github.load_failed')} text={errorText(error)}><Button variant="primary" onClick={onRetry}>{t('common.retry')}</Button></EmptyState>;
}
/** Shows the children only while there is a connection that works, otherwise what is wrong below `bar`. */
export function Connected({ bar, children }: { bar?: ReactNode; children: ReactNode }) {
  const { data, error } = githubStatus.use();
  if (githubUsable(data)) return children;
  if (!data) return <>{bar}{error ? <Problem error={error} onRetry={() => { void loadGithubStatus(); }} /> : <div className="page-loading"><Spinner /></div>}</>;
  return <>{bar}
    <EmptyState icon={data.connected ? 'warning' : 'issue_open'} title={t(data.connected ? 'github.reconnect' : 'github.not_connected')} text={t(data.connected ? 'github.reconnect_text' : 'github.not_connected_text')}>
      <Button variant="primary" onClick={toSettings}>{t('github.to_settings')}</Button>
    </EmptyState>
  </>;
}

// ---------- small parts ----------
export type Look = Pick<GithubItem, 'state' | 'state_reason' | 'is_draft' | 'is_pr'>;
export function lookOf({ state, state_reason, is_draft, is_pr }: Look): { id: 'open' | 'completed' | 'skipped' | 'merged' | 'draft' | 'closed'; icon: IconName } {
  if (state === 'merged') return { id: 'merged', icon: 'merged' };
  if (is_pr) return state === 'closed' ? { id: 'closed', icon: 'pull_closed' } : is_draft ? { id: 'draft', icon: 'pull' } : { id: 'open', icon: 'pull' };
  if (state === 'open') return { id: 'open', icon: 'issue_open' };
  return state_reason === 'not_planned' || state_reason === 'duplicate' ? { id: 'skipped', icon: 'issue_skipped' } : { id: 'completed', icon: 'issue_closed' };
}
export function StateIcon({ item }: { item: Look }) {
  const { id, icon } = lookOf(item);
  const name = `${t(item.is_pr ? 'github.pull' : 'github.issue')}: ${t(`github.state_${id}`)}`;
  return <span className={`gh-state gh-${id}`} data-tip={name}><Icon name={icon} /><span className="sr-only">{name}</span></span>;
}

export const Dot = ({ color }: { color: string }) => <i className="gh-dot" style={/^[0-9a-f]{6}$/i.test(color) ? { background: `#${color}` } : undefined} />;
export const Label = ({ label }: { label: GithubLabel }) => <span className="gh-label" title={label.description ?? undefined}><Dot color={label.color} />{label.name}</span>;
export const personName = (login: string | null) => login ?? t('detail.deleted_user');
/** Only initials: the server does not pass the pictures of people on. */
export const Person = ({ login, size }: { login: string | null; size: number }) => (
  <Avatar user={login ? { id: login, name: login, avatar_file_id: null, status: null } : undefined} size={size} status={false} />
);

// ---------- people and labels ----------
/** People of a repository. `ask` loads those that match, what was loaded once is kept. `answer` belongs to the last query. */
function usePeople(repo: GithubRepoName | null, purpose: 'mention' | 'assign') {
  const [query, ask] = useState(purpose === 'assign' ? '' : null);
  const [answer, setAnswer] = useState<{ query: string; failed: boolean } | null>(null);
  const [people, setPeople] = useState<GithubUser[]>([]);
  useEffect(() => setPeople([]), [repo]);
  useEffect(() => {
    if (query === null || !repo) return;
    let active = true;
    const timer = setTimeout(() => {
      api.get<{ results: GithubUser[] }>(`/github/repos/${repo}/people`, { q: query || undefined, for: purpose }).then(({ results }) => {
        if (!active) return;
        setPeople((old) => [...old, ...results.filter((u) => !old.some((x) => x.login === u.login))]);
        setAnswer({ query, failed: false });
      }, (e: unknown) => {
        if (active && purpose === 'assign') githubFailed(e); else noteGithubError(e); // the names of the thread are still suggested
        if (active) setAnswer({ query, failed: true });
      });
    }, query ? 250 : 0);
    return () => { active = false; clearTimeout(timer); };
  }, [repo, query, purpose]);
  return [people, ask, answer?.query === query ? answer : null] as const;
}
const find = (people: GithubUser[], query: string) => search(people, query, (u) => `${u.login} ${u.name ?? ''}`);

type Difference = { add: string[]; remove: string[] };
/** Reports the differences when the picker disappears, which can also happen with a click on its button or with the whole dialog. */
function useChoice(value: string[], onChange: (change: Difference) => void) {
  const [chosen, setChosen] = useState(value);
  const [before] = useState(value);
  const latest = useRef(() => {});
  useEffect(() => {
    latest.current = () => {
      const change = { add: chosen.filter((x) => !before.includes(x)), remove: before.filter((x) => !chosen.includes(x)) };
      if (change.add.length || change.remove.length) onChange(change);
    };
  });
  useEffect(() => () => latest.current(), []);
  return [chosen, (x: string) => setChosen(chosen.includes(x) ? chosen.filter((y) => y !== x) : [...chosen, x])] as const;
}
interface PickerProps { repo: GithubRepoName; value: string[]; anchor: Element; onChange(change: Difference): void; onClose(): void }

/** `labels` when they are known already. */
export function LabelPicker({ repo, labels: known, value, anchor, onChange, onClose }: PickerProps & { labels?: GithubLabel[] }) {
  const [labels, setLabels] = useState(known);
  const [chosen, toggle] = useChoice(value, onChange);
  useEffect(() => {
    if (known) return;
    let active = true;
    api.get<GithubRepoDetail>(`/github/repos/${repo}`).then((r) => { if (active) setLabels(r.labels); }, (e: unknown) => { if (active) { githubFailed(e); setLabels([]); } });
    return () => { active = false; };
  }, [repo, known]);
  const full = chosen.length >= GITHUB_LIMITS.labels;
  return (
    <Popover anchor={anchor} label={t('github.labels')} className="pick-popover" onClose={onClose}>
      {labels ? (
        <PickList label={t('github.label_search')} multiple options={(query) => search(labels, query, (l) => l.name).map((l) => ({
          id: l.name, label: l.name, note: l.description ?? undefined, before: <Dot color={l.color} />, selected: chosen.includes(l.name), disabled: full && !chosen.includes(l.name), run: () => toggle(l.name),
        }))} />
      ) : <Spinner />}
      <Button variant="ghost" onClick={onClose}>{t('quickadd.done')}</Button>
    </Popover>
  );
}
export function AssigneePicker({ repo, value, anchor, onChange, onClose }: PickerProps) {
  const [people, ask, answer] = usePeople(repo, 'assign');
  const [chosen, toggle] = useChoice(value, onChange);
  const all: GithubUser[] = [...value.filter((login) => !people.some((u) => u.login === login)).map((login) => ({ login, name: null })), ...people];
  const full = chosen.length >= GITHUB_LIMITS.assignees;
  return (
    <Popover anchor={anchor} label={t('github.assignees')} className="pick-popover" onClose={onClose}>
      <PickList label={t('quickadd.search_person')} multiple onQuery={ask} empty={!answer ? <Spinner /> : answer.failed && <p className="hint">{t('github.load_failed')}</p>} options={(query) => find(all, query).map((u) => ({
        id: u.login, label: u.login, hint: u.name ?? undefined, before: <Person login={u.login} size={22} />, selected: chosen.includes(u.login), disabled: full && !chosen.includes(u.login), run: () => toggle(u.login),
      }))} />
      <Button variant="ghost" onClick={onClose}>{t('quickadd.done')}</Button>
    </Popover>
  );
}

// ---------- writing ----------
export const tooLong = (text: string) => {
  if (text.length <= GITHUB_LIMITS.body) return false;
  toast(t('github.too_long', { n: GITHUB_LIMITS.body }), { kind: 'error' });
  return true;
};

/** GitHub renders the text, so it looks the same there. */
function Preview({ text, repo, onFail }: { text: string; repo: GithubRepoName | null; onFail(): void }) {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setHtml(null);
    api.post<{ html: string }>('/github/preview', { text, ...(repo && { repo }) }).then((r) => { if (active) setHtml(r.html); }, (e: unknown) => {
      if (!active) return noteGithubError(e);
      githubFailed(e);
      onFail();
    });
    return () => { active = false; };
  }, [text, repo]);
  return html === null ? <Spinner /> : <Html html={html} base={repo ? `https://github.com/${repo}/issues/` : undefined} />;
}

/** Markdown with suggestions after "@" and a preview. `people`: those of the thread, suggested first. */
export function TextInput({ repo, people = [], value, onChange, label, onSend, autoFocus, children }: {
  repo: GithubRepoName | null; people?: string[]; value: string; onChange(text: string): void; label: string; onSend(): void; autoFocus?: boolean; children?: ReactNode;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [preview, setPreview] = useState(false);
  if (preview && !value.trim()) setPreview(false); // sent: the next text starts in the field
  const [found, ask] = usePeople(repo, 'mention');
  useEffect(() => { if (autoFocus) { input.current?.focus(); input.current?.setSelectionRange(1e6, 1e6); } }, [autoFocus]);
  const all: GithubUser[] = [...people.map((login) => found.find((u) => u.login === login) ?? { login, name: null }), ...found.filter((u) => !people.includes(u.login))];
  return (
    <>
      {preview ? <Preview text={value} repo={repo} onFail={() => setPreview(false)} /> : (
        <TokenInput ref={input} value={value} markdown label={label} placeholder={label} enterKeyHint="enter"
          onChange={(text) => {
            onChange(text);
            const word = /(?:^|\s)@([\w-]{0,39})$/.exec(text.slice(0, input.current?.selectionEnd).slice(-60))?.[1];
            if (word !== undefined) ask(word);
          }}
          onEnter={(e) => { if (!e.ctrlKey && !e.metaKey) return false; onSend(); return true; }}
          suggest={({ kind, start, query }) => (kind !== 'label' || value[start] !== '@' || /\s/.test(query) ? [] : find(all, query).slice(0, 8).map((u) => ({
            id: u.login, label: u.login, hint: u.name ?? undefined, before: <Person login={u.login} size={20} />, insert: () => `@${u.login}`,
          })))} />
      )}
      <footer>
        <IconButton icon={preview ? 'edit' : 'eye'} size={18} label={t(preview ? 'github.write' : 'github.preview')} disabled={!value.trim()} onClick={() => { if (preview || !tooLong(value)) setPreview(!preview); }} />
        <span className="spacer" />
        {children}
      </footer>
    </>
  );
}

/** For a new comment, or with `initial` to change one. The text survives closing the dialog; `draft` is its place. */
export function Composer({ repo, people, draft, initial, onSend, onCancel }: {
  repo: GithubRepoName; people: string[]; draft: string; initial?: string; onSend(text: string): Promise<unknown>; onCancel?(): void;
}) {
  const key = `${getClient().user_id} ${draft}`;
  const [original] = useState(initial); // the comment can change while it is edited
  const [text, setText] = useState(githubDraft(key, original) ?? original ?? '');
  const change = (next: string) => {
    setText(next);
    if (next && next !== original) githubDrafts.set(key, { text: next, original }); else githubDrafts.delete(key);
  };
  const [send, busy] = useAction(async () => {
    // Not a draft while it is on its way, otherwise it could be sent twice after opening the dialog again.
    githubDrafts.delete(key);
    try { await onSend(text); } catch (e) {
      if (!githubDrafts.has(key)) githubDrafts.set(key, { text, original });
      throw e;
    }
    setText((now) => (now === text ? '' : now));
  }, githubFailed);
  const submit = () => { if (!busy && text.trim() && text !== original && !tooLong(text)) void send(); };
  const leave = async () => {
    if (busy) return;
    if (text !== original && !await confirm({ title: t('detail.comment_discard_title'), confirm: t('detail.comment_discard'), danger: true })) return;
    githubDrafts.delete(key);
    onCancel?.();
  };
  useLayer(!!onCancel, false, () => { void leave(); });
  return (
    <div role="form" className="composer" aria-label={t(onCancel ? 'common.edit' : 'detail.comment_placeholder')}>
      <TextInput repo={repo} people={people} value={text} onChange={change} label={t('detail.comment_placeholder')} onSend={submit} autoFocus={!!onCancel}>
        {onCancel && <Button disabled={busy} onClick={() => { void leave(); }}>{t('common.cancel')}</Button>}
        <Button variant="primary" busy={busy} disabled={!text.trim() || text === original} onClick={submit}>{t(onCancel ? 'detail.comment_save' : 'detail.comment_send')}</Button>
      </TextInput>
    </div>
  );
}
