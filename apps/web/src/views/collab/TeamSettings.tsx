import { useRef, useState } from 'react';
import type { Workspace } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api } from '../../lib/api.ts';
import { usePictureUrl } from '../../lib/files.ts';
import { dispatch, useAction, useList, useUsers } from '../../lib/hooks.ts';
import { navigate } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { Button, Checkbox, confirm, Dialog, Icon, Input, Select, Switch, Textarea } from '../../ui/index.ts';
import { Loaded, useRemote } from '../settings/parts.tsx';
import { newToken } from './token.ts';
import { TeamLink } from './TeamPeople.tsx';

export function TeamLogo({ workspace, size }: { workspace: Workspace; size: number }) {
  const url = usePictureUrl(workspace.logo_file_id);
  return url ? <img className="team-logo" src={url} alt="" width={size} height={size} /> : <span className="team-logo" style={{ width: size, height: size }}><Icon name="person_2" size={size * 0.6} /></span>;
}

export function TeamSettings({ workspace, admin }: { workspace: Workspace; admin: boolean }) {
  const { id, name } = workspace;
  const members = useList('workspace_member', { workspace_id: id });
  const users = useUsers();
  const update = (args: object, toast?: string) => dispatch({ type: 'workspace_update', args: { id, ...args } }, { toast });
  const [draft, setDraft] = useState({ name, description: workspace.description });
  const [deleting, setDeleting] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [upload, busy] = useAction(async (f: File) => {
    const form = new FormData();
    form.set('file', f);
    await api.put(`/workspaces/${id}/logo`, form);
    await getClient().sync();
  });
  const lastAdmin = admin && members.filter((m) => m.role === 'admin').length === 1;
  const collaborators = new Set(workspace.default_collaborator_ids);
  const leave = async () => {
    if (await confirm({ title: t('collab.team_leave_title', { name }), text: t('collab.team_leave_text'), confirm: t('collab.team_leave'), danger: true })
      && dispatch({ type: 'workspace_leave', args: { id } })) navigate('/', { replace: true });
  };
  return (
    <div className="narrow">
      {admin && (
        <>
          <form className="collab-section" onSubmit={(e) => { e.preventDefault(); if (draft.name.trim()) update({ name: draft.name.trim(), description: draft.description.trim() }, t('collab.saved')); }}>
            <div className="logo-row">
              <TeamLogo workspace={workspace} size={56} />
              <div>
                <Button icon="upload" busy={busy} onClick={() => file.current?.click()}>{t('collab.logo_upload')}</Button>
                {workspace.logo_file_id && <Button variant="ghost" onClick={() => update({ logo_file_id: null })}>{t('collab.logo_remove')}</Button>}
                <p className="hint">{t('collab.logo_hint')}</p>
              </div>
              <input ref={file} type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
            </div>
            <Input label={t('collab.team_name')} value={draft.name} required maxLength={120} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <Textarea label={t('collab.team_description')} value={draft.description} rows={3} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            <div><Button type="submit" variant="primary" disabled={!draft.name.trim() || (draft.name.trim() === name && draft.description.trim() === workspace.description)}>{t('common.save')}</Button></div>
          </form>
          <section className="collab-section">
            <h3>{t('collab.new_projects')}</h3>
            <Select label={t('collab.default_access')} value={workspace.default_access} options={(['team', 'restricted'] as const).map((value) => ({ value, label: t(`collab.access_${value}`) }))} hint={t(`collab.access_${workspace.default_access}_text`)} onChange={(default_access) => update({ default_access })} />
            <fieldset className="check-list"><legend>{t('collab.default_people')}</legend>
              {members.filter((m) => m.role !== 'guest').map((m) => (
                <Checkbox key={m.user_id} label={users.find((u) => u.id === m.user_id)?.name ?? t('collab.former_user')} checked={collaborators.has(m.user_id)}
                  onChange={(on) => update({ default_collaborator_ids: on ? [...collaborators, m.user_id] : [...collaborators].filter((x) => x !== m.user_id) })} />
              ))}
            </fieldset>
          </section>
          <section className="collab-section">
            <h3>{t('collab.invite')}</h3>
            <Switch label={t('collab.guests')} hint={t('collab.guests_hint')} checked={workspace.allow_guests} onChange={(allow_guests) => update({ allow_guests })} />
            <Switch label={t('collab.link_on')} hint={t('collab.link_on_hint')} checked={!!workspace.invite_token} onChange={(on) => update({ invite_token: on ? newToken() : null })} />
            {workspace.invite_token && (
              <>
                <TeamLink token={workspace.invite_token} />
                <div><Button onClick={() => {
                  void confirm({ title: t('collab.public_renew'), text: t('collab.public_renew_text'), confirm: t('collab.public_renew') }).then((yes) => { if (yes) update({ invite_token: newToken() }); });
                }}>{t('collab.public_renew')}</Button></div>
              </>
            )}
          </section>
        </>
      )}
      <section className="collab-section">
        <h3>{t(admin ? 'collab.danger' : 'collab.team_leave')}</h3>
        {lastAdmin && <p className="hint">{t('collab.team_last_admin')}</p>}
        <div className="button-row">
          <Button icon="logout" disabled={lastAdmin} onClick={() => { void leave(); }}>{t('collab.team_leave')}</Button>
          {admin && <Button variant="danger" onClick={() => setDeleting(true)}>{t('collab.team_delete')}</Button>}
        </div>
      </section>
      {deleting && <DeleteTeam workspace={workspace} onClose={() => setDeleting(false)} />}
    </div>
  );
}

function DeleteTeam({ workspace, onClose }: { workspace: Workspace; onClose(): void }) {
  const [typed, setTyped] = useState('');
  const projects = useRemote<{ results: unknown[] }>(`/workspaces/${workspace.id}/projects`);
  const ready = typed.trim() === workspace.name.trim() && !!projects.data;
  const remove = () => { if (ready && dispatch({ type: 'workspace_delete', args: { id: workspace.id } })) navigate('/', { replace: true }); };
  return (
    <Dialog title={t('collab.team_delete_title', { name: workspace.name })} size="s" onClose={onClose} onSubmit={remove} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="danger" disabled={!ready}>{t('collab.team_delete')}</Button></>
    }>
      <Loaded from={projects}>{({ results }) => <p>{t('collab.team_delete_text', { n: results.length })}</p>}</Loaded>
      <Input label={t('collab.team_delete_confirm')} value={typed} autoComplete="off" autoFocus onChange={(e) => setTyped(e.target.value)} />
    </Dialog>
  );
}
