import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GITHUB_REACTIONS, type GithubComment, type GithubComments, type GithubDetail, type GithubItemPatch, type GithubReaction, type GithubReactions } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api, ApiError } from '../../lib/api.ts';
import { githubFailed, githubItem, markGithubRead, noteGithubError } from '../../lib/github.ts';
import { useAction } from '../../lib/hooks.ts';
import { platform } from '../../lib/platform.ts';
import { routePath, setQuery } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Button, confirm, Dialog, EmptyState, Icon, IconButton, Link, MenuButton, Popover, Spinner, type MenuItems } from '../../ui/index.ts';
import { copy, when } from '../settings/parts.tsx';
import { mergeDetail, parseIssue } from './data.ts';
import { Html } from './Html.tsx';
import { AssigneePicker, Composer, Connected, Label, LabelPicker, lookOf, Person, personName, Problem, StateIcon } from './parts.tsx';

const REACTIONS = Object.entries(GITHUB_REACTIONS) as [GithubReaction, string][];

function Bar({ children, onClose }: { children?: ReactNode; onClose(): void }) {
  return <header className="detail-bar">{children ?? <span className="spacer" />}<IconButton icon="close" label={t('common.close')} onClick={onClose} /></header>;
}

/** `issue` comes from the address: `<owner>/<name>/<number>`. */
export default function GithubDialog({ issue, onClose }: { issue: string; onClose(): void }) {
  const ref = parseIssue(issue);
  const [title, setTitle] = useState('');
  return (
    <Dialog title={title || issue} size="full" header={false} className="task-detail" onClose={onClose}>
      {ref
        ? <Connected bar={<Bar onClose={onClose} />}><Loader {...ref} onTitle={setTitle} onClose={onClose} /></Connected>
        : <><Bar onClose={onClose} /><EmptyState icon="search" title={t('github.not_found')} text={t('github.not_found_text')} /></>}
    </Dialog>
  );
}

function Loader({ repo, number, onTitle, onClose }: { repo: string; number: number; onTitle(title: string): void; onClose(): void }) {
  const [detail, setDetail] = useState<GithubDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setError(null);
    api.get<GithubDetail>(`/github/items/${repo}/${number}`).then((next) => {
      if (!active) return;
      setDetail(next);
      onTitle(next.title);
      markGithubRead(next.repo, number);
    }, (e: unknown) => {
      noteGithubError(e);
      if (active) setError(e);
    });
    return () => { active = false; };
  }, [repo, number, attempt, onTitle]);
  // The list behind shows the same state and number of comments.
  useEffect(() => { if (detail) githubItem.set(detail); }, [detail]);
  if (detail) return <Detail detail={detail} change={(f) => setDetail((old) => old && f(old))} onClose={onClose} />;
  return (
    <>
      <Bar onClose={onClose} />
      {!error ? <Spinner /> : error instanceof ApiError && error.status === 404
        ? <EmptyState icon="search" title={t('github.not_found')} text={t('github.not_found_text')} />
        : <Problem error={error} onRetry={() => setAttempt(attempt + 1)} />}
    </>
  );
}

function Reactions({ subject_id, reactions, enabled, onChange }: { subject_id: string; reactions: GithubReactions[]; enabled: boolean; onChange(reactions: GithubReactions[]): void }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const [react, busy] = useAction(async (content: GithubReaction) => {
    const on = !reactions.some((r) => r.content === content && r.mine);
    onChange((await api.post<{ reactions: GithubReactions[] }>('/github/reactions', { subject_id, content, on })).reactions);
  }, githubFailed);
  // Not `disabled`, that would take the focus away.
  const toggle = (content: GithubReaction) => { if (enabled && !busy) void react(content); };
  const shown = REACTIONS.flatMap(([id, emoji]) => { const r = reactions.find((x) => x.content === id && x.count > 0); return r ? [{ ...r, emoji }] : []; });
  if (!enabled && !shown.length) return null;
  return (
    <div className="reactions">
      {shown.map((r) => <button key={r.content} type="button" aria-pressed={r.mine} aria-disabled={!enabled || undefined} aria-label={t('github.reaction', { n: r.count, name: t(`github.reaction_${r.content}`) })} data-tip={t(`github.reaction_${r.content}`)} onClick={() => toggle(r.content)}>{r.emoji} {r.count}</button>)}
      {enabled && <IconButton icon="face_smiling" size={18} label={t('detail.react')} aria-haspopup="dialog" aria-expanded={!!anchor} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)} />}
      {anchor && (
        <Popover anchor={anchor} label={t('detail.react')} className="emoji-popover" onClose={() => setAnchor(null)}>
          <div className="emoji-grid gh-emojis">
            {REACTIONS.map(([id, emoji]) => <button key={id} type="button" aria-label={t(`github.reaction_${id}`)} aria-pressed={reactions.some((r) => r.content === id && r.mine)} title={t(`github.reaction_${id}`)} onClick={() => { setAnchor(null); toggle(id); }}>{emoji}</button>)}
          </div>
        </Popover>
      )}
    </div>
  );
}

