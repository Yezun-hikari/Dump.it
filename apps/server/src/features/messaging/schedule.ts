import {
  addDays, dueInstant, dueLocal, formatDue, nowContext, occurrences, toInstant, type ID, type Reminder, type Task, type UserSettings,
} from '@dumpit/shared';
import type { AppContext } from '../../context.ts';
import { now } from '../../db.ts';
import { mailEnabled } from '../../mail.ts';
import { DAY_KINDS, type DayKind, dayTime, sendDay } from './day.ts';
import { queueMail, recipient, taskRoute } from './deliver.ts';
import { queuePush } from './push.ts';
import { mailFooter, plainText, reminderSubject } from './texts.ts';
import { queueReminderWebhooks } from './webhooks.ts';

/** The next time of every reminder and daily message. `rev` of the entities tells what has to be calculated again. */
export const SCHEDULE_SQL = `
  CREATE TABLE schedule (key TEXT PRIMARY KEY, user_id TEXT NOT NULL, kind TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
  CREATE INDEX schedule_at ON schedule (at);
  CREATE INDEX schedule_user ON schedule (user_id);
  CREATE INDEX entity_rev ON entity (rev);
  INSERT INTO meta VALUES ('schedule_rev', 0);
`;

/** After a longer interruption a reminder is out of date. */
const GRACE = 50 * 60_000;
const BATCH = 2000;
/** "+type" keeps SQLite from reading all tasks through the index on type. */
export const CHANGED_SQL = `SELECT type, id, user_id, rev FROM entity WHERE rev > ? AND +type IN ('reminder', 'task', 'user_settings') ORDER BY rev LIMIT ${BATCH}`;

/** First time after `after`. The same times as in the clients (native-sync.ts), because they are part of the tag. */
export function reminderAt(r: Reminder, task: Task, settings: UserSettings, after: number): number | null {
  const tz = settings.timezone;
  if (r.type === 'relative') {
    // Only the current occurrence: the next one starts when this one is completed.
    if (!task.due || r.minute_offset === null || !dueLocal(task.due, tz).time) return null;
    const at = dueInstant(task.due, tz) - r.minute_offset * 60_000;
    return at > after ? at : null;
  }
  if (r.type !== 'absolute' || !r.due) return null;
  const first = dueInstant(r.due, tz);
  if (first > after) return first;
  if (!r.due.is_recurring) return null;
  const ctx = nowContext(new Date(after).toISOString(), settings);
  const today = ctx.now.slice(0, 10);
  // Short periods first: a rule can have an occurrence every minute or every ten years.
  for (const days of [1, 31, 400, 40_000]) {
    const next = occurrences(r.due, today, addDays(today, days), ctx).map((d) => dueInstant(d, tz)).find((at) => at > after);
    if (next !== undefined) return next;
  }
  return null;
}

function dayAt(kind: DayKind, settings: UserSettings, after: number): number | null {
  const time = dayTime(kind, settings);
  if (!time) return null;
  const today = nowContext(new Date(after).toISOString(), settings).now.slice(0, 10);
  const at = [today, addDays(today, 1)].map((day) => toInstant(`${day}T${time}:00`, settings.timezone));
  return at.find((t) => t > after)!;
}

function plan(app: AppContext, key: string, user_id: ID, kind: string, at: number | null): void {
  if (at === null) app.db.run('DELETE FROM schedule WHERE key = ?', key);
  else app.db.run('INSERT INTO schedule (key, user_id, kind, at) VALUES (?, ?, ?, ?) ON CONFLICT (key) DO UPDATE SET at = excluded.at', key, user_id, kind, at);
}

function load(app: AppContext, id: ID) {
  const reminder = app.store.get('reminder', id);
  const task = reminder && app.store.get('task', reminder.task_id);
  const settings = reminder && app.store.get('user_settings', reminder.user_id);
  return task && !task.checked && settings ? { reminder, task, settings } : null;
}

function planReminder(app: AppContext, id: ID): void {
  const found = load(app, id);
  if (!found) return void app.db.run('DELETE FROM schedule WHERE key = ?', id);
  const { reminder, task, settings } = found;
  // What was already over when somebody set it does not fire.
  const after = Math.max(Date.now() - GRACE, ...[reminder.fired_at, reminder.updated_at, task.updated_at].map((t) => (t ? Date.parse(t) : 0)));
  try {
    plan(app, id, reminder.user_id, 'reminder', reminderAt(reminder, task, settings, after));
  } catch (error) {
    app.log.error(error, `Reminder ${id} cannot be planned`);
  }
}

