import { randomUUID } from 'node:crypto';
import { setImmediate } from 'node:timers/promises';
import type { FastifyInstance } from 'fastify';
import { COLORS, type Color, type ID } from '@dumpit/shared';
import type { AppContext } from '../../context.ts';
import { now } from '../../db.ts';
import { invalid, notFound } from '../../errors.ts';
import { body, bool, type IdParams, query, str } from '../../http.ts';
import { isCalendar, readCalendar } from './ical-read.ts';
import { request } from './net.ts';

export const CALENDAR_SQL = `
  CREATE TABLE calendar (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, url TEXT NOT NULL, name TEXT NOT NULL, color TEXT NOT NULL, is_visible INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL, fetched_at TEXT NOT NULL, etag TEXT, error TEXT, ics TEXT NOT NULL
  ) STRICT;
  CREATE INDEX calendar_user ON calendar (user_id);
`;
interface Calendar { id: ID; user_id: ID; url: string; name: string; color: Color; is_visible: number; created_at: string; fetched_at: string; etag: string | null; error: string | null; ics: string }

const MAX_CALENDARS = 20;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_DAYS = 370;
const REFRESH_AFTER = 30 * 60_000;

const httpUrl = (url: string) => url.trim().replace(/^webcals?:\/\//i, 'https://');

/** null = not changed since `etag`. */
async function download(app: AppContext, url: string, etag: string | null): Promise<{ ics: string; etag: string | null } | null> {
  const { status, headers, body } = await request(app, url, { maxBytes: MAX_BYTES, redirects: 3, headers: { accept: 'text/calendar', ...(etag && { 'if-none-match': etag }) } });
  if (status === 304 && etag) return null;
  if (status !== 200) throw new Error(`The server answered ${status}`);
  const ics = body.toString('utf8');
  if (!isCalendar(ics)) throw new Error('This is not an iCalendar file');
  return { ics, etag: headers.etag?.slice(0, 500) ?? null };
}

/** Only when somebody looks, so that forgotten calendars cause no traffic. A failure keeps the last events. */
async function refresh(app: AppContext, c: Calendar): Promise<void> {
  // First the time: parallel requests then use the old state instead of asking as well.
  app.db.run('UPDATE calendar SET fetched_at = ? WHERE id = ?', now(), c.id);
  try {
    const fresh = await download(app, c.url, c.etag);
    if (fresh) app.db.run('UPDATE calendar SET ics = ?, etag = ?, error = NULL WHERE id = ?', fresh.ics, fresh.etag, c.id);
    else app.db.run('UPDATE calendar SET error = NULL WHERE id = ?', c.id);
  } catch (error) {
    app.db.run('UPDATE calendar SET error = ? WHERE id = ?', (error as Error).message.slice(0, 200), c.id);
  }
}

export function calendarRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const { db } = app;
  const show = ({ id, url, name, color, is_visible, created_at, fetched_at, error }: Calendar) => ({ id, url, name, color, is_visible: Boolean(is_visible), created_at, fetched_at, error });
  const find = (id: ID, user_id: ID) => {
    const calendar = db.get<Calendar>('SELECT * FROM calendar WHERE id = ? AND user_id = ?', id, user_id);
    if (!calendar) throw notFound('Calendar');
    return calendar;
  };
  const full = (user_id: ID) => db.get<{ n: number }>('SELECT count(*) AS n FROM calendar WHERE user_id = ?', user_id)!.n >= MAX_CALENDARS;
  const color = { enum: Object.keys(COLORS) };

  api.get('/calendars', async (req) => ({ results: db.all<Calendar>('SELECT * FROM calendar WHERE user_id = ? ORDER BY created_at', req.user.id).map(show) }));

  api.post('/calendars', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } }, schema: body({ url: str(2000, 1) }, { name: str(100), color }) }, async (req, reply) => {
    const b = req.body as { url: string; name?: string; color?: Color };
    const url = httpUrl(b.url);
    if (full(req.user.id)) throw invalid(`At most ${MAX_CALENDARS} calendars`);
    const fetched = await download(app, url, null).catch((error: Error) => { throw invalid(`The calendar cannot be read: ${error.message}`); });
    const title = /^X-WR-CALNAME[^:\r\n]*:(.*)$/im.exec(fetched!.ics)?.[1]?.replace(/\\(.)/g, '$1').trim().slice(0, 100);
    const id = randomUUID();
    db.transaction(() => {
      if (full(req.user.id)) throw invalid(`At most ${MAX_CALENDARS} calendars`);
      db.run('INSERT INTO calendar (id, user_id, url, name, color, created_at, fetched_at, etag, ics) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, req.user.id, url, b.name?.trim() || title || new URL(url).hostname, b.color ?? 'blue', now(), now(), fetched!.etag, fetched!.ics);
    });
    return reply.code(201).send(show(find(id, req.user.id)));
  });

  api.patch<IdParams>('/calendars/:id', { schema: body({}, { name: str(100, 1), color, is_visible: bool }) }, async (req) => {
    const b = req.body as { name?: string; color?: Color; is_visible?: boolean };
    const c = find(req.params.id, req.user.id);
    db.run('UPDATE calendar SET name = ?, color = ?, is_visible = ? WHERE id = ?', b.name?.trim() || c.name, b.color ?? c.color, Number(b.is_visible ?? c.is_visible), c.id);
    return show(find(c.id, req.user.id));
  });

  api.delete<IdParams>('/calendars/:id', async (req, reply) => {
    db.run('DELETE FROM calendar WHERE id = ?', find(req.params.id, req.user.id).id);
    return reply.code(204).send();
  });

  api.get('/calendar-events', async (req) => {
    const date = (name: string) => {
      const value = query(req, name);
      if (!value || !/^\d{4}-\d\d-\d\d$/.test(value) || new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) !== value) throw invalid(`${name} must be a date such as 2026-12-25`);
      return value;
    };
    const [from, to] = [date('from'), date('to')];
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (days < 0 || days > MAX_DAYS) throw invalid(`The period must have 1 to ${MAX_DAYS} days`);
    const read = () => db.all<Calendar>('SELECT * FROM calendar WHERE user_id = ? AND is_visible = 1 ORDER BY created_at', req.user.id);
    const old = read().filter((c) => Date.parse(c.fetched_at) < Date.now() - REFRESH_AFTER);
    await Promise.all(old.map((c) => refresh(app, c)));
    const tz = app.store.get('user_settings', req.user.id)!.timezone;
    const results = [];
    for (const c of read()) {
      for (const e of readCalendar(c.ics, from, to, tz)) results.push({ ...e, id: `${c.id}:${e.id}`, calendar_id: c.id });
      await setImmediate(); // a large file takes a moment, others may have their turn in between
    }
    return { results };
  });
}
