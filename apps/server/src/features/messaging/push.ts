import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { ID } from '@dumpit/shared';
import * as webpush from 'web-push';
import type { AppContext } from '../../context.ts';
import { now } from '../../db.ts';
import { invalid, notFound } from '../../errors.ts';
import { body, type IdParams, str } from '../../http.ts';
import { langOf } from '../../users.ts';
import { checkUrl, request } from './net.ts';
import { enqueue, type Outcome, type Sender } from './queue.ts';

/** A device belongs to the login that registered it, so logging out also ends its messages. */
export const PUSH_SQL = `
  CREATE TABLE push_device (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, token_id TEXT NOT NULL REFERENCES token(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('web', 'unifiedpush')), endpoint TEXT NOT NULL, p256dh TEXT, auth TEXT,
    name TEXT NOT NULL, created_at TEXT NOT NULL, last_used_at TEXT, UNIQUE (user_id, endpoint)
  ) STRICT;
  CREATE INDEX push_device_token ON push_device (token_id);
`;
interface Device { id: ID; user_id: ID; token_id: ID; kind: 'web' | 'unifiedpush'; endpoint: string; p256dh: string | null; auth: string | null; name: string; created_at: string; last_used_at: string | null }
/** Contract with sw.js and the Android app, see PLATFORM.md. */
export interface PushMessage { title: string; body?: string; tag: string; route: string }

const MAX_DEVICES = 50;

export function vapidKeys({ db }: AppContext): { publicKey: string; privateKey: string } {
  const row = db.get<{ value: string }>(`SELECT value FROM meta WHERE key = 'vapid'`);
  if (row) return JSON.parse(row.value);
  const keys = webpush.generateVAPIDKeys();
  db.run(`INSERT INTO meta VALUES ('vapid', ?)`, JSON.stringify(keys));
  return keys;
}

/** `web`: browsers and desktop, `phone`: the Android app. Each has its own switch in the settings. */
export function queuePush(app: AppContext, user_id: ID, to: { web: boolean; phone: boolean }, message: PushMessage, urgent = false): void {
  const payload = { ...message, title: message.title.slice(0, 200), ...(message.body !== undefined && { body: message.body.slice(0, 300) }) };
  for (const d of app.db.all<Device>('SELECT * FROM push_device WHERE user_id = ?', user_id)) {
    if (d.kind === 'web' ? to.web : to.phone) enqueue(app, user_id, 'push', d.id, urgent ? 'urgent' : 'normal', payload);
  }
}

