import type { FastifyInstance } from 'fastify';
import {
  addDays, award, completionReason, dailyStreaks, type DomainEvent, dueLocal, type EngineContext, type ID, isLongOverdue, type KarmaReason, level, LEVELS,
  type LocalDate, type Pause, revert, START_POINTS, type Task, toLocal, type UserSettings, type UserStatus, usesAdvanced, weekStart, weeklyStreaks,
} from '@dumpit/shared';
import { type UserRow, visibleScopes } from '../../access.ts';
import type { AppContext } from '../../context.ts';
import { type EntityRow, now, parseRow } from '../../db.ts';
import { ApiError } from '../../errors.ts';
import { body, oneOf } from '../../http.ts';
import { notify } from '../../notify.ts';
import { getUser } from '../../users.ts';

interface Karma { points: number; top_level: number; checked_day: LocalDate | null }
interface KarmaEvent { id: number; user_id: ID; day: LocalDate; reason: KarmaReason; delta: number }
type Period = 'day' | 'week';

/** `goal_met.goal` of a missed day or week that a repaired streak skips. Real goals are never 0. */
const REPAIRED = 0;
const COMPLETED = `reason IN ('completed', 'completed_late')`;
const localDay = (at: string, settings: UserSettings): LocalDate => toLocal(at, settings.timezone).slice(0, 10);
const karmaOf = (app: AppContext, user_id: ID): Karma =>
  app.db.get<Karma>('SELECT points, top_level, checked_day FROM karma WHERE user_id = ?', user_id) ?? { points: START_POINTS, top_level: 0, checked_day: null };

/**
 * The functions below run inside a transaction. `day` is the day the change of `delta` points belongs to. It is a past one
 * when a device was offline: the scores from that day on move too, so that they fit the reasons in the graph.
 */
function changePoints(app: AppContext, settings: UserSettings, day: LocalDate, delta: number): void {
  const { user_id } = settings;
  const points = revert(karmaOf(app, user_id).points, -delta);
  const today = localDay(now(), settings);
  if (day < today) {
    app.db.run(`INSERT OR IGNORE INTO karma_day VALUES (?1, ?2,
      coalesce((SELECT points FROM karma_day WHERE user_id = ?1 AND day < ?2 ORDER BY day DESC LIMIT 1), ${START_POINTS}))`, user_id, day);
    app.db.run('UPDATE karma_day SET points = max(0, round(points + ?, 2)) WHERE user_id = ? AND day >= ? AND day < ?', delta, user_id, day, today);
  }
  const index = LEVELS.findIndex((l) => l.key === level(points).key);
  // Only the first time, otherwise somebody at the border would hear about it all the time.
  if (index > karmaOf(app, user_id).top_level) notify(app, user_id, 'karma_level', { text: LEVELS[index]!.key });
  app.db.run(`INSERT INTO karma (user_id, points, top_level) VALUES (?1, ?2, ?3)
    ON CONFLICT (user_id) DO UPDATE SET points = ?2, top_level = max(top_level, ?3)`, user_id, points, index);
  app.db.run('INSERT INTO karma_day VALUES (?1, ?2, ?3) ON CONFLICT (user_id, day) DO UPDATE SET points = ?3', user_id, today, points);
}

/** `day` is the day the event belongs to; without points only completions are kept, for the statistics. */
function addEvent(app: AppContext, settings: UserSettings, active: boolean, day: LocalDate, reason: KarmaReason, task?: Task, count = 1): void {
  const { user_id } = settings;
  const { points } = karmaOf(app, user_id);
  const done = app.db.get<{ n: number }>('SELECT count(*) AS n FROM karma_event WHERE user_id = ? AND day = ? AND reason = ?', user_id, day, reason)!.n;
  const delta = active ? award(points, reason, done, count) : 0;
  if (delta === 0 && reason !== 'completed' && reason !== 'completed_late') return;
  app.db.run('INSERT INTO karma_event (user_id, day, reason, delta, task_id, project_id) VALUES (?, ?, ?, ?, ?, ?)',
    user_id, day, reason, delta, task?.id ?? null, task?.project_id ?? null);
  if (delta !== 0) changePoints(app, settings, day, delta);
}
function removeEvent(app: AppContext, settings: UserSettings, event: KarmaEvent): void {
  app.db.run('DELETE FROM karma_event WHERE id = ?', event.id);
  if (event.delta !== 0) changePoints(app, settings, event.day, -event.delta);
}

