import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { ID, Lang } from '@dumpit/shared';
import type { UserRow } from '../access.ts';
import type { AppContext } from '../context.ts';
import { hashPassword, newRecoveryCodes, newTotpSecret, sha256, verifyPassword, verifyTotp } from '../crypto.ts';
import { ApiError, invalid, notFound } from '../errors.ts';
import { baseUrl, body, bool, email, type IdParams, links, oneOf, str } from '../http.ts';
import { loginAlert } from '../features/messaging/login-alert.ts';
import { accept, announcePending, openInvitation } from '../invitations.ts';
import { mailEnabled, sendMail, texts } from '../mail.ts';
import { me } from '../sync.ts';
import { createToken, findToken, inHours } from '../tokens.ts';
import { createUser, deleteUser, getUser, getUserByEmail, joinWorkspace, langOf } from '../users.ts';

const COMMON = new Set(('password password1 password12 password123 password1234 passw0rd 12345678 123456789 1234567890 11111111 00000000 87654321 qwertyui qwerty123 ' +
  'qwertyuiop qwertz123 qwertzui qwertzuiop 1q2w3e4r 1qaz2wsx iloveyou sunshine princess football baseball superman trustno1 letmein1 welcome1 welcome123 admin123 ' +
  'administrator passwort passwort1 passwort123 hallo123 schatzi1 geheim123 ichliebedich abcd1234 abc12345 changeme computer internet dumpit123').split(' '));

export function checkPassword(password: string, address: string): string {
  const p = password.toLowerCase();
  if (password.length < 8) throw invalid('The password needs at least 8 characters');
  if (COMMON.has(p) || new Set(p).size < 3) throw invalid('This password is too easy to guess');
  if (p.includes(address.toLowerCase()) || p === address.toLowerCase().split('@')[0]) throw invalid('The password must not contain your email address');
  return password;
}

function checkTimezone(timezone: string): string {
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
    return timezone;
  } catch {
    throw invalid('Unknown time zone');
  }
}

/** Six digits could be guessed from many addresses. Only counts after the right password, so strangers cannot lock anybody out. */
const failures = new WeakMap<AppContext, Map<ID, { count: number; until: number }>>();

function checkSecondFactor(app: AppContext, user: UserRow, code: string | undefined): void {
  if (!user.totp_secret) return;
  if (!code) throw new ApiError('two_factor_required', 'Enter the code from your authenticator app');
  let map = failures.get(app);
  if (!map) failures.set(app, (map = new Map()));
  const failed = map.get(user.id);
  const current = failed && failed.until > Date.now() ? failed : { count: 0, until: Date.now() + 15 * 60_000 };
  if (current.count >= 10) throw new ApiError('rate_limited', 'Too many wrong codes. Try again in 15 minutes');

  const normalized = code.replace(/[\s-]/g, '').toLowerCase();
  const step = verifyTotp(user.totp_secret, normalized, user.totp_last);
  const valid = step !== null
    ? app.db.run('UPDATE user SET totp_last = ? WHERE id = ? AND totp_last < ?', step, user.id, step) === 1
    : app.db.run('DELETE FROM recovery_code WHERE user_id = ? AND hash = ?', user.id, sha256(`${user.id}:${normalized}`)) === 1;
  if (valid) return void map.delete(user.id);
  map.set(user.id, { ...current, count: current.count + 1 });
  throw new ApiError('two_factor_invalid', 'The code is wrong or was already used');
}

type Credentials = { password: string; code?: string };
const credentials = [{ password: str(256) }, { code: str(20) }] as const;

/** For sensitive changes by somebody who is already logged in. */
async function confirm(app: AppContext, req: FastifyRequest): Promise<UserRow> {
  const { password, code } = req.body as Credentials;
  if (!(await verifyPassword(password, req.user.password, app.config.scryptN))) throw new ApiError('forbidden', 'The password is wrong');
  const user = getUser(app, req.user.id);
  if (!user) throw new ApiError('unauthorized', 'Please log in');
  checkSecondFactor(app, user, code);
  return user;
}