async function send(app: AppContext, d: Device, payload: string, urgency: 'normal' | 'high', signal?: AbortSignal): Promise<Outcome> {
  const { tag } = JSON.parse(payload) as PushMessage;
  // The service replaces an undelivered message with the same topic.
  const topic = createHash('sha256').update(tag).digest('base64url').slice(0, 32);
  const { publicUrl } = app.config;
  const details = d.p256dh && d.auth
    ? webpush.generateRequestDetails({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, {
      vapidDetails: { subject: publicUrl?.startsWith('https:') ? publicUrl : 'mailto:noreply@example.org', ...vapidKeys(app) }, TTL: 86_400, urgency, topic,
    })
    : { headers: { 'content-type': 'application/json', TTL: 86_400, Urgency: urgency, Topic: topic }, body: payload };
  const { status } = await request(app, d.endpoint, { method: 'POST', headers: details.headers, body: details.body, ...(signal && { signal }) });
  if (status === 404 || status === 410) {
    app.db.run('DELETE FROM push_device WHERE id = ?', d.id);
    return { ok: false, gone: true, status, error: 'The device is no longer registered' };
  }
  if (status < 200 || status > 299) return { ok: false, status, error: `The push service answered ${status}` };
  app.db.run('UPDATE push_device SET last_used_at = ? WHERE id = ?', now(), d.id);
  return { ok: true, status };
}

export const sendPush: Sender = async (app, delivery, signal) => {
  const device = app.db.get<Device>('SELECT * FROM push_device WHERE id = ?', delivery.target);
  return device ? send(app, device, delivery.payload, delivery.event === 'urgent' ? 'high' : 'normal', signal) : { ok: false, gone: true };
};

const bytes = (text: string) => Buffer.from(text, 'base64url').length;

export function pushRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const { db } = app;

  api.post('/push/subscriptions', {
    schema: body({ endpoint: str(2000, 1) }, {
      keys: { type: 'object', required: ['p256dh', 'auth'], properties: { p256dh: str(200), auth: str(100) }, additionalProperties: false },
      kind: { enum: ['web', 'unifiedpush'] }, name: str(100),
    }),
  }, async (req, reply) => {
    const { endpoint, keys, kind = 'web', name } = req.body as { endpoint: string; keys?: { p256dh: string; auth: string }; kind?: Device['kind']; name?: string };
    checkUrl(app, endpoint);
    if (kind === 'web' && !keys) throw invalid('A Web Push subscription needs its keys');
    if (keys && (bytes(keys.p256dh) !== 65 || bytes(keys.auth) !== 16)) throw invalid('The keys are not valid');
    const id = db.transaction(() => {
      // Another person logged in on the same browser. Nobody can guess such an endpoint, unlike a ntfy topic.
      if (kind === 'web') db.run(`DELETE FROM push_device WHERE endpoint = ? AND kind = 'web' AND user_id <> ?`, endpoint, req.user.id);
      if (db.get<{ n: number }>('SELECT count(*) AS n FROM push_device WHERE user_id = ? AND endpoint <> ?', req.user.id, endpoint)!.n >= MAX_DEVICES) throw invalid(`At most ${MAX_DEVICES} devices`);
      return db.get<{ id: ID }>(
        `INSERT INTO push_device (id, user_id, token_id, kind, endpoint, p256dh, auth, name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, endpoint) DO UPDATE SET token_id = excluded.token_id, kind = excluded.kind, p256dh = excluded.p256dh, auth = excluded.auth, name = excluded.name RETURNING id`,
        randomUUID(), req.user.id, req.token.id, kind, endpoint, keys?.p256dh ?? null, keys?.auth ?? null, name?.trim() || req.token.name.slice(0, 100), now())!.id;
    });
    return reply.code(201).send({ id });
  });

  api.delete('/push/subscriptions', { schema: body({ endpoint: str(2000, 1) }) }, async (req, reply) => {
    db.run('DELETE FROM push_device WHERE user_id = ? AND endpoint = ?', req.user.id, (req.body as { endpoint: string }).endpoint);
    return reply.code(204).send();
  });

  api.post('/push/test', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, schema: { body: { type: ['object', 'null'], properties: { device_id: str(64) }, additionalProperties: false } } }, async (req) => {
    const { device_id } = (req.body ?? {}) as { device_id?: ID };
    const devices = db.all<Device>('SELECT * FROM push_device WHERE user_id = ? AND id = coalesce(?, id)', req.user.id, device_id ?? null);
    if (device_id && !devices.length) throw notFound('Device');
    const text = langOf(app, req.user.id) === 'de' ? 'Benachrichtigungen funktionieren.' : 'Notifications work.';
    const payload = JSON.stringify({ title: 'Dump.it', body: text, tag: 'test', route: '/' } satisfies PushMessage);
    return {
      results: await Promise.all(devices.map(async (d) => {
        const { ok, error } = await send(app, d, payload, 'high').catch((e: Error): Outcome => ({ ok: false, error: e.message }));
        return { id: d.id, name: d.name, ok, ...(error && { error }) };
      })),
    };
  });

  api.get('/devices', async (req) => ({
    results: db.all<Device>('SELECT * FROM push_device WHERE user_id = ? ORDER BY created_at', req.user.id)
      .map(({ id, name, kind, created_at, last_used_at, token_id }) => ({ id, name, kind, created_at, last_used_at, current: token_id === req.token.id })),
  }));
  api.delete<IdParams>('/devices/:id', async (req, reply) => {
    if (!db.run('DELETE FROM push_device WHERE id = ? AND user_id = ?', req.params.id, req.user.id)) throw notFound('Device');
    return reply.code(204).send();
  });
}
