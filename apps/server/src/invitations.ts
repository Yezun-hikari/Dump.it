import { randomUUID } from 'node:crypto';
import { can, projectRole, type Command, type ID, type ProjectRole, type WorkspaceRole } from '@dumpit/shared';
import type { UserRow } from './access.ts';
import type { AppContext } from './context.ts';
import { newSecret, safeEqual, sha256 } from './crypto.ts';
import { now } from './db.ts';
import { ApiError, notFound } from './errors.ts';
import { links } from './http.ts';
import { mailEnabled, sendMail, texts } from './mail.ts';
import { notify } from './notify.ts';
import { getUser, getUserByEmail, joinProject, joinWorkspace, langOf } from './users.ts';

export interface Invitation {
  id: ID; project_id: ID | null; workspace_id: ID | null; email: string; role: ProjectRole | WorkspaceRole;
  secret_hash: string; inviter_id: ID; state: 'invited' | 'accepted' | 'rejected'; user_id: ID | null; created_at: string;
}
type Target = { project_id: ID; workspace_id: null } | { project_id: null; workspace_id: ID };

const ROLES: ProjectRole[] = ['complete_only', 'edit_only', 'read_write', 'admin', 'creator'];

/** Not visible and not allowed look the same to outsiders. */
export function requireProjectAdmin(app: AppContext, project_id: ID, user_id: ID) {
  const project = app.store.get('project', project_id);
  const role = projectRole(app.store, project_id, user_id);
  if (!project || !role) throw notFound('Project');
  if (!can(role, 'manage_members')) throw new ApiError('forbidden', 'You may not manage the members of this project');
  return { project, role };
}
export function requireTeam(app: AppContext, workspace_id: ID, user_id: ID, admin = false) {
  const workspace = app.store.get('workspace', workspace_id);
  const role = app.store.get('workspace_member', `${workspace_id}:${user_id}`)?.role;
  if (!workspace || !role || role === 'guest') throw notFound('Workspace');
  if (admin && role !== 'admin') throw new ApiError('forbidden', 'Only for admins of the team');
  return { workspace, role };
}

export const maxRole = (own: ProjectRole, wanted: ProjectRole) => {
  if (wanted === 'creator' || ROLES.indexOf(wanted) > ROLES.indexOf(own)) throw new ApiError('forbidden', 'You cannot give a role above your own');
  return wanted;
};

const targetName = (app: AppContext, t: { project_id: ID | null; workspace_id: ID | null }) =>
  (t.project_id ? app.store.get('project', t.project_id) : app.store.get('workspace', t.workspace_id!))?.name;
const isMember = (app: AppContext, t: Target, user_id: ID) =>
  t.project_id ? Boolean(app.store.get('project_member', `${t.project_id}:${user_id}`))
    : ![undefined, 'guest'].includes(app.store.get('workspace_member', `${t.workspace_id}:${user_id}`)?.role);

/** Without a mail server an address cannot be verified, then it has to be trusted. */
const ownsAddress = (app: AppContext, user: UserRow) => Boolean(user.email_verified) || !mailEnabled(app);

function announce(app: AppContext, inv: Invitation, user: UserRow): void {
  if (app.store.list('notification', { user_id: user.id }).some((n) => n.invitation?.id === inv.id)) return;
  notify(app, user.id, inv.project_id ? 'share_invitation_sent' : 'workspace_invitation_created', {
    actor_id: inv.inviter_id, project_id: inv.project_id, workspace_id: inv.workspace_id, invitation: { id: inv.id, state: 'invited' }, text: targetName(app, inv) ?? '',
  });
}
/** Invitations that were sent before the account existed or its address was confirmed. */
export function announcePending(app: AppContext, user: UserRow): void {
  if (!ownsAddress(app, user)) return;
  for (const inv of app.db.all<Invitation>(`SELECT * FROM invitation WHERE email = ? AND state = 'invited'`, user.email)) announce(app, inv, user);
}

