import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { EngineContext, ID } from '@dumpit/shared';
import type { UserRow } from './access.ts';
import type { AppContext } from './context.ts';
import { ApiError, invalid } from './errors.ts';
import { findToken, isLogin, type TokenRow, touchToken } from './tokens.ts';
import { getUser } from './users.ts';

declare module 'fastify' {
  interface FastifyInstance { ctx: AppContext }
  interface FastifyRequest { user: UserRow; token: TokenRow; client: EngineContext['client'] }
  interface FastifyContextConfig {
    /** No login. Every other route below /api/v1 needs a bearer token. */
    public?: boolean;
    /** Only for people who logged in, not for API tokens. */
    session?: boolean;
    /** Server admins only, implies session. */
    admin?: boolean;
    /** Usable with a read-only API token although it is not a GET. */
    readable?: boolean;
  }
}

const CLIENTS: string[] = ['web', 'desktop', 'android'];

export function registerAuthentication(api: FastifyInstance): void {
  const { ctx } = api;
  api.addHook('onRequest', async (req) => {
    const { config } = req.routeOptions;
    if (config.public) return;
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const found = token ? findToken(ctx, token) : undefined;
    if (!found || !isLogin(found.kind)) throw new ApiError('unauthorized', 'Please log in');
    req.token = found;
    req.user = getUser(ctx, found.user_id)!;
    const session = found.kind === 'session';
    if ((config.session || config.admin) && !session) throw new ApiError('forbidden', 'API tokens cannot do this');
    if (config.admin && !req.user.is_admin) throw new ApiError('forbidden', 'Only for server admins');
    if (found.kind === 'read' && req.method !== 'GET' && req.method !== 'HEAD' && !config.readable) throw new ApiError('forbidden', 'This API token is read-only');
    const client = String(req.headers['x-dumpit-client']);
    req.client = session ? ((CLIENTS.includes(client) ? client : 'web') as EngineContext['client']) : 'api';
    touchToken(ctx, found);
  });
}

// ---------- request validation ----------
type Schema = Record<string, unknown>;
export const str = (max: number, min = 0): Schema => ({ type: 'string', minLength: min, maxLength: max });
export const email: Schema = { type: 'string', format: 'email', maxLength: 254 };
export const bool: Schema = { type: 'boolean' };
export const oneOf = (...values: unknown[]): Schema => ({ enum: values });
export const body = (required: Record<string, Schema>, optional: Record<string, Schema> = {}) => ({
  body: { type: 'object', required: Object.keys(required), properties: { ...required, ...optional }, additionalProperties: false },
});

export type IdParams = { Params: { id: ID } };

/** Query strings: a repeated parameter would arrive as a list. */
export function query(req: FastifyRequest, name: string): string | undefined {
  const value = (req.query as Record<string, unknown>)[name];
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string') throw invalid(`${name} may only be given once`);
  return value;
}
export function pageSize(req: FastifyRequest): number {
  const limit = Number(query(req, 'limit') ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw invalid('limit must be between 1 and 200');
  return limit;
}
export const encodeCursor = (parts: string[]) => Buffer.from(JSON.stringify(parts)).toString('base64url');
export function decodeCursor(req: FastifyRequest, length: number): string[] | undefined {
  const cursor = query(req, 'cursor');
  if (!cursor) return undefined;
  try {
    const parts = JSON.parse(Buffer.from(cursor, 'base64url').toString());
    if (Array.isArray(parts) && parts.length === length && parts.every((p) => typeof p === 'string')) return parts;
  } catch { /* same error */ }
  throw invalid('Invalid cursor');
}

/** For links in answers to the caller. Mails must use config.publicUrl, see mailEnabled(). */
export const baseUrl = (req: FastifyRequest) => req.server.ctx.config.publicUrl ?? `${req.protocol}://${req.host}`;
/** Secrets go behind "#", browsers do not send that part to servers or as referrer. */
export const links = {
  reset: (base: string, token: string) => `${base}/reset#${token}`,
  confirmEmail: (base: string, token: string) => `${base}/confirm-email#${token}`,
  invitation: (base: string, id: ID, secret: string) => `${base}/invite/${id}#${secret}`,
  workspace: (base: string, token: string) => `${base}/join#${token}`,
  publicProject: (base: string, token: string) => `${base}/public/${token}`,
};