/** Follows all changes of reminders, tasks and settings, whatever way they came in. */
function followChanges(app: AppContext): void {
  const { db } = app;
  const read = (key: string) => db.get<{ value: number }>('SELECT value FROM meta WHERE key = ?', key)!.value;
  for (let since = read('schedule_rev'); since < read('rev');) {
    since = db.transaction(() => {
      const rows = db.all<{ type: string; id: ID; user_id: ID | null; rev: number }>(CHANGED_SQL, since);
      const reminders = new Set<ID>();
      const add = (column: 'task_id' | 'user_id', id: ID) => {
        for (const r of db.all<{ id: ID }>(`SELECT id FROM entity WHERE type = 'reminder' AND deleted = 0 AND ${column} = ?`, id)) reminders.add(r.id);
      };
      for (const row of rows) {
        if (row.type === 'reminder') reminders.add(row.id);
        else if (row.type === 'task') add('task_id', row.id);
        else {
          add('user_id', row.id);
          const settings = app.store.get('user_settings', row.id);
          for (const kind of DAY_KINDS) plan(app, `${kind}:${row.id}`, row.id, kind, settings ? dayAt(kind, settings, Date.now()) : null);
        }
      }
      for (const id of reminders) planReminder(app, id);
      const reached = rows.length < BATCH ? read('rev') : rows.at(-1)!.rev;
      db.run(`UPDATE meta SET value = ? WHERE key = 'schedule_rev'`, reached);
      return reached;
    });
  }
}

function fire(app: AppContext, id: ID, at: number): void {
  const { store } = app;
  const found = load(app, id);
  // The plan may be older than the last change.
  if (!found || reminderAt(found.reminder, found.task, found.settings, at - 1) !== at) return planReminder(app, id);
  const { task, settings } = found;
  const reminder: Reminder = { ...found.reminder, fired_at: now() };
  const user = recipient(app, reminder.user_id);
  const archived = store.get('project', task.project_id)?.is_archived || store.get('project_pref', `${task.project_id}:${reminder.user_id}`)?.is_archived;
  if (user && !archived && Date.now() - at <= GRACE) {
    const { lang } = settings;
    const { push, desktop, email } = settings.reminder_channels;
    const title = plainText(task.content);
    const body = task.due ? formatDue(task.due, lang, nowContext(now(), settings), settings.time_format) : plainText(task.description).slice(0, 200) || undefined;
    queuePush(app, user.id, { web: desktop, phone: push }, { title, ...(body && { body }), tag: `reminder:${id}:${at}`, route: taskRoute(task.id) }, true);
    if (email && mailEnabled(app)) {
      const { publicUrl } = app.config;
      queueMail(app, user, 'reminder', { subject: reminderSubject(lang, title), text: [title, body, `${publicUrl}/#${taskRoute(task.id)}`, mailFooter(lang, publicUrl!)].filter(Boolean).join('\n\n') });
    }
    store.put('reminder', reminder);
    queueReminderWebhooks(app, reminder, task);
  }
  plan(app, id, reminder.user_id, 'reminder', reminderAt(reminder, task, settings, Date.now()));
}

function sendDue(app: AppContext): void {
  for (const row of app.db.all<{ key: string; user_id: ID; kind: string; at: number }>('SELECT * FROM schedule WHERE at <= ? ORDER BY at', Date.now())) {
    try {
      app.transaction(() => {
        if (row.kind === 'reminder') return fire(app, row.key, row.at);
        const kind = row.kind as DayKind;
        const settings = app.store.get('user_settings', row.user_id);
        if (settings && Date.now() - row.at <= GRACE) sendDay(app, row.user_id, kind);
        plan(app, row.key, row.user_id, kind, settings ? dayAt(kind, settings, Date.now()) : null);
      });
    } catch (error) {
      app.log.error(error, `Reminder ${row.key} failed`);
      app.db.run('UPDATE schedule SET at = ? WHERE key = ?', Date.now() + GRACE, row.key);
    }
  }
}
/** Sends everything that is due. Due entries come first: a change made a moment after the time must not cancel them. */
export function runSchedule(app: AppContext): void {
  sendDue(app);
  followChanges(app);
  sendDue(app);
}
export const nextScheduled = (app: AppContext) => app.db.get<{ at: number | null }>('SELECT min(at) AS at FROM schedule')!.at ?? Infinity;