function acceptsAutomatically(app: AppContext, inviter_id: ID, user: UserRow): boolean {
  if (!app.store.get('user_settings', user.id)?.auto_accept_invites) return false;
  if (app.db.get(`SELECT 1 FROM invitation WHERE inviter_id = ? AND user_id = ? AND state = 'accepted'`, inviter_id, user.id)) return true;
  return app.store.list('workspace_member', { user_id: user.id }).some((m) => isMember(app, { project_id: null, workspace_id: m.workspace_id }, inviter_id) && m.role !== 'guest');
}

export type InviteResult = { email: string; state: 'member' | 'accepted' } | { id: ID; email: string; role: string; state: 'invited'; link: string };

/** Inviting again renews the link but keeps the role, so only an admin of the team may renew the invitation of an admin. The answer never tells whether an account exists. */
export function invite(app: AppContext, inviter: UserRow, target: Target, emails: string[], role: ProjectRole | WorkspaceRole, base: string): InviteResult[] {
  const mails: { email: string; lang: 'de' | 'en'; path: (base: string) => string }[] = [];
  const results = app.transaction(() => [...new Set(emails.map((e) => e.trim().toLowerCase()))].map((email): InviteResult => {
    const user = getUserByEmail(app, email);
    if (user && isMember(app, target, user.id)) return { email, state: 'member' };
    const secret = newSecret();
    let inv = app.db.get<Invitation>(
      `SELECT * FROM invitation WHERE email = ? AND state = 'invited' AND project_id IS ? AND workspace_id IS ?`, email, target.project_id, target.workspace_id);
    if (inv?.workspace_id && inv.role === 'admin') requireTeam(app, inv.workspace_id, inviter.id, true);
    // Whoever knows the link is its inviter, see dropInvitations.
    if (inv) app.db.run('UPDATE invitation SET secret_hash = ?, inviter_id = ? WHERE id = ?', sha256(secret), inviter.id, inv.id);
    else {
      inv = { id: randomUUID(), ...target, email, role, secret_hash: sha256(secret), inviter_id: inviter.id, state: 'invited', user_id: null, created_at: now() };
      app.db.run('INSERT INTO invitation (id, project_id, workspace_id, email, role, secret_hash, inviter_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        inv.id, inv.project_id, inv.workspace_id, email, role, inv.secret_hash, inviter.id, inv.created_at);
    }
    const { id } = inv;
    if (user && ownsAddress(app, user)) {
      if (target.project_id && acceptsAutomatically(app, inviter.id, user)) {
        accept(app, inv, user);
        return { email, state: 'accepted' };
      }
      announce(app, inv, user);
    }
    mails.push({ email, lang: langOf(app, user?.id ?? inviter.id), path: (b) => links.invitation(b, id, secret) });
    return { id, email, role: inv.role, state: 'invited', link: links.invitation(base, id, secret) };
  }));
  const name = targetName(app, target) ?? '';
  for (const m of mails) if (mailEnabled(app)) void sendMail(app, { to: m.email, ...texts.invitation(m.lang, inviter.name, name, m.path(app.config.publicUrl!)) });
  return results;
}

/** The link is enough; without it the account must own the invited address. */
export function openInvitation(app: AppContext, id: ID, user: UserRow | null, secret: string | undefined): Invitation {
  const inv = app.db.get<Invitation>(`SELECT * FROM invitation WHERE id = ? AND state = 'invited'`, id);
  const allowed = inv && ((secret !== undefined && safeEqual(sha256(secret), inv.secret_hash)) ||
    (user !== null && user.email.toLowerCase() === inv.email.toLowerCase() && ownsAddress(app, user)));
  if (!allowed || targetName(app, inv) === undefined) throw notFound('Invitation');
  return inv;
}

/** Inside a transaction. */
export function accept(app: AppContext, inv: Invitation, user: UserRow): void {
  const { store } = app;
  if (inv.project_id) {
    const project = store.get('project', inv.project_id);
    if (!project) throw notFound('Project');
    if (project.workspace_id && !store.get('workspace_member', `${project.workspace_id}:${user.id}`)) {
      if (!store.get('workspace', project.workspace_id)?.allow_guests) throw new ApiError('forbidden', 'This team does not allow guests');
      joinWorkspace(app, project.workspace_id, user.id, 'guest');
    }
    joinProject(app, inv.project_id, user.id, inv.role as ProjectRole);
  } else joinWorkspace(app, inv.workspace_id!, user.id, inv.role as WorkspaceRole);
  close(app, inv, user, 'accepted');
}

export function close(app: AppContext, inv: Invitation, user: UserRow, state: 'accepted' | 'rejected'): void {
  app.db.run('UPDATE invitation SET state = ?, user_id = ? WHERE id = ?', state, user.id, inv.id);
  for (const n of app.store.list('notification', { user_id: user.id })) {
    if (n.invitation?.id === inv.id) app.store.put('notification', { ...n, invitation: { id: inv.id, state }, is_unread: false, updated_at: now() });
  }
  const to = new Set([inv.inviter_id]);
  if (inv.workspace_id && state === 'accepted') for (const m of app.store.list('workspace_member', { workspace_id: inv.workspace_id, role: 'admin' })) to.add(m.user_id);
  to.delete(user.id);
  for (const id of to) {
    if (!getUser(app, id)) continue;
    notify(app, id, `${inv.project_id ? 'share' : 'workspace'}_invitation_${state}`, {
      actor_id: user.id, project_id: inv.project_id, workspace_id: inv.workspace_id, text: targetName(app, inv) ?? '',
    });
  }
}

export function cancel(app: AppContext, target: Target, id: ID): void {
  app.transaction(() => {
    const inv = app.db.get<Invitation>(
      `DELETE FROM invitation WHERE id = ? AND state = 'invited' AND project_id IS ? AND workspace_id IS ? RETURNING *`, id, target.project_id, target.workspace_id);
    if (!inv) throw notFound('Invitation');
    withdraw(app, inv);
  });
}
function withdraw(app: AppContext, inv: Invitation): void {
  const user = getUserByEmail(app, inv.email);
  for (const n of user ? app.store.list('notification', { user_id: user.id }) : []) if (n.invitation?.id === inv.id) app.store.remove('notification', n.id);
}

/** After somebody left, was removed or lost rights: the links they made must not give back what they may no longer give. Inside the transaction. */
export function dropInvitations(app: AppContext, actor: ID, { type, args }: Command): void {
  if (!/^(project|workspace)_(leave|member_remove|member_update)$/.test(type)) return;
  const { store, db } = app;
  const user_id = type.endsWith('_leave') ? actor : (args as { user_id: ID }).user_id;
  for (const inv of db.all<Invitation>(`SELECT * FROM invitation WHERE inviter_id = ? AND state = 'invited'`, user_id)) {
    if (inv.project_id) {
      const role = projectRole(store, inv.project_id, user_id);
      if (role && can(role, 'manage_members')) continue;
    } else {
      const role = store.get('workspace_member', `${inv.workspace_id}:${user_id}`)?.role;
      if (role === 'admin' || (role === 'member' && inv.role === 'member')) continue;
    }
    db.run('DELETE FROM invitation WHERE id = ?', inv.id);
    withdraw(app, inv);
  }
}
export const pending = (app: AppContext, target: Target) =>
  app.db.all<Pick<Invitation, 'id' | 'email' | 'role' | 'state' | 'inviter_id' | 'created_at'>>(
    `SELECT id, email, role, state, inviter_id, created_at FROM invitation WHERE state = 'invited' AND project_id IS ? AND workspace_id IS ? ORDER BY created_at`,
    target.project_id, target.workspace_id);
