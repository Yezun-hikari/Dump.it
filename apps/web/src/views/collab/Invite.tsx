import { useId, useState } from 'react';
import { fold, type UserPublic } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api } from '../../lib/api.ts';
import { useAction, useVersion } from '../../lib/hooks.ts';
import { Avatar, Button, Input, Select } from '../../ui/index.ts';
import { copy, CopyField, Loaded, RemoveButton, useInfo, useRemote, when, type Remote } from '../settings/parts.tsx';
import { parseInvitees } from './invitees.ts';

type Result = { email: string; state: 'member' | 'accepted' } | { id: string; email: string; role: string; state: 'invited'; link: string };
export interface Pending { id: string; email: string; role: string; created_at: string }
type Role = { value: string; label: string };

/** `path` is `/projects/<id>` or `/workspaces/<id>`; `candidates` are known people who are not in it yet. */
export function InviteForm({ path, roles, role: initial, candidates, onDone, hint }: { path: string; roles: Role[]; role: string; candidates: UserPublic[]; onDone(): unknown; hint?: string }) {
  const [text, setText] = useState('');
  const [role, setRole] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const smtp = useInfo()?.features.smtp;
  const list = useId();
  const last = fold(text.slice(text.lastIndexOf(',') + 1).trim());
  const { emails: chosen } = parseInvitees(text, candidates);
  const suggestions = candidates.filter((u) => !u.is_deleted && !chosen.includes(u.email.toLowerCase()) && (!last || fold(`${u.name} ${u.email}`).includes(last))).slice(0, 5);

  const [send, busy] = useAction(async () => {
    const { emails, unknown } = parseInvitees(text, candidates);
    if (unknown.length || !emails.length) { setError(unknown.length ? t('collab.invite_unknown', { names: unknown.join(', ') }) : t('collab.invite_nobody')); return; }
    const answer = await api.post<{ results: Result[] }>(`${path}/invite`, { emails, role });
    setResults(answer.results);
    setText('');
    await onDone();
  });
  return (
    <>
      <form className="invite-form" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (!busy) void send(); }}>
        <Input label={t('collab.invite_who')} hint={hint ?? t('collab.invite_hint')} error={error} value={text} autoComplete="off" autoCapitalize="none" spellCheck={false} autoFocus
          onChange={(e) => { setText(e.target.value); setError(null); }} />
        <Select label={t('collab.invite_role')} value={role} options={roles} onChange={setRole} />
        <Button type="submit" variant="primary" busy={busy}>{t('collab.invite')}</Button>
      </form>
      {suggestions.length > 0 && (
        <ul className="invite-people" id={list}>
          {suggestions.map((u) => (
            <li key={u.id}><button type="button" onClick={() => { setText(`${text.slice(0, text.lastIndexOf(',') + 1)} ${u.email}, `.trimStart()); setError(null); }}>
              <Avatar user={u} size={22} status={false} /><span>{u.name}</span><small>{u.email}</small>
            </button></li>
          ))}
        </ul>
      )}
      <div role="status" className="invite-results">
        {results.some((r) => r.state === 'invited') && smtp !== undefined && <p>{t(smtp ? 'collab.invite_mail' : 'collab.invite_no_mail')}</p>}
        {results.map((r) => (r.state === 'invited'
          ? <CopyField key={r.email} label={t('collab.invite_link_for', { email: r.email })} value={r.link} />
          : <p key={r.email}>{t(`collab.invite_${r.state}`, { email: r.email })}</p>))}
      </div>
    </>
  );
}

/** Loads again when somebody joins. */
export const usePending = (path: string) => useRemote<{ results: Pending[] }>(`${path}/invitations`, useVersion('project_member', 'workspace_member'));
export function PendingList({ path, from, roles }: { path: string; from: Remote<{ results: Pending[] }>; roles: Role[] }) {
  // The server keeps only a hash of the secret, so showing the link again means making a new one.
  const [renew, busy] = useAction(async (p: Pending) => {
    const { results } = await api.post<{ results: Result[] }>(`${path}/invite`, { emails: [p.email] });
    if (results[0]?.state === 'invited') copy(results[0].link);
    await from.reload();
  });
  return (
    <Loaded from={from}>{({ results }) => results.length > 0 && (
      <section className="collab-section">
        <h3>{t('collab.pending')}</h3>
        <ul className="item-list">
          {results.map((p) => (
            <li key={p.id} className="item-row">
              <div className="item-main"><span>{p.email}</span><small>{roles.find((r) => r.value === p.role)?.label} · {t('collab.pending_since', { date: when(p.created_at, { dateStyle: 'medium' }) })}</small></div>
              <Button icon="link" disabled={busy} onClick={() => { void renew(p); }}>{t('collab.new_link')}</Button>
              <RemoveButton label={t('collab.withdraw')} title={t('collab.withdraw_title', { email: p.email })} text={t('collab.withdraw_text')} path={`${path}/invitations/${p.id}`} onDone={from.reload} />
            </li>
          ))}
        </ul>
      </section>
    )}</Loaded>
  );
}