function CommentItem({ comment, repo, people, canReact, onChange, onDelete }: {
  comment: GithubComment; repo: string; people: string[]; canReact: boolean; onChange(patch: Partial<GithubComment>): void; onDelete(): void;
}) {
  const [editing, setEditing] = useState(false);
  const name = personName(comment.author);
  const [remove, removing] = useAction(async () => {
    if (!await confirm({ title: t('detail.comment_delete_title'), text: t('detail.comment_delete_text'), confirm: t('common.delete'), danger: true })) return;
    await api.delete(`/github/comments/${encodeURIComponent(comment.id)}`);
    onDelete();
  }, githubFailed);
  const items = (): MenuItems => [
    comment.can_edit && { label: t('common.edit'), icon: 'edit', onSelect: () => setEditing(true) },
    { label: t('detail.comment_copy'), icon: 'copy', onSelect: () => copy(comment.body) },
    { label: t('github.open'), icon: 'external', onSelect: () => platform.openExternal(comment.url) },
    comment.can_delete && { label: t('common.delete'), icon: 'trash', danger: true, disabled: removing, onSelect: () => { void remove(); } },
  ];
  return (
    <li className="comment">
      <Person login={comment.author} size={30} />
      <div>
        <header>
          <strong>{name}</strong>
          <small className="hint"><time dateTime={comment.created_at}>{when(comment.created_at)}</time>{comment.is_edited && ` · ${t('detail.comment_edited')}`}</small>
          <span className="spacer" />
          <MenuButton label={t('detail.comment_menu', { name })} items={items} />
        </header>
        {editing ? (
          <Composer repo={repo} people={people} draft={comment.id} initial={comment.body} onCancel={() => setEditing(false)} onSend={async (body) => {
            onChange(await api.patch<GithubComment>(`/github/comments/${encodeURIComponent(comment.id)}`, { body }));
            setEditing(false);
          }} />
        ) : <Html html={comment.body_html} base={comment.url} />}
        <Reactions subject_id={comment.id} reactions={comment.reactions} enabled={canReact} onChange={(reactions) => onChange({ reactions })} />
      </div>
    </li>
  );
}

