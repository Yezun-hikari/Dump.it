import { existsSync } from 'node:fs';
import { sep } from 'node:path';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.ts';
import { AppContext } from './context.ts';
import { Db } from './db.ts';
import { ApiError, statusOf } from './errors.ts';
import { registerAuthentication } from './http.ts';
import { accountRoutes } from './routes/account.ts';
import { authRoutes } from './routes/auth.ts';
import { restRoutes } from './routes/rest.ts';
import { sharingRoutes } from './routes/sharing.ts';
import { registerWebSocket } from './ws.ts';
import { FEATURES } from './features.ts';

/** One file per area. All paths are relative to /api/v1 and need a login unless their config says otherwise. */
export const ROUTES = [accountRoutes, authRoutes, restRoutes, sharingRoutes];

/** Pictures in texts of GitHub, the same hosts as in views/github/Html.tsx of the client. */
const GITHUB_PICTURES = 'https://github.com https://*.githubusercontent.com https://github.githubassets.com';
const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", `img-src 'self' data: blob: ${GITHUB_PICTURES}`, "media-src 'self' blob:", "connect-src 'self'",
  "worker-src 'self'", "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ');

function housekeeping({ db }: AppContext): void {
  const before = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  db.run('DELETE FROM command_log WHERE created_at < ?', before(30));
  db.run('DELETE FROM token WHERE expires_at < ?', before(0));
}

export function buildApp(config: Config): FastifyInstance {
  // One hop only: with "true" anybody could fake X-Forwarded-For and escape the rate limit.
  const app = Fastify({
    logger: { level: config.logLevel }, trustProxy: config.trustProxy && ((_address, hop) => hop === 0), forceCloseConnections: true,
    // No silent conversions: a wrong type is an error.
    ajv: { customOptions: { coerceTypes: false, allowUnionTypes: true } },
  });
  const ctx = new AppContext(config, new Db(config.dataDir), app.log);
  app.decorate('ctx', ctx);
  app.addHook('onClose', async () => ctx.db.raw.close());

  housekeeping(ctx);
  const timer = setInterval(() => housekeeping(ctx), 86_400_000).unref();
  app.addHook('onClose', async () => clearInterval(timer));

  app.setErrorHandler((error, req, reply) => {
    const { code, statusCode, message } = error as { code?: string; statusCode?: number; message: string };
    const known = statusOf(code);
    if (known !== undefined) return reply.code(known).send({ error: { code, message } });
    if (statusCode === 429) return reply.code(429).send({ error: { code: 'rate_limited', message: 'Too many attempts. Please wait a moment' } });
    // Errors of Fastify itself: malformed JSON, failed schema, body too large.
    if (statusCode && statusCode >= 400 && statusCode < 500) return reply.code(statusCode).send({ error: { code: 'invalid', message } });
    req.log.error(error);
    return reply.code(500).send({ error: { code: 'internal', message: 'Internal error' } });
  });

  app.addHook('onSend', async (req, reply) => {
    reply.headers({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-frame-options': 'DENY', 'permissions-policy': 'camera=(), microphone=(self), geolocation=(self)' });
    // A route that serves files may have set a stricter one.
    if (!reply.hasHeader('content-security-policy')) reply.header('content-security-policy', CSP);
    if (config.publicUrl?.startsWith('https:')) reply.header('strict-transport-security', 'max-age=31536000');
    if (req.url.startsWith('/api/') && !reply.hasHeader('cache-control')) reply.header('cache-control', 'no-store');
  });

  // Desktop and Android have other origins. Without cookies "*" gives a foreign site nothing it could not fetch itself.
  app.register(cors, { origin: '*', methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], maxAge: 86_400 });
  app.register(rateLimit, { global: false });
  app.register(websocket, { options: { maxPayload: 4096 } });

  app.register(async (api) => {
    registerAuthentication(api);
    // An empty body with a JSON content type is normal for POST without arguments.
    const parse = api.getDefaultJsonParser('error', 'error');
    api.removeContentTypeParser('application/json');
    api.addContentTypeParser('application/json', { parseAs: 'string' }, (req, text, done) => (text === '' ? done(null, null) : parse(req, text as string, done)));
    registerWebSocket(api);
    for (const routes of ROUTES) routes(api);
    for (const feature of FEATURES) feature.routes?.(api);
  }, { prefix: '/api/v1' });

  for (const { start } of FEATURES) {
    if (!start) continue;
    let stop: (() => void | Promise<void>) | undefined;
    app.addHook('onReady', async () => void (stop = start(ctx)));
    app.addHook('onClose', async () => { await stop?.(); });
  }

  const hasWeb = existsSync(config.webDist);
  if (hasWeb) {
    app.register(fastifyStatic, {
      root: config.webDist,
      // Vite puts a hash into the names below /assets.
      setHeaders: (res, path) => res.header('cache-control', path.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'),
      cacheControl: false,
    });
  }
  app.setNotFoundHandler((req, reply) => {
    const page = (req.method === 'GET' || req.method === 'HEAD') && !req.url.startsWith('/api/') && !req.url.startsWith('/assets/');
    if (hasWeb && page) return reply.header('cache-control', 'no-cache').sendFile('index.html');
    throw new ApiError('not_found', 'Not found');
  });
  return app;
}