function newCodes(app: AppContext, user_id: ID): string[] {
  const codes = newRecoveryCodes();
  app.db.transaction(() => {
    app.db.run('DELETE FROM recovery_code WHERE user_id = ?', user_id);
    for (const code of codes) app.db.run('INSERT INTO recovery_code (user_id, hash) VALUES (?, ?)', user_id, sha256(`${user_id}:${code}`));
  });
  return codes;
}

const deviceName = (req: FastifyRequest) => (req.body as { device?: string }).device || req.headers['user-agent'] || 'Unknown device';

export function createResetLink(app: AppContext, user_id: ID, base: string, hours: number): string {
  app.db.run(`DELETE FROM token WHERE user_id = ? AND kind = 'reset'`, user_id);
  return links.reset(base, createToken(app, user_id, 'reset', '', inHours(hours)).token);
}

async function sendConfirmation(app: AppContext, user_id: ID, address: string): Promise<boolean> {
  app.db.run(`DELETE FROM token WHERE user_id = ? AND kind = 'email'`, user_id);
  const { token } = createToken(app, user_id, 'email', address, inHours(24));
  return sendMail(app, { to: address, ...texts.confirmEmail(langOf(app, user_id), links.confirmEmail(app.config.publicUrl!, token)) });
}

export const isRegistrationOpen = (app: AppContext) =>
  app.adminSettings().registration === 'open' || !app.db.get('SELECT 1 FROM user');

