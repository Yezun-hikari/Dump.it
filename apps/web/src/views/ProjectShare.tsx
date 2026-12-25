import { useId, type ReactNode } from 'react';
import { can, projectRole, type Project, type ProjectRole } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { publicUrl } from '../lib/api.ts';
import { dispatch, useEntity, useList, useUsers, useVersion } from '../lib/hooks.ts';
import type { Overlays } from '../lib/overlays.ts';
import { viewPath } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { copyLink, leaveProject } from '../shell/projectMenu.tsx';
import { Avatar, Button, confirm, Dialog, IconButton, Select, Switch } from '../ui/index.ts';
import '../styles/collab.css';
import { CopyField, useInfo } from './settings/parts.tsx';
import { InviteForm, PendingList, usePending } from './collab/Invite.tsx';
import { newToken } from './collab/token.ts';

const RANK = ['complete_only', 'edit_only', 'read_write', 'admin'] as const;

export default function ProjectShare({ id, onClose }: Overlays['project_share'] & { onClose(): void }) {
  const project = useEntity('project', id);
  useVersion('project_member', 'workspace_member');
  const { store, user_id } = getClient();
  const role = project && projectRole(store, id, user_id);
  if (!project || !role) return null; // left, or removed by somebody else
  return (
    <Dialog title={t('collab.share_title', { name: project.name })} onClose={onClose} className="share-dialog" footer={
      <><Button icon="link" onClick={() => { void copyLink(viewPath(`project:${id}`)); }}>{t('collab.copy_internal')}</Button><Button variant="primary" onClick={onClose}>{t('templates.done')}</Button></>
    }>
      {can(role, 'manage_members') ? <Managed project={project} role={role} /> : <Members project={project} role={role} />}
    </Dialog>
  );
}

/** Roles one may give: not above the own. In personal projects "edit everything" already includes the rights of an admin. */
const roleOptions = (project: Project, own: ProjectRole) =>
  RANK.filter((r) => (r !== 'admin' || !!project.workspace_id) && RANK.indexOf(r) <= (own === 'creator' ? 3 : RANK.indexOf(own)))
    .map((value) => ({ value, label: t(`collab.role_${value}`) }));

function Managed({ project, role }: { project: Project; role: ProjectRole }) {
  const { id, workspace_id } = project;
  const users = useUsers();
  const members = new Set(useList('project_member', { project_id: id }).map((m) => m.user_id));
  const workspace = useEntity('workspace', workspace_id);
  const team = new Set(useList('workspace_member', { workspace_id: workspace_id ?? '' }).map((m) => m.user_id));
  const pending = usePending(`/projects/${id}`);
  const closed = workspace && !workspace.allow_guests;
  const roles = roleOptions(project, role);
  const candidates = users.filter((u) => !members.has(u.id) && (!closed || team.has(u.id)))
    .sort((a, b) => Number(team.has(b.id)) - Number(team.has(a.id)) || a.name.localeCompare(b.name));
  return (
    <>
      <InviteForm path={`/projects/${id}`} roles={roles} role={project.collaborator_role_default} candidates={candidates} onDone={pending.reload}
        hint={workspace ? t(closed ? 'collab.invite_no_guests' : 'collab.invite_guest') : undefined} />
      <Members project={project} role={role} />
      <PendingList path={`/projects/${id}`} from={pending} roles={RANK.map((value) => ({ value, label: t(`collab.role_${value}`) }))} />
      <Access project={project} />
      <Select label={t('collab.default_role')} value={project.collaborator_role_default as (typeof RANK)[number]} options={roles}
        onChange={(collaborator_role_default) => { dispatch({ type: 'project_update', args: { id, collaborator_role_default } }); }} />
    </>
  );
}

