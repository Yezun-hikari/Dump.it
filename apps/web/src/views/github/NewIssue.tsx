import { useEffect, useState } from 'react';
import { GITHUB_LIMITS, GITHUB_REPO, type GithubNewIssue, type GithubRepoDetail } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api } from '../../lib/api.ts';
import { githubStatus, noteGithubError } from '../../lib/github.ts';
import { errorText, useAction } from '../../lib/hooks.ts';
import { setQuery } from '../../lib/router.ts';
import { Button, confirm, Dialog, Field, FormError, Icon, Input, Select } from '../../ui/index.ts';
import { AssigneePicker, Label, LabelPicker, Person, TextInput, tooLong, useDebounced } from './parts.tsx';

export default function NewIssue({ repo: first, onClose }: { repo?: string; onClose(): void }) {
  const [repos] = useState(() => [...new Set([...(first ? [first] : []), ...githubStatus.get().data?.repos ?? []])]);
  const [choice, setChoice] = useState(repos[0] ?? '');
  const [typed, setTyped] = useState('');
  const [detail, setDetail] = useState<GithubRepoDetail | null>(null);
  const [repoError, setRepoError] = useState('');
  const [failed, setFailed] = useState<string | null>(null); // the repository that could not be loaded
  const [attempt, setAttempt] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [labels, setLabels] = useState<string[]>([]);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [picker, setPicker] = useState<{ kind: 'labels' | 'assignees'; anchor: HTMLElement } | null>(null);
  const [error, setError] = useState('');

  const wanted = choice || typed.trim();
  const late = useDebounced(wanted, 400);
  const repo = GITHUB_REPO.test(late) ? late : null;
  useEffect(() => {
    setDetail(null);
    setRepoError('');
    setLabels([]);
    setAssignees([]);
    if (!repo) return;
    let active = true;
    api.get<GithubRepoDetail>(`/github/repos/${repo}`).then((r) => {
      if (!active) return;
      setDetail(r);
      setFailed(null);
      if (!r.can_create) setRepoError(t('github.no_create'));
    }, (e: unknown) => {
      noteGithubError(e);
      if (!active) return;
      setRepoError(errorText(e));
      setFailed(repo);
    });
    return () => { active = false; };
  }, [repo, attempt]);

  const [create, busy] = useAction(async () => {
    setError('');
    const issue: GithubNewIssue = { repo: detail!.name, title: title.trim(), ...(body.trim() && { body }), ...(labels.length && { labels }), ...(assignees.length && { assignees }) };
    const made = await api.post<{ repo: string; number: number }>('/github/items', issue);
    onClose();
    setQuery({ issue: `${made.repo}/${made.number}` });
  }, (e) => { noteGithubError(e); setError(errorText(e)); });
  const ready = !!detail?.can_create && wanted === late && !!title.trim();
  const submit = () => { if (ready && !busy && !tooLong(body)) void create(); };
  const leave = async () => {
    if (busy) return;
    if (!(title.trim() || body.trim()) || await confirm({ title: t('github.discard_title'), text: t('github.discard_text'), confirm: t('detail.comment_discard'), danger: true })) onClose();
  };
  const pick = (kind: 'labels' | 'assignees') => (e: { currentTarget: HTMLElement }) => setPicker(picker?.kind === kind ? null : { kind, anchor: e.currentTarget });
  const apply = (set: typeof setLabels) => ({ add, remove }: { add: string[]; remove: string[] }) => set((old) => [...old.filter((x) => !remove.includes(x)), ...add]);
  return (
    <Dialog title={t('github.new')} size="l" className="gh-new" onClose={() => { void leave(); }} onSubmit={submit} footer={
      <><Button disabled={busy} onClick={() => { void leave(); }}>{t('common.cancel')}</Button><Button type="submit" variant="primary" busy={busy} disabled={!ready}>{t('github.create')}</Button></>
    }>
      <FormError>{error}</FormError>
      {repos.length > 0 && (
        <Select label={t('github.repo')} value={choice} error={choice ? repoError : null} onChange={setChoice}
          options={[...repos.map((r) => ({ value: r, label: r })), { value: '', label: t('github.repo_other') }]} />
      )}
      {!choice && (
        <Input label={t('github.repo_name')} value={typed} required autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="owner/name" error={repoError || (typed.trim() && !GITHUB_REPO.test(typed.trim()) ? t('github.repo_format') : null)}
          onChange={(e) => setTyped(e.target.value)} />
      )}
      {repo && failed === repo && <div><Button icon="sync" busy={!repoError} onClick={() => setAttempt(attempt + 1)}>{t('common.retry')}</Button></div>}
      <Input label={t('github.issue_title')} value={title} required maxLength={GITHUB_LIMITS.title} autoFocus autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
      <Field label={t('github.issue_text')}>{() => (
        <div className="composer"><TextInput repo={repo} value={body} onChange={setBody} label={t('github.issue_text')} onSend={submit} /></div>
      )}</Field>
      {repo && detail?.can_triage && (
        <div className="pills">
          <button type="button" className={`pill ${labels.length ? 'set' : ''}`} aria-haspopup="dialog" aria-expanded={picker?.kind === 'labels'} onClick={pick('labels')}><Icon name="label" size={16} />{t('github.labels')}</button>
          {detail.labels.filter((l) => labels.includes(l.name)).map((l) => <Label key={l.name} label={l} />)}
          <button type="button" className={`pill ${assignees.length ? 'set' : ''}`} aria-haspopup="dialog" aria-expanded={picker?.kind === 'assignees'} onClick={pick('assignees')}><Icon name="person" size={16} />{t('github.assignees')}</button>
          {assignees.map((a) => <span key={a} className="gh-label"><Person login={a} size={18} />{a}</span>)}
        </div>
      )}
      {picker?.kind === 'labels' && detail && <LabelPicker repo={detail.name} labels={detail.labels} value={labels} anchor={picker.anchor} onClose={() => setPicker(null)} onChange={apply(setLabels)} />}
      {picker?.kind === 'assignees' && detail && <AssigneePicker repo={detail.name} value={assignees} anchor={picker.anchor} onClose={() => setPicker(null)} onChange={apply(setAssignees)} />}
    </Dialog>
  );
}
