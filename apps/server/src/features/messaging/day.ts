import { addDays, compareLocal, dueLocal, formatDue, MemoryStore, nowContext, todayTasks, toInstant, type ID, type Task, type UserSettings } from '@dumpit/shared';
import { mailEnabled } from '../../mail.ts';
import { VISIBLE_SQL, visibleParams, visibleScopes } from '../../access.ts';
import type { AppContext } from '../../context.ts';
import { type EntityRow, now, parseRow } from '../../db.ts';
import { queueMail, recipient } from './deliver.ts';
import { queuePush } from './push.ts';
import { dayPush, digestMail, mailFooter, plainText } from './texts.ts';

export type DayKind = 'morning' | 'evening' | 'digest';
export const DAY_KINDS: DayKind[] = ['morning', 'evening', 'digest'];
const DIGEST_TIME = '07:00';

export const dayTime = (kind: DayKind, s: UserSettings) =>
  kind === 'morning' ? s.morning_overview : kind === 'evening' ? s.evening_review : s.daily_digest ? DIGEST_TIME : null;

/** Open tasks with a date up to today, as in the Today view, sorted by date. */
function openToday(app: AppContext, user_id: ID, settings: UserSettings): Task[] {
  const memory = new MemoryStore();
  const rows = app.db.all<EntityRow>(
    `SELECT * FROM entity WHERE deleted = 0 AND ${VISIBLE_SQL} AND (type IN ('project', 'project_pref', 'project_member', 'section') OR
       (type = 'task' AND checked = 0 AND (json_extract(data, '$.due') IS NOT NULL OR json_extract(data, '$.deadline') IS NOT NULL)))`,
    ...visibleParams(visibleScopes(app.db, user_id)));
  for (const row of rows) memory.put(row.type, parseRow(row));
  const ctx = nowContext(now(), settings);
  const when = (t: Task) => { const d = t.due && dueLocal(t.due, ctx.tz); return d ? `${d.date} ${d.time ?? '99'}` : `${t.deadline!.date} 99`; };
  return todayTasks(memory.list('task', {}), { store: memory, user_id, users: [], ctx }).sort((a, b) => compareLocal(when(a), when(b)));
}

function completedOn(app: AppContext, user_id: ID, day: string, tz: string): number {
  const at = (d: string) => new Date(toInstant(d, tz)).toISOString();
  return app.db.get<{ n: number }>(
    `SELECT count(*) AS n FROM entity WHERE type = 'completion' AND deleted = 0 AND user_id = ? AND json_extract(data, '$.completed_at') >= ? AND json_extract(data, '$.completed_at') < ?`,
    user_id, at(day), at(addDays(day, 1)))!.n;
}

export function sendDay(app: AppContext, user_id: ID, kind: DayKind): void {
  const user = recipient(app, user_id);
  const settings = app.store.get('user_settings', user_id);
  if (!user || !settings) return;
  if (kind === 'digest' ? !mailEnabled(app) : !app.db.get('SELECT 1 FROM push_device WHERE user_id = ?', user_id)) return;
  const { lang, timezone } = settings;
  const ctx = nowContext(now(), settings);
  const today = ctx.now.slice(0, 10);
  const open = openToday(app, user_id, settings);
  if (kind !== 'digest') {
    const message = dayPush(lang, kind, open.map((t) => plainText(t.content)), completedOn(app, user_id, today, timezone));
    return queuePush(app, user_id, { web: true, phone: true }, { ...message, tag: `${kind}:${today}`, route: '/today' });
  }
  const dateOf = (t: Task) => (t.due ? dueLocal(t.due, timezone).date : t.deadline!.date);
  const line = (t: Task) => `${plainText(t.content).replace(/\s+/g, ' ')}${t.due ? ` (${formatDue(t.due, lang, ctx, settings.time_format)})` : ''}`;
  const publicUrl = app.config.publicUrl!;
  const mail = digestMail(lang, {
    overdue: open.filter((t) => dateOf(t) < today).map(line), today: open.filter((t) => dateOf(t) >= today).map(line),
    yesterday: completedOn(app, user_id, addDays(today, -1), timezone), goal: settings.daily_goal, publicUrl,
  });
  queueMail(app, user, 'daily_digest', { subject: mail.subject, text: `${mail.text}\n\n${mailFooter(lang, publicUrl)}` });
}
