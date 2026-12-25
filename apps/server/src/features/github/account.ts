import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { GITHUB_LIMITS, GITHUB_REPO, type GithubDevice, type GithubDevicePoll, type GithubRepo, type GithubStatus, type GithubUnread, type ID } from '@dumpit/shared';
import type { AppContext } from '../../context.ts';
import { now } from '../../db.ts';
import { ApiError, notFound } from '../../errors.ts';
import { body, query, str } from '../../http.ts';
import { getUser } from '../../users.ts';
import { githubError, type Hub, login, pages, rest, segment } from './client.ts';

export const GITHUB_ACCOUNT_SQL = `
  CREATE TABLE github_account (
    user_id TEXT PRIMARY KEY, account_id INTEGER NOT NULL, login TEXT NOT NULL, -- the id is GitHub's, the login can be renamed
    method TEXT NOT NULL, token TEXT NOT NULL, -- encrypted, like refresh_token
    refresh_token TEXT, expires_at TEXT, repos TEXT NOT NULL DEFAULT '[]', broken INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL
  ) STRICT;
`;
interface Account { user_id: ID; account_id: number; login: string; method: 'oauth' | 'token'; token: string; refresh_token: string | null; expires_at: string | null; repos: string; broken: number }
/** What GitHub hands out, not encrypted. */
interface Grant { token: string; refresh: string | null; expires_at: string | null }

const REFRESH_BEFORE = 5 * 60_000;