const periodOf = (kind: Period, day: LocalDate, settings: UserSettings) => {
  const from = kind === 'day' ? day : weekStart(day, settings.week_start);
  return { from, to: kind === 'day' ? day : addDays(from, 6), goal: kind === 'day' ? settings.daily_goal : settings.weekly_goal, reason: kind === 'day' ? 'daily_goal' : 'weekly_goal' } as const;
};
const completedBetween = (app: AppContext, user_id: ID, from: LocalDate, to: LocalDate) =>
  app.db.get<{ n: number }>(`SELECT count(*) AS n FROM karma_event WHERE user_id = ? AND day BETWEEN ? AND ? AND ${COMPLETED}`, user_id, from, to)!.n;

const MAX_GOAL_AGE = 3650;
/** Goals are only looked at when a task is completed, so lowering a goal alone changes nothing. */
function checkGoals(app: AppContext, settings: UserSettings, active: boolean, day: LocalDate): void {
  // The client sets the time of a completion. Streaks are counted day by day, which must not start in the year 1.
  if (day < addDays(localDay(now(), settings), -MAX_GOAL_AGE)) return;
  for (const kind of ['day', 'week'] as const) {
    const { from, to, goal, reason } = periodOf(kind, day, settings);
    if (goal === 0 || completedBetween(app, settings.user_id, from, to) < goal) continue;
    if (app.db.run(`INSERT INTO goal_met (user_id, kind, day, goal) VALUES (?, ?, ?, ?)
      ON CONFLICT (user_id, kind, day) DO UPDATE SET goal = excluded.goal WHERE goal_met.goal = ${REPAIRED}`, settings.user_id, kind, from, goal)) addEvent(app, settings, active, day, reason);
  }
}
function revokeGoals(app: AppContext, settings: UserSettings, day: LocalDate): void {
  for (const kind of ['day', 'week'] as const) {
    const { from, to, reason } = periodOf(kind, day, settings);
    if (!app.db.run('DELETE FROM goal_met WHERE user_id = ? AND kind = ? AND day = ? AND goal > ?', settings.user_id, kind, from, completedBetween(app, settings.user_id, from, to))) continue;
    const bonus = app.db.get<KarmaEvent>('SELECT * FROM karma_event WHERE user_id = ? AND reason = ? AND day BETWEEN ? AND ?', settings.user_id, reason, from, to);
    if (bonus) removeEvent(app, settings, bonus);
  }
}

/**
 * Notes the days on which karma is paused, because the status itself has no history. The server may have been off when the
 * pause ended, so an open pause is continued up to its planned end. Returns whether karma is paused right now.
 */
function trackPause(app: AppContext, user: UserRow, settings: UserSettings): boolean {
  const status = user.status ? (JSON.parse(user.status) as UserStatus) : null;
  const paused = Boolean(status?.pause_karma && (!status.ends_at || status.ends_at > now()));
  const open = app.db.get('SELECT 1 FROM karma_pause WHERE user_id = ? AND is_open = 1', user.id);
  const today = localDay(now(), settings);
  if (open && status?.pause_karma) {
    app.db.run('UPDATE karma_pause SET to_day = ?, is_open = ? WHERE user_id = ? AND is_open = 1', paused ? today : localDay(status.ends_at!, settings), Number(paused), user.id);
  } else if (open) app.db.run('UPDATE karma_pause SET is_open = 0 WHERE user_id = ? AND is_open = 1', user.id);
  else if (paused) app.db.run('INSERT INTO karma_pause (user_id, from_day, to_day, is_open) VALUES (?, ?, ?, 1)', user.id, today, today);
  return paused;
}

