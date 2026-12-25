import { randomUUID } from 'node:crypto';
import type { ID } from '@dumpit/shared';
import type { AppContext } from './context.ts';
import { newSecret, sha256 } from './crypto.ts';
import { now } from './db.ts';

export type TokenKind = 'session' | 'read' | 'write' | 'reset' | 'email';
export interface TokenRow { id: ID; user_id: ID; kind: TokenKind; name: string; created_at: string; last_used_at: string | null; expires_at: string | null }

export const isLogin = (kind: TokenKind) => kind === 'session' || kind === 'read' || kind === 'write';
const SESSION_DAYS = 90;
export const inHours = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

/** `name`: device of a session, label of an API token, new address of an email token. Only the hash is stored. */
export function createToken(app: AppContext, user_id: ID, kind: TokenKind, name: string, expires_at: string | null = null): { id: ID; token: string } {
  const token = newSecret(kind === 'session' ? 'ds_' : kind === 'read' || kind === 'write' ? 'da_' : '');
  const id = randomUUID();
  app.db.run('INSERT INTO token (id, user_id, kind, hash, name, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id, user_id, kind, sha256(token), name.slice(0, 200), now(), kind === 'session' ? inHours(24 * SESSION_DAYS) : expires_at);
  return { id, token };
}

/** Valid token of an active user. Looking up a hash leaks nothing usable through timing. */
export function findToken(app: AppContext, token: string): TokenRow | undefined {
  return app.db.get<TokenRow>(
    `SELECT t.id, t.user_id, t.kind, t.name, t.created_at, t.last_used_at, t.expires_at FROM token t JOIN user u ON u.id = t.user_id
     WHERE t.hash = ? AND (t.expires_at IS NULL OR t.expires_at > ?) AND u.is_disabled = 0 AND u.is_deleted = 0`, sha256(token), now());
}

/** At most one write per hour and token. */
export function touchToken(app: AppContext, token: TokenRow): void {
  if (token.last_used_at && token.last_used_at > inHours(-1)) return;
  app.db.run('UPDATE token SET last_used_at = ?, expires_at = ? WHERE id = ?', now(),
    token.kind === 'session' ? inHours(24 * SESSION_DAYS) : token.expires_at, token.id);
}
