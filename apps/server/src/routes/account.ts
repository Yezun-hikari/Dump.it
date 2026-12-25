import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { LIMITS, type UserStatus } from '@dumpit/shared';
import pkg from '../../package.json' with { type: 'json' };
import { type UserRow, visibleScopes } from '../access.ts';
import { hashPassword } from '../crypto.ts';
import { ApiError, invalid, notFound } from '../errors.ts';
import { canChat, canTranscribe } from '../features/assistant/provider.ts';
import { baseUrl, body, bool, email, type IdParams, oneOf, str } from '../http.ts';
import { mailInEnabled } from '../features/messaging/inbound.ts';
import { vapidKeys } from '../features/messaging/push.ts';
import { announcePending } from '../invitations.ts';
import { mailEnabled } from '../mail.ts';
import { me } from '../sync.ts';
import { createUser, deleteUser, getUser } from '../users.ts';
import { createResetLink, isRegistrationOpen } from './auth.ts';

export function accountRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const { db } = app;

  api.get('/info', { config: { public: true } }, async () => ({
    name: 'Dump.it', version: pkg.version, registration_open: isRegistrationOpen(app),
    features: { smtp: mailEnabled(app), ai: canChat(app), ai_transcribe: canTranscribe(app), push: true, mail_to_task: mailInEnabled(app), geocoder: Boolean(app.config.geocoderUrl), public_projects: app.adminSettings().public_projects }, vapid_key: vapidKeys(app).publicKey,
  }));
  api.get('/health', { config: { public: true }, logLevel: 'warn' }, async () => {
    db.get('SELECT 1 FROM meta');
    return { ok: true };
  });

  // ---------- profile ----------
  api.get('/me', async (req) => ({
    ...me(app, req.user.id), email_verified: Boolean(req.user.email_verified), two_factor: Boolean(req.user.totp_secret), created_at: req.user.created_at,
  }));

  const status = {
    type: ['object', 'null'], required: ['emoji', 'message', 'ends_at', 'pause_notifications', 'pause_karma'], additionalProperties: false,
    properties: {
      emoji: str(16), message: str(LIMITS.status_message), ends_at: { type: ['string', 'null'], format: 'date-time' }, pause_notifications: bool, pause_karma: bool,
    },
  };
  api.patch('/me', { schema: body({}, { name: str(100, 1), status }) }, async (req) => {
    const b = req.body as { name?: string; status?: UserStatus | null };
    const name = b.name?.trim();
    if (name === '') throw invalid('Please enter a name');
    if (b.status) {
      if (!b.status.emoji && !b.status.message.trim()) throw invalid('A status needs an emoji or a message');
      if (b.status.ends_at) {
        b.status.ends_at = new Date(b.status.ends_at).toISOString();
        if (b.status.ends_at <= new Date().toISOString()) throw invalid('The end must be in the future');
      }
    }
    db.transaction(() => {
      if (name) db.run('UPDATE user SET name = ? WHERE id = ?', name, req.user.id);
      if (b.status !== undefined) db.run('UPDATE user SET status = ? WHERE id = ?', b.status && JSON.stringify(b.status), req.user.id);
    });
    // Users are no entities, so the people around have to be told explicitly.
    app.notify(visibleScopes(db, req.user.id).full);
    return me(app, req.user.id);
  });

  // ---------- server administration ----------
  const admin = { config: { admin: true } };
  api.get('/admin/settings', admin, async () => app.adminSettings());
  api.patch('/admin/settings', { ...admin, schema: body({}, { registration: oneOf('open', 'invite', 'closed'), public_projects: bool }) }, async (req) => {
    const settings = JSON.stringify({ ...app.adminSettings(), ...(req.body as object) });
    db.run(`INSERT INTO meta VALUES ('admin_settings', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, settings);
    return app.adminSettings();
  });

  const shown = (u: UserRow) => ({
    id: u.id, email: u.email, name: u.name, is_admin: Boolean(u.is_admin), is_disabled: Boolean(u.is_disabled), two_factor: Boolean(u.totp_secret), created_at: u.created_at,
    last_used_at: db.get<{ at: string | null }>('SELECT max(last_used_at) AS at FROM token WHERE user_id = ?', u.id)!.at,
  });
  const find = (id: string) => {
    const user = getUser(app, id);
    if (!user) throw notFound('User');
    return user;
  };
  api.get('/admin/users', admin, async () => ({ results: db.all<UserRow>('SELECT * FROM user WHERE is_deleted = 0 ORDER BY created_at').map(shown) }));

  /** The new user sets the password through the returned link. */
  api.post('/admin/users', { ...admin, schema: body({ email, name: str(100, 1) }, { lang: oneOf('de', 'en'), is_admin: bool }) }, async (req, reply) => {
    const b = req.body as { email: string; name: string; lang?: 'de' | 'en'; is_admin?: boolean };
    if (!b.name.trim()) throw invalid('Please enter a name');
    const own = app.store.get('user_settings', req.user.id)!;
    const password = await hashPassword(randomUUID(), app.config.scryptN);
    const user = app.transaction(() => {
      const created = createUser(app, {
        email: b.email.trim().toLowerCase(), name: b.name.trim(), password, lang: b.lang ?? own.lang, timezone: own.timezone, is_admin: b.is_admin ?? false, email_verified: true,
      });
      announcePending(app, created);
      return created;
    });
    return reply.code(201).send({ user: shown(user), reset_link: createResetLink(app, user.id, baseUrl(req), 24 * 7) });
  });

  api.post<IdParams>('/admin/users/:id/reset-link', admin, async (req) => ({ reset_link: createResetLink(app, find(req.params.id).id, baseUrl(req), 24) }));

  api.patch<IdParams>('/admin/users/:id', {
    ...admin, schema: body({}, { name: str(100, 1), is_admin: bool, is_disabled: bool, two_factor: { const: false } }),
  }, async (req) => {
    const b = req.body as { name?: string; is_admin?: boolean; is_disabled?: boolean; two_factor?: false };
    if (b.name !== undefined && !b.name.trim()) throw invalid('Please enter a name');
    db.transaction(() => {
      const { id } = find(req.params.id);
      if (b.name) db.run('UPDATE user SET name = ? WHERE id = ?', b.name.trim(), id);
      if (b.is_admin !== undefined) db.run('UPDATE user SET is_admin = ? WHERE id = ?', Number(b.is_admin), id);
      if (b.is_disabled !== undefined) db.run('UPDATE user SET is_disabled = ? WHERE id = ?', Number(b.is_disabled), id);
      // For somebody who lost both phone and recovery codes.
      if (b.two_factor === false) {
        db.run('UPDATE user SET totp_secret = NULL, totp_pending = NULL WHERE id = ?', id);
        db.run('DELETE FROM recovery_code WHERE user_id = ?', id);
      }
      if (!db.get('SELECT 1 FROM user WHERE is_admin = 1 AND is_disabled = 0 AND is_deleted = 0')) throw new ApiError('conflict', 'The server needs at least one admin');
    });
    return shown(find(req.params.id));
  });

  api.delete<IdParams>('/admin/users/:id', admin, async (req, reply) => {
    if (req.params.id === req.user.id) throw invalid('Delete your own account in your settings');
    deleteUser(app, req.params.id);
    return reply.code(204).send();
  });
}