export function authRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const { db, config } = app;
  const rateLimit = { max: config.authRateLimit, timeWindow: '1 minute' };
  const open = { public: true, rateLimit };
  const session = { session: true };
  const guarded = { session: true, rateLimit };

  api.post('/auth/register', {
    config: open,
    schema: body({ email, name: str(100, 1), password: str(256) }, {
      lang: oneOf('de', 'en'), timezone: str(60), device: str(200), workspace_token: str(200),
      invitation: { type: 'object', required: ['id', 'secret'], properties: { id: str(64), secret: str(200) } },
    }),
  }, async (req) => {
    const b = req.body as { email: string; name: string; password: string; lang?: Lang; timezone?: string; workspace_token?: string; invitation?: { id: ID; secret: string } };
    const address = b.email.trim().toLowerCase();
    const name = b.name.trim();
    if (!name) throw invalid('Please enter a name');
    const timezone = checkTimezone(b.timezone ?? 'UTC');
    /** Checked before the expensive hash and again after it, because the answer may have changed meanwhile. */
    const authorize = () => {
      const mode = app.adminSettings().registration;
      const first = !db.get('SELECT 1 FROM user');
      const invitation = b.invitation && openInvitation(app, b.invitation.id, null, b.invitation.secret);
      const workspace = b.workspace_token ? app.store.list('workspace', { invite_token: b.workspace_token })[0] : undefined;
      if (!first && (mode === 'closed' || (mode === 'invite' && !invitation && !workspace))) throw new ApiError('forbidden', 'Registration is only possible with an invitation');
      return { first, invitation, workspace };
    };
    authorize();
    const password = await hashPassword(checkPassword(b.password, address), config.scryptN);
    const user = app.transaction(() => {
      const { first, invitation, workspace } = authorize();
      const created = createUser(app, { email: address, name, password, lang: b.lang ?? 'en', timezone, is_admin: first, email_verified: false });
      if (invitation) accept(app, invitation, created);
      if (workspace) joinWorkspace(app, workspace.id, created.id, 'member');
      announcePending(app, created);
      return created;
    });
    if (mailEnabled(app)) void sendConfirmation(app, user.id, user.email);
    loginAlert(app, user, deviceName(req), req.ip, true);
    return { token: createToken(app, user.id, 'session', deviceName(req)).token, user: me(app, user.id) };
  });

  api.post('/auth/login', { config: open, schema: body({ email: str(254), password: str(256) }, { code: str(20), device: str(200) }) }, async (req) => {
    const b = req.body as Credentials & { email: string };
    const found = getUserByEmail(app, b.email.trim());
    const correct = await verifyPassword(b.password, found?.password, config.scryptN);
    const user = found && getUser(app, found.id);
    if (!correct || !user || user.is_disabled || user.password !== found.password) throw new ApiError('unauthorized', 'Email address or password is wrong');
    checkSecondFactor(app, user, b.code);
    loginAlert(app, user, deviceName(req), req.ip);
    return { token: createToken(app, user.id, 'session', deviceName(req)).token, user: me(app, user.id) };
  });

  api.post('/auth/logout', { config: session }, async (req, reply) => {
    db.run('DELETE FROM token WHERE id = ?', req.token.id);
    return reply.code(204).send();
  });

  api.post('/auth/forgot', { config: open, schema: body({ email: str(254) }) }, async (req) => {
    const user = getUserByEmail(app, (req.body as { email: string }).email.trim());
    // Neither awaited nor reported, both would reveal whether the account exists.
    if (user && !user.is_disabled && mailEnabled(app)) {
      void sendMail(app, { to: user.email, ...texts.reset(langOf(app, user.id), createResetLink(app, user.id, config.publicUrl!, 1)) });
    }
    return { ok: true };
  });

  api.post('/auth/reset', { config: open, schema: body({ token: str(200), password: str(256) }) }, async (req) => {
    const b = req.body as { token: string; password: string };
    const find = () => {
      const token = findToken(app, b.token);
      if (token?.kind !== 'reset') throw invalid('This link is invalid or expired');
      return token;
    };
    const hash = await hashPassword(checkPassword(b.password, getUser(app, find().user_id)!.email), config.scryptN);
    db.transaction(() => {
      const { user_id } = find();
      db.run('UPDATE user SET password = ? WHERE id = ?', hash, user_id);
      db.run('DELETE FROM token WHERE user_id = ?', user_id);
    });
    return { ok: true };
  });

  api.post('/auth/password', { config: guarded, schema: body({ ...credentials[0], new_password: str(256) }, credentials[1]) }, async (req) => {
    const { new_password } = req.body as { new_password: string };
    checkPassword(new_password, req.user.email);
    const hash = await hashPassword(new_password, config.scryptN);
    const user = await confirm(app, req);
    db.transaction(() => {
      db.run('UPDATE user SET password = ? WHERE id = ?', hash, user.id);
      db.run(`DELETE FROM token WHERE user_id = ? AND kind IN ('session', 'reset') AND id <> ?`, user.id, req.token.id);
    });
    return { ok: true };
  });

  const setEmail = (user_id: ID, address: string, verified: boolean) => app.transaction(() => {
    const other = getUserByEmail(app, address);
    if (other && other.id !== user_id) throw new ApiError('conflict', 'There is already an account with this email address');
    db.run('UPDATE user SET email = ?, email_verified = ? WHERE id = ?', address, Number(verified), user_id);
    db.run(`DELETE FROM token WHERE user_id = ? AND kind IN ('reset', 'email')`, user_id);
    announcePending(app, getUser(app, user_id)!);
  });

  /** Also used with the current address to get a new confirmation mail. */
  api.post('/auth/email', { config: guarded, schema: body({ ...credentials[0], email }, credentials[1]) }, async (req) => {
    const user = await confirm(app, req);
    const address = (req.body as { email: string }).email.trim().toLowerCase();
    if (!mailEnabled(app)) {
      setEmail(user.id, address, false);
      return { state: 'changed' };
    }
    if (!(await sendConfirmation(app, user.id, address))) throw new ApiError('internal', 'The confirmation mail could not be sent');
    return { state: 'confirmation_sent' };
  });

  api.post('/auth/email/confirm', { config: open, schema: body({ token: str(200) }) }, async (req) => {
    const token = findToken(app, (req.body as { token: string }).token);
    if (token?.kind !== 'email') throw invalid('This link is invalid or expired');
    setEmail(token.user_id, token.name, true);
    return { ok: true };
  });

  api.delete('/auth/account', { config: guarded, schema: body(...credentials) }, async (req, reply) => {
    deleteUser(app, (await confirm(app, req)).id);
    return reply.code(204).send();
  });

  // ---------- two-factor authentication ----------
  api.post('/auth/2fa/setup', { config: guarded, schema: body(...credentials) }, async (req) => {
    const user = await confirm(app, req);
    if (user.totp_secret) throw new ApiError('conflict', 'Two-factor authentication is already on');
    const secret = newTotpSecret();
    db.run('UPDATE user SET totp_pending = ? WHERE id = ?', secret, user.id);
    return { secret, otpauth_url: `otpauth://totp/${encodeURIComponent(`Dump.it:${user.email}`)}?secret=${secret}&issuer=Dump.it` };
  });

  api.post('/auth/2fa/enable', { config: guarded, schema: body({ code: str(20) }, { logout_others: bool }) }, async (req) => {
    const { code, logout_others = true } = req.body as { code: string; logout_others?: boolean };
    const { id, totp_pending } = req.user;
    const step = totp_pending && verifyTotp(totp_pending, code.replace(/\s/g, ''), 0);
    if (!step) throw new ApiError('two_factor_invalid', 'The code is wrong');
    return db.transaction(() => {
      db.run('UPDATE user SET totp_secret = totp_pending, totp_pending = NULL, totp_last = ? WHERE id = ?', step, id);
      if (logout_others) db.run(`DELETE FROM token WHERE user_id = ? AND kind = 'session' AND id <> ?`, id, req.token.id);
      return { recovery_codes: newCodes(app, id) };
    });
  });

  api.post('/auth/2fa/disable', { config: guarded, schema: body(...credentials) }, async (req) => {
    const { id } = await confirm(app, req);
    db.transaction(() => {
      db.run('UPDATE user SET totp_secret = NULL, totp_pending = NULL WHERE id = ?', id);
      db.run('DELETE FROM recovery_code WHERE user_id = ?', id);
    });
    return { ok: true };
  });

  /** Only hashes are stored, so codes can be renewed but not shown again. */
  api.post('/auth/recovery-codes', { config: guarded, schema: body(...credentials) }, async (req) => {
    const user = await confirm(app, req);
    if (!user.totp_secret) throw new ApiError('conflict', 'Two-factor authentication is off');
    return { recovery_codes: newCodes(app, user.id) };
  });

  // ---------- sessions and API tokens ----------
  const list = (user_id: ID, kinds: string) =>
    db.all<{ id: ID; kind: string; name: string; created_at: string; last_used_at: string | null }>(
      `SELECT id, kind, name, created_at, last_used_at FROM token WHERE user_id = ? AND kind IN (${kinds}) AND (expires_at IS NULL OR expires_at > strftime('%Y-%m-%dT%H:%M:%fZ')) ORDER BY created_at DESC`, user_id);

  api.get('/auth/sessions', { config: session }, async (req) => ({
    results: list(req.user.id, `'session'`).map(({ kind: _, ...s }) => ({ ...s, current: s.id === req.token.id })),
  }));
  api.get('/auth/tokens', { config: session }, async (req) => ({
    results: list(req.user.id, `'read', 'write'`).map(({ kind, ...t }) => ({ ...t, scope: kind })),
  }));
  for (const [path, kinds] of [['sessions', `'session'`], ['tokens', `'read', 'write'`]] as const) {
    api.delete<IdParams>(`/auth/${path}/:id`, { config: session }, async (req, reply) => {
      if (!db.run(`DELETE FROM token WHERE id = ? AND user_id = ? AND kind IN (${kinds})`, req.params.id, req.user.id)) throw notFound('Token');
      return reply.code(204).send();
    });
  }
  api.post('/auth/tokens', { config: session, schema: body({ name: str(100, 1), scope: oneOf('read', 'write') }) }, async (req, reply) => {
    const { name, scope } = req.body as { name: string; scope: 'read' | 'write' };
    return reply.code(201).send({ name, scope, ...createToken(app, req.user.id, scope, name) });
  });
}
