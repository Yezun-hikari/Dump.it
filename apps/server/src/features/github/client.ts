import type { AppContext } from '../../context.ts';
import { ApiError, invalid } from '../../errors.ts';
import { type Answer, request } from '../messaging/net.ts';

const MAX_BYTES = 32 * 1024 * 1024; // 51 texts of 65,536 characters at once, and the HTML of each is about three times as long
const RATE_LIMIT = /rate limit/i;

const MESSAGES = {
  github_not_connected: 'GitHub is not connected',
  github_reconnect: 'GitHub no longer accepts the connection. Please connect again',
  github_token_invalid: 'GitHub does not accept this token',
  github_denied: 'The connection was declined on GitHub',
  github_expired: 'The code has expired. Please start again',
  github_forbidden: 'GitHub does not allow this',
  github_rejected: 'GitHub does not accept these values',
  github_rate_limited: 'The request limit of GitHub is used up. Please wait a moment',
  github_unavailable: 'GitHub does not answer or answers with an error',
  not_found: 'Not found on GitHub',
};
type Code = keyof typeof MESSAGES;
export const githubError = (code: Code) => new ApiError(code, MESSAGES[code]);

/** A token and what to do when GitHub refuses it. */
export interface Hub { app: AppContext; token: string; signal?: AbortSignal | undefined; refused(): ApiError }

/** The answer of GitHub only goes to the log: clients translate the code. */
function failure({ app, token, signal }: Hub, code: Code, reason: string, status?: number): ApiError {
  if (code !== 'not_found' && !signal?.aborted) app.log.warn({ code, status, reason: reason.replaceAll(token, '…').slice(0, 300) }, 'GitHub request failed');
  return githubError(code);
}

/** Without the message of JSON.parse, which quotes the text and with it perhaps a token. */
function parse(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    throw new Error('No valid JSON');
  }
}

async function send(hub: Hub, method: string, url: URL, body: string | undefined, redirects = 3): Promise<Answer> {
  const answer = await request(hub.app, url.href, {
    method, maxBytes: MAX_BYTES, ...(hub.signal && { signal: hub.signal }), ...(body !== undefined && { body }),
    headers: { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', authorization: `Bearer ${hub.token}`, ...(body !== undefined && { 'content-type': 'application/json' }) },
  });
  // Renamed repositories. Not left to request(), because the token must not go to another server.
  if (method === 'GET' && [301, 302, 307, 308].includes(answer.status) && redirects > 0) {
    const next = URL.parse(answer.headers.location ?? '', url);
    if (next?.origin === url.origin) return send(hub, method, next, undefined, redirects - 1);
  }
  return answer;
}

/** `path` without a leading slash, its variable parts made with segment(). With `raw` a successful answer is the text itself, not JSON. */
export async function rest<T>(hub: Hub, method: string, path: string, body?: object, raw = false): Promise<T> {
  let answer: Answer;
  let data: unknown;
  try {
    answer = await send(hub, method, new URL(`${hub.app.config.githubApiUrl}/${path}`), body && JSON.stringify(body));
    const ok = answer.status >= 200 && answer.status < 300;
    if (ok && raw) return answer.body.toString('utf8') as T;
    // Errors of a proxy in between are HTML; there the status says enough.
    if (answer.body.length) data = ok || answer.headers['content-type']?.includes('json') ? parse(answer.body) : null;
    if (ok) return data as T;
  } catch (error) {
    throw failure(hub, 'github_unavailable', (error as Error).message);
  }
  const { status, headers } = answer;
  const message = String((data as { message?: unknown } | null | undefined)?.message ?? '');
  if (status === 401) throw hub.refused();
  const limited = status === 429 || (status === 403 && (headers['x-ratelimit-remaining'] === '0' || headers['retry-after'] !== undefined || RATE_LIMIT.test(message)));
  throw failure(hub, limited ? 'github_rate_limited' : status === 403 ? 'github_forbidden' : status === 404 || status === 410 ? 'not_found' : status === 422 ? 'github_rejected' : 'github_unavailable', message, status);
}

/** A value in a path. URL would resolve "." and "..": removing the label "." would remove all of them. */
export function segment(text: string): string {
  // An unpaired surrogate makes encodeURIComponent throw.
  if (/^\.{1,2}$|\p{Cs}/u.test(text)) throw invalid('GitHub cannot be asked about this name');
  return encodeURIComponent(text);
}

/** Up to `max` pages of a list. `path` already has a query string. */
export async function pages<T>(hub: Hub, path: string, size: number, max: number): Promise<{ rows: T[]; more: boolean }> {
  const rows: T[] = [];
  for (let page = 1; page <= max; page++) {
    const next = await rest<T[]>(hub, 'GET', `${path}&per_page=${size}&page=${page}`);
    if (!Array.isArray(next)) throw failure(hub, 'github_unavailable', 'Not a list');
    rows.push(...next);
    if (next.length < size) return { rows, more: false };
  }
  return { rows, more: true };
}

interface GraphqlError { type?: string; message?: string }
function codeOf({ type = '', message = '' }: GraphqlError): Code {
  if (type.startsWith('RATE_LIMIT') || RATE_LIMIT.test(message)) return 'github_rate_limited';
  if (type === 'NOT_FOUND') return 'not_found';
  if (type === 'FORBIDDEN' || type === 'INSUFFICIENT_SCOPES') return 'github_forbidden';
  return type === 'UNPROCESSABLE' || type === 'INVALID_CURSOR_ARGUMENTS' ? 'github_rejected' : 'github_unavailable';
}

/** GraphQL answers 200 even for errors. A half answer counts as an error, except with `gaps`: then what does not exist or is not visible is null. */
export async function graphql<T>(hub: Hub, query: string, variables: object, gaps = false): Promise<T> {
  const answer = await rest<{ data?: T | null; errors?: GraphqlError[] } | null>(hub, 'POST', 'graphql', { query, variables });
  const errors = (answer?.errors ?? []).map((error) => ({ code: codeOf(error), message: String(error.message) }));
  const fatal = errors.find(({ code }) => !gaps || (code !== 'not_found' && code !== 'github_forbidden'));
  if (fatal) throw failure(hub, fatal.code, fatal.message);
  if (!answer?.data) throw failure(hub, 'github_unavailable', 'No data');
  return answer.data;
}

/** The endpoints for connecting. The field `error` counts there, the status varies. */
export async function login(app: AppContext, path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  try {
    const { status, body } = await request(app, `${app.config.githubUrl}/login/${path}`, {
      method: 'POST', maxBytes: 64 * 1024, headers: { accept: 'application/json', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString(),
    });
    if (status >= 500 || status === 429) throw new Error(`Status ${status}`);
    const answer = parse(body);
    if (typeof answer !== 'object' || answer === null) throw new Error('No valid JSON');
    return answer as Record<string, unknown>;
  } catch (error) {
    app.log.warn({ reason: (error as Error).message }, 'GitHub login failed');
    throw githubError('github_unavailable');
  }
}