export function countKarma(events: DomainEvent[], { app, user_id, now: at }: EngineContext & { app: AppContext }): void {
  const { store, db } = app;
  if (!events.some((e) => e.type.startsWith('task.'))) return;
  const settings = store.get('user_settings', user_id);
  const user = getUser(app, user_id);
  if (!settings || !user) return;
  app.transaction(() => {
    const active = !trackPause(app, user, settings) && settings.karma_enabled;
    for (const { type, object_id, before, after, extra } of events) {
      if (type === 'task.uncompleted') {
        const event = db.get<KarmaEvent>(`SELECT * FROM karma_event WHERE task_id = ? AND ${COMPLETED} ORDER BY id DESC LIMIT 1`, object_id);
        const owner = event && store.get('user_settings', event.user_id); // not always the one who reopens it
        if (!owner) continue;
        removeEvent(app, owner, event);
        revokeGoals(app, owner, event.day);
        continue;
      }
      if (type !== 'task.added' && type !== 'task.updated' && type !== 'task.completed') continue;
      const task = after as Task;
      const today = localDay(at, settings);
      if (type === 'task.added') addEvent(app, settings, active, today, 'added', task);
      if (active && !db.get(`SELECT 1 FROM karma_event WHERE task_id = ? AND reason = 'advanced' AND user_id = ?`, task.id, user_id)
        && usesAdvanced(task, store.list('reminder', { task_id: task.id, user_id }).some((r) => !r.is_auto))) addEvent(app, settings, active, today, 'advanced', task);
      if (type !== 'task.completed') continue;
      const completed_at = extra?.is_occurrence ? store.get('completion', extra.completion_id as ID)?.completed_at : task.completed_at;
      const day = localDay(completed_at ?? at, settings);
      const due = (before as Task).due;
      addEvent(app, settings, active, day, completionReason(due && dueLocal(due, settings.timezone).date, day), task);
      if (settings.karma_enabled) checkGoals(app, settings, active, day);
    }
  });
}

/** Once per local day: pauses and the deduction for tasks that are overdue for long. */
export function karmaDaily(app: AppContext): void {
  const { db, store } = app;
  for (const user of db.all<UserRow>('SELECT * FROM user WHERE is_deleted = 0 AND is_disabled = 0')) {
    const settings = store.get('user_settings', user.id);
    if (!settings) continue;
    app.transaction(() => {
      const paused = trackPause(app, user, settings);
      const today = localDay(now(), settings);
      const { checked_day } = karmaOf(app, user.id);
      if (checked_day && checked_day >= today) return;
      db.run(`INSERT INTO karma (user_id, points, top_level, checked_day) VALUES (?1, ${START_POINTS}, 0, ?2) ON CONFLICT (user_id) DO UPDATE SET checked_day = ?2`, user.id, today);
      if (paused || !settings.karma_enabled) return;
      // My tasks: assigned to me, or added by me and assigned to nobody.
      const overdue = db.all<EntityRow>(
        `SELECT data, rev FROM entity WHERE type = 'task' AND checked = 0 AND deleted = 0 AND scope IN (SELECT value FROM json_each(?1)) AND json_extract(data, '$.due') IS NOT NULL
         AND coalesce(json_extract(data, '$.assignee_id'), json_extract(data, '$.created_by_id')) = ?2`, JSON.stringify(visibleScopes(db, user.id).full), user.id)
        .map(parseRow<'task'>).filter((t) => isLongOverdue(dueLocal(t.due!, settings.timezone).date, today)
          && !store.get('project', t.project_id)?.is_archived && !store.get('project_pref', `${t.project_id}:${user.id}`)?.is_archived);
      if (overdue.length) addEvent(app, settings, true, today, 'overdue', undefined, overdue.length);
    });
  }
}

function streaksOf(app: AppContext, settings: UserSettings, kind: Period) {
  const { user_id, week_start, days_off } = settings;
  const rows = app.db.all<{ day: LocalDate; goal: number }>('SELECT day, goal FROM goal_met WHERE user_id = ? AND kind = ?', user_id, kind);
  const met = rows.filter((r) => r.goal !== REPAIRED).map((r) => r.day);
  const repaired = rows.filter((r) => r.goal === REPAIRED).map((r) => r.day);
  const pauses = [
    ...app.db.all<Pause>('SELECT from_day AS "from", to_day AS "to" FROM karma_pause WHERE user_id = ?', user_id),
    ...repaired.map((day) => ({ from: day, to: day })),
  ];
  const today = localDay(now(), settings);
  const streaks = kind === 'day' ? dailyStreaks(met, today, days_off, pauses) : weeklyStreaks(met, today, week_start, pauses);
  const { current, last } = streaks;
  // Only the most recent break: a streak that already contains a repair cannot be joined with a still older one.
  const repairable = last.end !== null && !repaired.some((day) => day > (current.start ?? today));
  return { streaks, repairable };
}

