import type { ErrorCode } from '@dumpit/shared';

const STATUS = {
  invalid: 400, limit: 400, unknown_command: 400, unauthorized: 401, two_factor_required: 401, two_factor_invalid: 401,
  forbidden: 403, not_found: 404, conflict: 409, rate_limited: 429, internal: 500,
  unsupported: 415, ai_failed: 502, ai_unavailable: 502, geocoder_unavailable: 502,
  github_not_connected: 409, github_reconnect: 409, github_token_invalid: 400, github_denied: 400, github_expired: 400,
  github_forbidden: 403, github_rejected: 422, github_rate_limited: 429, github_unavailable: 502,
} satisfies Record<ErrorCode | string, number>;
export type ApiErrorCode = keyof typeof STATUS;

/** Anything thrown with one of the known codes (also CommandError of the engine) becomes a JSON error response. */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  constructor(code: ApiErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}
export const statusOf = (code: unknown): number | undefined =>
  typeof code === 'string' && Object.hasOwn(STATUS, code) ? STATUS[code as ApiErrorCode] : undefined;

export const notFound = (what: string) => new ApiError('not_found', `${what} not found`);
export const invalid = (message: string) => new ApiError('invalid', message);
