import { createHash, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { addDays, dueInstant, dueLocal, nowContext, occurrences, projectRole, type Due, type ID, type Task } from '@dumpit/shared';
import type { AppContext } from '../../context.ts';
import { newSecret, sha256 } from '../../crypto.ts';
import { now, parseRow } from '../../db.ts';
import { invalid, notFound } from '../../errors.ts';
import { baseUrl, body, type IdParams, str } from '../../http.ts';
import { recipient, taskRoute } from './deliver.ts';
import { plainText } from './texts.ts';

export const FEED_SQL = `
  CREATE TABLE feed (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, project_id TEXT, token_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, last_used_at TEXT) STRICT;
  CREATE INDEX feed_user ON feed (user_id);
`;
interface Feed { id: ID; user_id: ID; project_id: ID | null; created_at: string; last_used_at: string | null }

const MAX_FEEDS = 50;
/** Repetitions are listed one by one, because rules such as "every!" have no counterpart in RFC 5545. */
const WINDOW_DAYS = 180;
const MAX_REPEATS = 60;

export const escapeText = (text: string) => text.replace(/\r\n?/g, '\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ').replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n');

/** At most 75 bytes per line, never inside a character. */
export function foldLine(line: string): string {
  const out: string[] = [];
  let current = '', size = 0;
  for (const char of line) {
    const bytes = Buffer.byteLength(char);
    if (size + bytes > 75) {
      out.push(current);
      current = ' ';
      size = 1;
    }
    current += char;
    size += bytes;
  }
  return [...out, current].join('\r\n');
}

const day = (date: string) => date.slice(0, 10).replaceAll('-', '');
const utc = (at: number | string) => new Date(at).toISOString().replace(/[-:]|\.\d+/g, '');

function* dates(due: Due, tz: string, at: string, settings: Parameters<typeof nowContext>[1]): Generator<Due> {
  yield due;
  if (!due.is_recurring) return;
  const ctx = nowContext(at, settings);
  const today = ctx.now.slice(0, 10);
  // Every few minutes: one day is more than enough and saves the expansion of the rest.
  const first = occurrences(due, today, addDays(today, 1), ctx);
  yield* (first.length >= MAX_REPEATS ? first : occurrences(due, today, addDays(today, WINDOW_DAYS), ctx)).slice(0, MAX_REPEATS);
}

export function calendarOf(app: AppContext, feed: Feed): string {
  const { store, db } = app;
  const settings = store.get('user_settings', feed.user_id)!;
  const tz = settings.timezone;
  const projects = feed.project_id ? [feed.project_id] : store.list('project_member', { user_id: feed.user_id }).map((m) => m.project_id)
    .filter((id) => !store.get('project', id)?.is_archived && !store.get('project_pref', `${id}:${feed.user_id}`)?.is_archived);
  const tasks: Task[] = db.all<{ data: string; rev: number }>(
    `SELECT data, rev FROM entity WHERE type = 'task' AND deleted = 0 AND checked = 0 AND project_id IN (SELECT value FROM json_each(?)) AND json_extract(data, '$.due') IS NOT NULL ORDER BY id`,
    JSON.stringify(projects)).map(parseRow<'task'>);
  const name = feed.project_id ? store.get('project', feed.project_id)!.name : 'Dump.it';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dump.it//Dump.it//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${escapeText(name)}`, `X-WR-TIMEZONE:${tz}`,
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H'];
  for (const task of tasks) {
    // As in the Today view: what somebody else has to do is not in my calendar, but it is in that of the project.
    if (!feed.project_id && task.assignee_id !== null && task.assignee_id !== feed.user_id) continue;
    const { duration } = task;
    for (const due of dates(task.due!, tz, now(), settings)) {
      const { date, time } = dueLocal(due, tz);
      // Times are written in UTC, which needs no VTIMEZONE; each repetition has its own offset.
      const start = dueInstant(due, tz);
      const minutes = duration ? duration.amount * (duration.unit === 'day' ? 1440 : 1) : 60;
      lines.push('BEGIN:VEVENT', `UID:${task.id.replace(/[^\w-]/g, '_')}${task.due!.is_recurring ? `-${time ? utc(start) : day(date)}` : ''}@dumpit`, `DTSTAMP:${utc(task.updated_at)}`,
        ...(time ? [`DTSTART:${utc(start)}`, `DTEND:${utc(start + minutes * 60_000)}`]
          : [`DTSTART;VALUE=DATE:${day(date)}`, `DTEND;VALUE=DATE:${day(addDays(date, duration?.unit === 'day' ? duration.amount : 1))}`, 'TRANSP:TRANSPARENT']),
        `SUMMARY:${escapeText(plainText(task.content))}`, ...(task.description ? [`DESCRIPTION:${escapeText(task.description)}`] : []),
        ...(app.config.publicUrl ? [`URL:${app.config.publicUrl}/#${taskRoute(task.id)}`] : []), 'END:VEVENT');
    }
  }
  return [...lines, 'END:VCALENDAR'].map((line) => `${foldLine(line)}\r\n`).join('');
}

export function feedRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const { db, store } = app;

  api.get('/feeds', async (req) => ({ results: db.all('SELECT id, project_id, created_at, last_used_at FROM feed WHERE user_id = ? ORDER BY created_at', req.user.id) }));

  api.post('/feeds', { schema: { body: { type: ['object', 'null'], properties: { project_id: { type: ['string', 'null'], maxLength: 200 } }, additionalProperties: false } } }, async (req, reply) => {
    const project_id = (req.body as { project_id?: ID | null } | null)?.project_id ?? null;
    if (project_id !== null && !projectRole(store, project_id, req.user.id)) throw notFound('Project');
    if (db.get<{ n: number }>('SELECT count(*) AS n FROM feed WHERE user_id = ?', req.user.id)!.n >= MAX_FEEDS) throw invalid(`At most ${MAX_FEEDS} feeds`);
    const [id, token] = [randomUUID(), newSecret()];
    db.run('INSERT INTO feed (id, user_id, project_id, token_hash, created_at) VALUES (?, ?, ?, ?, ?)', id, req.user.id, project_id, sha256(token), now());
    return reply.code(201).send({ id, project_id, url: `${baseUrl(req)}/api/v1/ical/${token}.ics` });
  });

  api.delete<IdParams>('/feeds/:id', async (req, reply) => {
    if (!db.run('DELETE FROM feed WHERE id = ? AND user_id = ?', req.params.id, req.user.id)) throw notFound('Feed');
    return reply.code(204).send();
  });

  // The address is the secret, so it must not appear in the request log.
  api.get<{ Params: { file: string } }>('/ical/:file', { config: { public: true }, logLevel: 'warn', schema: { params: { type: 'object', properties: { file: str(200) } } } }, async (req, reply) => {
    const token = /^([\w-]+)\.ics$/.exec(req.params.file)?.[1];
    const feed = token && db.get<Feed>('SELECT id, user_id, project_id, created_at, last_used_at FROM feed WHERE token_hash = ?', sha256(token));
    if (!feed || !recipient(app, feed.user_id) || (feed.project_id !== null && !projectRole(store, feed.project_id, feed.user_id))) throw notFound('Feed');
    if (!feed.last_used_at || Date.parse(feed.last_used_at) < Date.now() - 3_600_000) db.run('UPDATE feed SET last_used_at = ? WHERE id = ?', now(), feed.id);
    const calendar = calendarOf(app, feed);
    const etag = `"${createHash('sha256').update(calendar).digest('base64url')}"`;
    reply.headers({ etag, 'cache-control': 'private, no-cache' });
    if (req.headers['if-none-match']?.split(/\s*,\s*/).some((tag) => tag.replace(/^W\//, '') === etag)) return reply.code(304).send();
    return reply.type('text/calendar; charset=utf-8').header('content-disposition', 'inline; filename="dumpit.ics"').send(calendar);
  });
}