export function productivityRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const { db, store } = app;

  api.get('/productivity', async (req) => {
    const user_id = req.user.id;
    const settings = store.get('user_settings', user_id)!;
    const paused = trackPause(app, req.user, settings);
    const today = localDay(now(), settings);
    const { points } = karmaOf(app, user_id);
    const { key, min, next } = level(points);
    const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
    const visible = new Set(visibleScopes(db, user_id).full);

    /** Completed tasks per project, for the bars. */
    const bar = (from: LocalDate, to: LocalDate) => {
      const rows = db.all<{ project_id: ID; count: number }>(
        `SELECT project_id, count(*) AS count FROM karma_event WHERE user_id = ? AND day BETWEEN ? AND ? AND ${COMPLETED} GROUP BY project_id ORDER BY count DESC, project_id`, user_id, from, to);
      return {
        from, to, total: rows.reduce((sum, r) => sum + r.count, 0),
        projects: rows.map((r) => {
          const project = visible.has(`p:${r.project_id}`) ? store.get('project', r.project_id) : undefined;
          return { ...r, name: project?.name ?? null, color: project?.color ?? 'charcoal' };
        }),
      };
    };
    const week = weekStart(today, settings.week_start);
    const graph = days.map((day) => ({
      day, points: db.get<{ points: number }>('SELECT points FROM karma_day WHERE user_id = ? AND day <= ? ORDER BY day DESC LIMIT 1', user_id, day)?.points ?? START_POINTS,
      reasons: db.all<{ reason: KarmaReason; points: number }>(
        'SELECT reason, round(sum(delta), 2) AS points FROM karma_event WHERE user_id = ? AND day = ? AND delta <> 0 GROUP BY reason ORDER BY reason', user_id, day),
    }));
    const change = graph[6]!.points - graph[0]!.points;
    const bars = days.map((day) => bar(day, day));
    const weeks = [-21, -14, -7, 0].map((n) => bar(addDays(week, n), addDays(week, n + 6)));
    return {
      enabled: settings.karma_enabled, paused, joined_at: req.user.created_at,
      completed_total: db.get<{ n: number }>(`SELECT count(*) AS n FROM karma_event WHERE user_id = ? AND ${COMPLETED}`, user_id)!.n,
      karma: { points, level: key, level_min: min, level_next: next, trend: change > 0 ? 'up' : change < 0 ? 'down' : 'steady', graph },
      daily: { goal: settings.daily_goal, done: bars[6]!.total, ...streaksOf(app, settings, 'day'), bars },
      weekly: { goal: settings.weekly_goal, done: weeks[3]!.total, ...streaksOf(app, settings, 'week'), bars: weeks },
    };
  });

  /** Joins the last broken streak with the current one. The missed days do not count and give no points. */
  api.post('/productivity/repair-streak', { config: { session: true }, schema: body({ kind: oneOf('day', 'week') }) }, async (req, reply) => {
    const { kind } = req.body as { kind: Period };
    db.transaction(() => {
      const settings = store.get('user_settings', req.user.id)!;
      const { streaks: { current, last }, repairable } = streaksOf(app, settings, kind);
      if (!repairable) throw new ApiError('conflict', 'There is no broken streak to restore');
      const step = kind === 'day' ? 1 : 7;
      const today = localDay(now(), settings);
      const end = current.start ?? (kind === 'day' ? today : weekStart(today, settings.week_start));
      for (let day = addDays(last.end!, step); day < end; day = addDays(day, step)) {
        db.run('INSERT OR IGNORE INTO goal_met (user_id, kind, day, goal) VALUES (?, ?, ?, ?)', settings.user_id, kind, day, REPAIRED);
      }
    });
    return reply.code(204).send();
  });

  /** Points, trend and streaks start again; what was completed stays in the statistics. */
  api.post('/productivity/reset', { config: { session: true } }, async (req, reply) => {
    const user_id = req.user.id;
    db.transaction(() => {
      db.run(`DELETE FROM karma_event WHERE user_id = ? AND NOT ${COMPLETED}`, user_id);
      db.run('UPDATE karma_event SET delta = 0 WHERE user_id = ?', user_id);
      for (const table of ['karma_day', 'goal_met', 'karma_pause']) db.run(`DELETE FROM ${table} WHERE user_id = ?`, user_id);
      db.run(`UPDATE karma SET points = ${START_POINTS}, top_level = 0 WHERE user_id = ?`, user_id);
    });
    return reply.code(204).send();
  });
}