// ---------- encryption ----------
/** Next to the database and not in it, so that no backup contains it. */
function readKey(app: AppContext, create = false): Buffer {
  const path = join(app.config.dataDir, 'github.key');
  try {
    const key = readFileSync(path);
    if (key.length === 32) return key;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  if (!create) throw new Error('github.key is missing or damaged');
  rmSync(path, { force: true }); // cut off by a crash or a full disk: nothing can be decrypted with it
  try {
    writeFileSync(path, randomBytes(32), { flag: 'wx', mode: 0o600, flush: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  return readKey(app);
}

type Purpose = 'token' | 'refresh';
/** Bound to the user and the purpose, so that a value copied to another row or column is worthless. */
const aad = (user_id: ID, purpose: Purpose) => Buffer.from(`${purpose}:${user_id}`);

function encrypt(app: AppContext, user_id: ID, purpose: Purpose, text: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', readKey(app, true), iv).setAAD(aad(user_id, purpose));
  const data = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}
function decrypt(app: AppContext, user_id: ID, purpose: Purpose, text: string): string | null {
  try {
    const data = Buffer.from(text, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', readKey(app), data.subarray(0, 12), { authTagLength: 16 }).setAAD(aad(user_id, purpose)).setAuthTag(data.subarray(12, 28));
    return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

// ---------- state in memory ----------
interface Attempt { device_code: string; expires: number; interval: number; next: number; grant?: Grant; running?: Promise<GithubDevicePoll> | undefined }
/** Belongs to one connection. Connecting and disconnecting replace it, so whoever still holds the old one after an await knows that the
 *  answer is out of date, and what is written into it is lost. */
interface State { attempt?: Attempt | undefined; refresh?: Promise<void> | undefined; unread?: { at: number; answer: Promise<GithubUnread> } }
const memory = new WeakMap<AppContext, { users: Map<ID, State>; refreshes: Set<Promise<void>> }>();
function memoryOf(app: AppContext) {
  let all = memory.get(app);
  if (!all) memory.set(app, (all = { users: new Map(), refreshes: new Set() }));
  return all;
}
export function stateOf(app: AppContext, user_id: ID): State {
  const { users } = memoryOf(app);
  let state = users.get(user_id);
  if (!state) users.set(user_id, (state = {}));
  return state;
}
export const forget = (app: AppContext, user_id: ID) => void memoryOf(app).users.delete(user_id);
function checkCurrent(app: AppContext, user_id: ID, state: State): void {
  if (stateOf(app, user_id) !== state) throw new ApiError('conflict', 'The connection to GitHub was changed in the meantime');
}

// ---------- the stored connection ----------
const find = (app: AppContext, user_id: ID) => app.db.get<Account>('SELECT * FROM github_account WHERE user_id = ?', user_id);
const expired = (a: Account, early = 0) => a.expires_at !== null && Date.parse(a.expires_at) - early <= Date.now();
const canRefresh = (app: AppContext, a: Account) => a.refresh_token !== null && app.config.githubClientId !== null;

/** null = the user has to connect again. */
const tokenOf = (app: AppContext, a: Account) => (a.broken || (expired(a) && !canRefresh(app, a)) ? null : decrypt(app, a.user_id, 'token', a.token));

function usable(app: AppContext, user_id: ID): { account: Account; token: string } {
  const account = find(app, user_id);
  if (!account) throw githubError('github_not_connected');
  const token = tokenOf(app, account);
  if (token === null) throw githubError('github_reconnect');
  return { account, token };
}

function statusOf(app: AppContext, user_id: ID): GithubStatus {
  const a = find(app, user_id);
  return {
    connected: Boolean(a), needs_reconnect: a !== undefined && tokenOf(app, a) === null, login: a?.login ?? null, method: a?.method ?? null,
    device_flow: app.config.githubClientId !== null, repos: a ? JSON.parse(a.repos) : [],
  };
}

function grantOf({ access_token, refresh_token, expires_in }: Record<string, unknown>): Grant | null {
  if (typeof access_token !== 'string' || !access_token) return null;
  const seconds = Number(expires_in);
  // Older OAuth apps give neither a refresh token nor an end.
  return { token: access_token, refresh: typeof refresh_token === 'string' && refresh_token ? refresh_token : null, expires_at: seconds > 0 ? new Date(Date.now() + seconds * 1000).toISOString() : null };
}
const sealed = (app: AppContext, user_id: ID, { token, refresh, expires_at }: Grant) =>
  [encrypt(app, user_id, 'token', token), refresh && encrypt(app, user_id, 'refresh', refresh), expires_at] as const;

async function refreshToken(app: AppContext, a: Account): Promise<void> {
  const answer = await login(app, 'oauth/access_token', { client_id: app.config.githubClientId!, grant_type: 'refresh_token', refresh_token: decrypt(app, a.user_id, 'refresh', a.refresh_token!) ?? '' });
  const grant = grantOf(answer);
  // The user may have disconnected or connected again since, therefore only while the row still has the token that was used.
  if (grant) app.db.run('UPDATE github_account SET token = ?, refresh_token = ?, expires_at = ? WHERE user_id = ? AND refresh_token = ?', ...sealed(app, a.user_id, grant), a.user_id, a.refresh_token);
  else {
    app.log.warn({ reason: String(answer.error).slice(0, 100) }, 'GitHub does not renew a token');
    if (answer.error === undefined) throw githubError('github_unavailable');
    app.db.run('UPDATE github_account SET broken = 1 WHERE user_id = ? AND refresh_token = ?', a.user_id, a.refresh_token); // a refusal is final
  }
}

/** Everything that talks to GitHub for a user starts here. */
export async function connect(app: AppContext, user_id: ID, signal?: AbortSignal): Promise<Hub> {
  let { account, token } = usable(app, user_id);
  if (expired(account, REFRESH_BEFORE) && canRefresh(app, account)) {
    const state = stateOf(app, user_id);
    if (!state.refresh) {
      // A refresh token works once. Hence one attempt for everybody who waits, and no signal that could abort it.
      const { refreshes } = memoryOf(app);
      const work: Promise<void> = refreshToken(app, account).finally(() => { state.refresh = undefined; refreshes.delete(work); });
      refreshes.add((state.refresh = work));
    }
    try {
      await state.refresh;
    } catch (error) {
      if (!(error instanceof ApiError) || expired(account)) throw error;
    }
    ({ account, token } = usable(app, user_id));
  }
  return {
    app, token, signal,
    // Somebody who connected again or a refresh may have replaced the token during the call.
    refused: () => githubError(app.db.run('UPDATE github_account SET broken = 1 WHERE user_id = ? AND token = ?', user_id, account.token) ? 'github_reconnect' : 'github_unavailable'),
  };
}

/** Before the database closes: GitHub has already withdrawn the old tokens, so the new ones have to be stored. */
export const refreshesDone = async (app: AppContext) => void (await Promise.allSettled(memoryOf(app).refreshes));

/** Checks the token and stores the connection. */
async function save(app: AppContext, user_id: ID, state: State, method: Account['method'], grant: Grant): Promise<GithubStatus> {
  const user = await rest<{ id?: unknown; login?: unknown } | null>({ app, token: grant.token, refused: () => githubError('github_token_invalid') }, 'GET', 'user');
  if (typeof user?.login !== 'string' || !Number.isSafeInteger(user.id)) throw githubError('github_unavailable');
  const [account_id, name] = [user.id as number, user.login];
  checkCurrent(app, user_id, state);
  if (!getUser(app, user_id)) throw notFound('User');
  const values = sealed(app, user_id, grant);
  app.db.transaction(() => {
    app.db.run('DELETE FROM github_link WHERE user_id = ? AND account_id <> ?', user_id, account_id);
    const repos = app.db.get<{ repos: string }>('SELECT repos FROM github_account WHERE user_id = ? AND account_id = ?', user_id, account_id)?.repos ?? '[]';
    app.db.run('INSERT OR REPLACE INTO github_account (user_id, account_id, login, method, token, refresh_token, expires_at, repos, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      user_id, account_id, name, method, ...values, repos, now());
  });
  forget(app, user_id);
  return statusOf(app, user_id);
}

async function redeem(app: AppContext, user_id: ID, state: State, attempt: Attempt): Promise<GithubDevicePoll> {
  const over = (code: 'github_denied' | 'github_expired' | 'github_unavailable') => {
    if (state.attempt === attempt) state.attempt = undefined; // not one that was started meanwhile
    return githubError(code);
  };
  // The code works once. If GitHub fails right afterwards, the next poll goes on with the token.
  if (!attempt.grant) {
    if (attempt.expires <= Date.now()) throw over('github_expired');
    // Asking too early would make GitHub raise the interval.
    if (attempt.next > Date.now()) return { state: 'pending', interval: attempt.interval };
    attempt.next = Date.now() + attempt.interval * 1000;
    const answer = await login(app, 'oauth/access_token', { client_id: app.config.githubClientId!, device_code: attempt.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' });
    const grant = grantOf(answer);
    if (grant) attempt.grant = grant;
    else if (answer.error === 'authorization_pending') return { state: 'pending', interval: attempt.interval };
    else if (answer.error === 'slow_down') {
      attempt.interval = Math.max(Number(answer.interval) || 0, attempt.interval + 5);
      attempt.next = Date.now() + attempt.interval * 1000;
      return { state: 'pending', interval: attempt.interval };
    } else if (answer.error === 'access_denied') throw over('github_denied');
    else if (answer.error === 'expired_token' || answer.error === 'incorrect_device_code') throw over('github_expired');
    else {
      app.log.warn({ reason: String(answer.error).slice(0, 100) }, 'GitHub refuses the device flow. Check GITHUB_CLIENT_ID and whether the OAuth app allows it');
      throw over('github_unavailable');
    }
  }
  return { state: 'connected', status: await save(app, user_id, state, 'oauth', attempt.grant!) };
}

export function accountRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const { db } = app;
  const session = { config: { session: true } };
  const limited = (max: number) => ({ config: { session: true, rateLimit: { max, timeWindow: '1 minute', keyGenerator: (req: FastifyRequest) => req.user.id } } });

  api.get('/github', session, async (req) => statusOf(app, req.user.id));

  api.delete('/github', session, async (req, reply) => {
    db.run('DELETE FROM github_account WHERE user_id = ?', req.user.id);
    forget(app, req.user.id);
    return reply.code(204).send();
  });

  api.post('/github/token', { ...limited(20), schema: body({ token: str(1000, 1) }) }, async (req) => {
    const token = (req.body as { token: string }).token.trim();
    if (!/^[\x21-\x7e]+$/.test(token)) throw githubError('github_token_invalid');
    return save(app, req.user.id, stateOf(app, req.user.id), 'token', { token, refresh: null, expires_at: null });
  });

  api.post('/github/device', limited(20), async (req): Promise<GithubDevice> => {
    const { githubClientId, githubUrl } = app.config;
    if (!githubClientId) throw new ApiError('not_found', 'The login with GitHub is not set up on this server');
    const state = stateOf(app, req.user.id);
    const { device_code, user_code, verification_uri, expires_in, interval = 5, error } = await login(app, 'device/code', { client_id: githubClientId, scope: 'repo' });
    checkCurrent(app, req.user.id, state);
    if (typeof device_code !== 'string' || typeof user_code !== 'string' || typeof expires_in !== 'number' || typeof interval !== 'number'
      || typeof verification_uri !== 'string' || URL.parse(verification_uri)?.origin !== new URL(githubUrl).origin) {
      app.log.warn({ reason: String(error).slice(0, 100) }, 'GitHub refuses the device flow. Check GITHUB_CLIENT_ID and whether the OAuth app allows it');
      throw githubError('github_unavailable');
    }
    state.attempt = { device_code, expires: Date.now() + expires_in * 1000, interval, next: Date.now() + interval * 1000 };
    return { user_code, verification_uri, expires_in, interval };
  });

  api.post('/github/device/poll', limited(60), async (req) => {
    const state = stateOf(app, req.user.id);
    const { attempt } = state;
    if (!attempt) throw notFound('Attempt to connect');
    return (attempt.running ??= redeem(app, req.user.id, state, attempt).finally(() => { attempt.running = undefined; }));
  });

  interface Repo { full_name: string; description: string | null; private: boolean }
  const show = (r: Repo): GithubRepo => ({ name: r.full_name, description: r.description, is_private: r.private });
  api.get('/github/repos', session, async (req) => {
    const q = query(req, 'q')?.trim().toLowerCase();
    const hub = await connect(app, req.user.id);
    // shortcut: searches the 300 most recently used repositories, GitHub has no search in this list. More pages if somebody misses one.
    const { rows } = await pages<Repo>(hub, 'user/repos?sort=pushed', 100, q ? 3 : 1);
    const results = q ? rows.filter((r) => r.full_name.toLowerCase().includes(q)) : rows;
    // Public repositories of others are not in the list, but can be chosen by their full name.
    if (q && GITHUB_REPO.test(q) && !results.some((r) => r.full_name.toLowerCase() === q)) {
      const other = await findRepo(hub, q).catch((error: ApiError) => { if (error.code !== 'not_found' && error.code !== 'github_forbidden') throw error; });
      if (other) results.unshift(other);
    }
    return { results: results.slice(0, 100).map(show) };
  });

  const repos = { type: 'array', maxItems: GITHUB_LIMITS.repos, items: { type: 'string', pattern: GITHUB_REPO.source } };
  api.put('/github/repos', { ...session, schema: body({ repos }) }, async (req) => {
    const state = stateOf(app, req.user.id);
    const hub = await connect(app, req.user.id);
    const known = new Map((JSON.parse(find(app, req.user.id)!.repos) as string[]).map((name) => [name.toLowerCase(), name]));
    const names = await Promise.all((req.body as { repos: string[] }).repos.map(async (name) => known.get(name.toLowerCase()) ?? (await findRepo(hub, name)).full_name));
    checkCurrent(app, req.user.id, state);
    db.run('UPDATE github_account SET repos = ? WHERE user_id = ?', JSON.stringify([...new Set(names)]), req.user.id);
    return statusOf(app, req.user.id);
  });

  const findRepo = (hub: Hub, name: string) => rest<Repo>(hub, 'GET', repoPath(name));
}

/** `name` is checked with GITHUB_REPO. */
export const repoPath = (name: string) => `repos/${name.split('/').map(segment).join('/')}`;