function Members({ project, role }: { project: Project; role: ProjectRole }) {
  const { id } = project;
  const { user_id } = getClient();
  const users = useUsers();
  const rows = useList('project_member', { project_id: id }).map((m) => ({ ...m, user: users.find((u) => u.id === m.user_id) }))
    .sort((a, b) => Number(b.role === 'creator') - Number(a.role === 'creator') || (a.user?.name ?? '').localeCompare(b.user?.name ?? ''));
  const manage = can(role, 'manage_members');
  const options = roleOptions(project, role);
  return (
    <section className="collab-section">
      <h3>{t('collab.people')}</h3>
      <ul className="item-list">
        {rows.map(({ user, user_id: uid, role: theirs }) => {
          const name = user?.name ?? t('collab.former_user');
          const mine = uid === user_id;
          const editable = manage && !mine && theirs !== 'creator';
          return (
            <li key={uid} className="item-row">
              <Avatar user={user} size={28} />
              <div className="item-main"><span>{mine ? t('collab.you', { name }) : name}</span><small>{user?.email}</small></div>
              {editable
                ? <Select label={t('collab.role_of', { name })} hideLabel value={theirs as (typeof RANK)[number]} options={options.some((o) => o.value === theirs) ? options : [{ value: theirs as (typeof RANK)[number], label: t(`collab.role_${theirs}`) }, ...options]}
                  onChange={(next) => { dispatch({ type: 'project_member_update', args: { id, user_id: uid, role: next } }); }} />
                : <small className="item-note">{t(`collab.role_${theirs}`)}</small>}
              {editable && <IconButton icon="close" label={t('collab.remove_member', { name })} onClick={() => {
                void confirm({ title: t('collab.remove_title', { name }), text: t('collab.remove_text'), confirm: t('collab.remove'), danger: true })
                  .then((yes) => { if (yes) dispatch({ type: 'project_member_remove', args: { id, user_id: uid } }); });
              }} />}
              {mine && theirs !== 'creator' && rows.length > 1 && <Button onClick={() => { void leaveProject(project); }}>{t('collab.leave')}</Button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Choice({ name, checked, disabled, label, hint, onChange }: { name: string; checked: boolean; disabled?: boolean; label: string; hint: ReactNode; onChange(): void }) {
  return (
    <label className="toggle">
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onChange} />
      <span className="toggle-text">{label}<small className="hint">{hint}</small></span>
    </label>
  );
}

function Access({ project }: { project: Project }) {
  const { id, access, workspace_id, public_token } = project;
  const { user_id } = getClient();
  const name = useId();
  const allowed = useInfo()?.features.public_projects;
  const admin = useEntity('workspace_member', workspace_id && `${workspace_id}:${user_id}`)?.role === 'admin';
  const update = (args: object) => dispatch({ type: 'project_update', args: { id, ...args } });
  const publishable = !!allowed && (!workspace_id || admin);
  return (
    <section className="collab-section">
      <h3 id={name}>{t('collab.access')}</h3>
      <div role="radiogroup" aria-labelledby={name}>
        <Choice name={name} checked={access === 'restricted'} label={t('collab.access_restricted')} hint={t('collab.access_restricted_text')} onChange={() => update({ access: 'restricted' })} />
        {workspace_id && <Choice name={name} checked={access === 'team'} label={t('collab.access_team')} hint={t('collab.access_team_text')} onChange={() => update({ access: 'team' })} />}
        <Choice name={name} checked={access === 'public'} disabled={!publishable && access !== 'public'} label={t('collab.access_public')}
          hint={allowed === false ? t('collab.access_off') : publishable || access === 'public' ? t('collab.access_public_text') : t('collab.access_admin')} onChange={() => update({ access: 'public', public_token: newToken() })} />
      </div>
      {access === 'public' && public_token && (
        <>
          <CopyField label={t('collab.public_link')} value={`${publicUrl()}/public/${public_token}`} />
          <Switch label={t('collab.hide_people')} checked={project.hide_collaborator_details} onChange={(hide_collaborator_details) => update({ hide_collaborator_details })} />
          <Switch label={t('collab.no_copies')} hint={t('collab.no_copies_hint')} checked={project.disable_duplication} onChange={(disable_duplication) => update({ disable_duplication })} />
          {publishable && <div><Button onClick={() => {
            void confirm({ title: t('collab.public_renew'), text: t('collab.public_renew_text'), confirm: t('collab.public_renew') }).then((yes) => { if (yes) update({ access: 'public', public_token: newToken() }); });
          }}>{t('collab.public_renew')}</Button></div>}
        </>
      )}
    </section>
  );
}
