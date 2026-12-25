import { createHmac, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import type { DomainEvent, EngineContext, Filter, ID, Reminder, Task } from '@dumpit/shared';
import type { AppContext } from '../../context.ts';
import { newSecret } from '../../crypto.ts';
import { now } from '../../db.ts';
import { invalid, notFound } from '../../errors.ts';
import { body, bool, type IdParams, str } from '../../http.ts';
import { recipient } from './deliver.ts';
import { checkUrl, request } from './net.ts';
import { type Delivery, enqueue, type Outcome, type Sender } from './queue.ts';

export const WEBHOOK_SQL = `
  CREATE TABLE webhook (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, url TEXT NOT NULL, events TEXT NOT NULL, secret TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1, failing_since TEXT, created_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX webhook_user ON webhook (user_id);
`;
interface Webhook { id: ID; user_id: ID; url: string; events: string; secret: string; is_active: number; failing_since: string | null; created_at: string }

const verbs = (object: string, ...names: string[]) => names.map((name) => `${object}.${name}`);
export const WEBHOOK_EVENTS = [
  ...verbs('task', 'added', 'updated', 'deleted', 'completed', 'uncompleted', 'moved', 'assigned'), ...verbs('comment', 'added', 'updated', 'deleted'),
  ...verbs('project', 'added', 'updated', 'deleted', 'archived', 'unarchived', 'left', 'member_removed', 'moved'),
  ...verbs('section', 'added', 'updated', 'deleted', 'archived', 'unarchived'), ...verbs('label', 'added', 'updated', 'deleted'),
  ...verbs('filter', 'added', 'updated', 'deleted'), ...verbs('workspace', 'deleted', 'member_removed'), 'reminder.fired',
];
const MAX_WEBHOOKS = 20;
const GIVE_UP_DAYS = 3;

/** Everybody who may see the object. */
function audience(app: AppContext, { type, object_id, project_id, before, after, extra }: DomainEvent, actor: ID): ID[] {
  const { store } = app;
  const team = (workspace_id: ID) => store.list('workspace_member', { workspace_id }).filter((m) => m.role !== 'guest').map((m) => m.user_id);
  if (extra?.for_user_id) return [extra.for_user_id as ID];
  const gone = [...((extra?.member_ids as ID[] | undefined) ?? []), ...(extra?.user_id ? [extra.user_id as ID] : [])];
  if (project_id) return [...store.list('project_member', { project_id }).map((m) => m.user_id), ...gone];
  if (type.startsWith('workspace.')) return [...team(object_id), ...gone];
  const workspace_id = ((after ?? before) as Filter | undefined)?.workspace_id;
  return workspace_id ? team(workspace_id) : [actor];
}

function queue(app: AppContext, users: ID[], event: string, content: object): void {
  const hooks = app.db.all<Webhook>(
    `SELECT * FROM webhook WHERE is_active = 1 AND user_id IN (SELECT value FROM json_each(?)) AND EXISTS (SELECT 1 FROM json_each(events) WHERE value = ?)`, JSON.stringify(users), event);
  for (const hook of hooks) {
    if (recipient(app, hook.user_id)) enqueue(app, hook.user_id, 'webhook', hook.id, event, { event_name: event, user_id: hook.user_id, ...content, triggered_at: now(), version: '1' });
  }
}

export function queueWebhooks(app: AppContext, events: DomainEvent[], ctx: EngineContext): void {
  if (!app.db.get('SELECT 1 FROM webhook WHERE is_active = 1')) return;
  const name = app.db.get<{ name: string }>('SELECT name FROM user WHERE id = ?', ctx.user_id)?.name ?? '';
  app.db.transaction(() => {
    for (const e of events) {
      queue(app, audience(app, e, ctx.user_id), e.type, {
        event_data: e.after ?? e.before ?? { id: e.object_id }, ...((e.extra || (e.before && e.after)) && { event_data_extra: { ...e.extra, ...(e.before && e.after && { old: e.before }) } }),
        initiator: { id: ctx.user_id, name },
      });
    }
  });
}
export const queueReminderWebhooks = (app: AppContext, reminder: Reminder, task: Task) =>
  queue(app, [reminder.user_id], 'reminder.fired', { event_data: reminder, event_data_extra: { task } });

export const signature = (secret: string, payload: string) => createHmac('sha256', secret).update(payload).digest('base64');

export const sendWebhook: Sender = async (app, d, signal) => {
  const { db } = app;
  const hook = db.get<Webhook>('SELECT * FROM webhook WHERE id = ? AND is_active = 1', d.target);
  if (!hook) return { ok: false, gone: true, error: 'The webhook is switched off' };
  let result: Outcome;
  try {
    const { status } = await request(app, hook.url, {
      method: 'POST', body: d.payload, signal,
      headers: { 'content-type': 'application/json', 'user-agent': 'Dumpit-Webhooks', 'x-dumpit-hmac-sha256': signature(hook.secret, d.payload), 'x-dumpit-delivery-id': d.id },
    });
    const ok = status >= 200 && status < 300;
    result = { ok, status, ...(!ok && { error: `Answered ${status}` }) };
  } catch (error) {
    result = { ok: false, error: (error as Error).message };
  }
  if (signal.aborted) return result;
  if (result.ok) db.run('UPDATE webhook SET failing_since = NULL WHERE id = ? AND failing_since IS NOT NULL', hook.id);
  else {
    db.run('UPDATE webhook SET failing_since = coalesce(failing_since, ?) WHERE id = ?', now(), hook.id);
    const limit = new Date(Date.now() - GIVE_UP_DAYS * 86_400_000).toISOString();
    if (db.run('UPDATE webhook SET is_active = 0 WHERE id = ? AND failing_since < ?', hook.id, limit)) return { ...result, gone: true };
  }
  return result;
};

export function webhookRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const { db } = app;
  const show = ({ id, url, events, is_active, failing_since, created_at }: Webhook) => ({ id, url, events: JSON.parse(events) as string[], is_active: Boolean(is_active), failing_since, created_at });
  const find = (id: ID, user_id: ID) => {
    const hook = db.get<Webhook>('SELECT * FROM webhook WHERE id = ? AND user_id = ?', id, user_id);
    if (!hook) throw notFound('Webhook');
    return hook;
  };
  const url = str(2000, 1);
  const events = { type: 'array', items: { enum: WEBHOOK_EVENTS }, minItems: 1, uniqueItems: true };

  api.get('/webhooks', async (req) => ({ results: db.all<Webhook>('SELECT * FROM webhook WHERE user_id = ? ORDER BY created_at', req.user.id).map(show) }));

  api.post('/webhooks', { schema: body({ url, events }) }, async (req, reply) => {
    const b = req.body as { url: string; events: string[] };
    checkUrl(app, b.url);
    if (db.get<{ n: number }>('SELECT count(*) AS n FROM webhook WHERE user_id = ?', req.user.id)!.n >= MAX_WEBHOOKS) throw invalid(`At most ${MAX_WEBHOOKS} webhooks`);
    const [id, secret] = [randomUUID(), newSecret('whsec_')];
    db.run('INSERT INTO webhook (id, user_id, url, events, secret, created_at) VALUES (?, ?, ?, ?, ?, ?)', id, req.user.id, b.url, JSON.stringify(b.events), secret, now());
    return reply.code(201).send({ ...show(find(id, req.user.id)), secret });
  });

  api.patch<IdParams>('/webhooks/:id', { schema: body({}, { url, events, is_active: bool }) }, async (req) => {
    const b = req.body as { url?: string; events?: string[]; is_active?: boolean };
    const hook = find(req.params.id, req.user.id);
    if (b.url !== undefined) checkUrl(app, b.url);
    db.run('UPDATE webhook SET url = ?, events = ?, is_active = ?, failing_since = CASE WHEN ? THEN NULL ELSE failing_since END WHERE id = ?',
      b.url ?? hook.url, b.events ? JSON.stringify(b.events) : hook.events, Number(b.is_active ?? hook.is_active), Number(b.is_active === true), hook.id);
    return show(find(hook.id, req.user.id));
  });

  api.delete<IdParams>('/webhooks/:id', async (req, reply) => {
    const { id } = find(req.params.id, req.user.id);
    db.transaction(() => {
      db.run('DELETE FROM webhook WHERE id = ?', id);
      db.run('DELETE FROM delivery WHERE target = ?', id);
    });
    return reply.code(204).send();
  });

  api.get<IdParams>('/webhooks/:id/deliveries', async (req) => ({
    results: db.all<Delivery>('SELECT * FROM delivery WHERE target = ? ORDER BY created_at DESC, rowid DESC LIMIT 100', find(req.params.id, req.user.id).id)
      .map((d) => {
        const { id, event, state, attempts, status, error, created_at, next_at } = d as Delivery & { state: string; status: number | null; error: string | null };
        return { id, event, state: state === 'sending' ? 'pending' : state, attempts, status, error, created_at, next_at: state === 'pending' ? new Date(next_at).toISOString() : null, payload: JSON.parse(d.payload) as unknown };
      }),
  }));
}