function Detail({ detail, change, onClose }: { detail: GithubDetail; change(f: (old: GithubDetail) => GithubDetail): void; onClose(): void }) {
  const { repo, number, can, is_pr, comments } = detail;
  const path = `/github/items/${repo}/${number}`;
  const [picker, setPicker] = useState<{ kind: 'labels' | 'assignees'; anchor: HTMLElement } | null>(null);
  const status = useRef<HTMLSpanElement>(null);
  const editComment = (id: string, patch: Partial<GithubComment>) => change((old) => ({ ...old, comments: old.comments.map((c) => (c.id === id ? { ...c, ...patch } : c)) }));

  const [patch, saving] = useAction(async (body: GithubItemPatch) => {
    let next: GithubDetail;
    try { next = await api.patch<GithubDetail>(path, body); } catch (e) {
      // A part of the changes may have been made.
      await api.get<GithubDetail>(path).then((now) => { githubItem.set(now); change((old) => mergeDetail(old, now)); }, () => {});
      throw e;
    }
    githubItem.set(next); // `change` does nothing if the dialog was closed meanwhile
    change((old) => mergeDetail(old, next));
    if (body.state === 'closed' && next.task_id) void getClient().sync(); // the server completed the task
  }, githubFailed);
  const [older, loading] = useAction(async () => {
    const page = await api.get<GithubComments>(`${path}/comments`, { cursor: detail.older_cursor });
    change((old) => ({ ...old, older_cursor: page.older_cursor, comments: [...page.comments.filter((c) => !old.comments.some((x) => x.id === c.id)), ...old.comments] }));
  }, githubFailed);
  const openTask = (task: string) => setQuery({ task, issue: undefined });
  const [addTask, adding] = useAction(async () => {
    const { task_id } = await api.post<{ task_id: string }>(`${path}/task`);
    change((old) => ({ ...old, task_id }));
    await getClient().sync();
    toast(t('github.task_added'));
  }, githubFailed);

  // The button that was pressed is gone, and the focus with it.
  useEffect(() => { if (document.activeElement === document.body) status.current?.focus(); }, [detail.state]);

  const people = [...new Set([detail.author, ...comments.map((c) => c.author), ...detail.assignees].filter((x) => x !== null))];
  const { id: look } = lookOf(detail);
  const pick = (kind: 'labels' | 'assignees', names: string[]) => ({
    'aria-label': `${t(`github.${kind}`)}: ${names.join(', ') || t(kind === 'labels' ? 'detail.none_labels' : 'detail.none_assignee')}`,
    'aria-haspopup': 'dialog' as const, 'aria-expanded': picker?.kind === kind, disabled: saving,
    onClick: (e: { currentTarget: HTMLElement }) => setPicker(picker?.kind === kind ? null : { kind, anchor: e.currentTarget }),
  });
  const labels = detail.labels.length ? <span className="gh-labels">{detail.labels.map((l) => <Label key={l.name} label={l} />)}</span> : <span className="unset">{t('detail.none_labels')}</span>;
  const assignees = detail.assignees.length ? <span className="gh-people">{detail.assignees.map((a) => <span key={a}><Person login={a} size={22} />{a}</span>)}</span> : <span className="unset">{t('detail.none_assignee')}</span>;
  return (
    <div className="detail">
      <Bar onClose={onClose}>
        <nav aria-label={t('github.path')}><a href={`#${routePath('github', repo)}`}><Icon name="book" size={16} />{repo}</a><span>#{number}</span></nav>
        <IconButton icon="external" label={t('github.open')} onClick={() => platform.openExternal(detail.url)} />
      </Bar>
      <div className="detail-columns">
        <div className="detail-main">
          <div className="gh-head">
            <h1>{detail.title}</h1>
            <p className="hint">
              <span ref={status} tabIndex={-1} className={`gh-badge gh-${look}`}><StateIcon item={detail} /><span aria-hidden="true">{t(`github.state_${look}`)}</span></span>
              <span>{t('github.opened_by', { name: personName(detail.author), date: when(detail.created_at) })} · {t('github.updated', { date: when(detail.updated_at) })}</span>
            </p>
          </div>
          <Html html={detail.body_html} base={detail.url} />
          <Reactions subject_id={detail.id} reactions={detail.reactions} enabled={can.react} onChange={(reactions) => change((old) => ({ ...old, reactions }))} />
          <h2>{t('detail.comments')} <small className="hint">{detail.comment_count}</small></h2>
          <section className="comments" aria-label={t('detail.comments')}>
            {detail.older_cursor && <Button variant="ghost" busy={loading} onClick={() => { void older(); }}>{t('github.older')}</Button>}
            {comments.length
              ? <ol>{comments.map((c) => (
                <CommentItem key={c.id} comment={c} repo={repo} people={people} canReact={can.react} onChange={(p) => editComment(c.id, p)}
                  onDelete={() => change((old) => ({ ...old, comments: old.comments.filter((x) => x.id !== c.id), comment_count: old.comment_count - 1 }))} />
              ))}</ol>
              : <p className="hint">{t('detail.no_comments')}</p>}
            {detail.is_locked && <p className="note gh-note"><Icon name="lock" size={16} />{t('github.locked')}</p>}
            {can.comment ? (
              <Composer repo={repo} people={people} draft={`${repo}/${number}`} onSend={async (body) => {
                const comment = await api.post<GithubComment>('/github/comments', { subject_id: detail.id, body });
                change((old) => (old.comments.some((c) => c.id === comment.id) ? old : { ...old, comments: [...old.comments, comment], comment_count: old.comment_count + 1 }));
              }} />
            ) : !detail.is_locked && <p className="hint">{t('github.no_comment')}</p>}
          </section>
        </div>
        <aside aria-label={t('detail.attributes')}>
          <dl>
            <div><dt>{t('github.labels')}</dt><dd>{can.label ? <button type="button" {...pick('labels', detail.labels.map((l) => l.name))}>{labels}</button> : <span>{labels}</span>}</dd></div>
            <div><dt>{t('github.assignees')}</dt><dd>{can.assign ? <button type="button" {...pick('assignees', detail.assignees)}>{assignees}</button> : <span>{assignees}</span>}</dd></div>
          </dl>
          {is_pr ? <p className="hint">{t('github.pull_hint')} <Link url={detail.url}>{t('github.open')}</Link></p> : (
            <div className="gh-actions">
              {detail.task_id
                ? <Button icon="check" onClick={() => openTask(detail.task_id!)}>{t('github.task_open')}</Button>
                : <Button icon="plus" busy={adding} onClick={() => { void addTask(); }}>{t('github.task_add')}</Button>}
              {can.close && (
                <MenuButton label={t('github.close')} className="btn btn-secondary" items={() => [
                  { label: t('github.close_completed'), icon: 'issue_closed', disabled: saving, onSelect: () => { void patch({ state: 'closed', state_reason: 'completed' }); } },
                  { label: t('github.close_skipped'), icon: 'issue_skipped', disabled: saving, onSelect: () => { void patch({ state: 'closed', state_reason: 'not_planned' }); } },
                ]}><Icon name="issue_closed" size={18} /><span>{t('github.close')}</span><Icon name="chevron_down" size={16} /></MenuButton>
              )}
              {can.reopen && <Button icon="undo" busy={saving} onClick={() => { void patch({ state: 'open' }); }}>{t('github.reopen')}</Button>}
              <p className="hint">{t('github.task_hint')}</p>
            </div>
          )}
        </aside>
      </div>
      {picker?.kind === 'labels' && <LabelPicker repo={repo} value={detail.labels.map((l) => l.name)} anchor={picker.anchor} onClose={() => setPicker(null)} onChange={({ add, remove }) => { void patch({ ...(add.length && { add_labels: add }), ...(remove.length && { remove_labels: remove }) }); }} />}
      {picker?.kind === 'assignees' && <AssigneePicker repo={repo} value={detail.assignees} anchor={picker.anchor} onClose={() => setPicker(null)} onChange={({ add, remove }) => { void patch({ ...(add.length && { add_assignees: add }), ...(remove.length && { remove_assignees: remove }) }); }} />}
    </div>
  );
}
