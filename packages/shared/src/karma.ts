import { addDays, isoWeekday } from './dates.ts';
import type { LocalDate, Task } from './types.ts';

/** `factor` scales gains: points become harder to earn at higher levels. */
export const LEVELS = [
  { key: 'beginner', min: 0, factor: 1 },
  { key: 'novice', min: 500, factor: 0.9 },
  { key: 'intermediate', min: 2500, factor: 0.85 },
  { key: 'professional', min: 5000, factor: 0.8 },
  { key: 'expert', min: 7500, factor: 0.7 },
  { key: 'master', min: 10000, factor: 0.6 },
  { key: 'grand_master', min: 20000, factor: 0.55 },
  { key: 'enlightened', min: 50000, factor: 0.5 },
] as const;
export type Level = (typeof LEVELS)[number];

export const START_POINTS = 50;
/** `per_day` = how many times a day the event counts. */
export const POINTS = {
  added: { points: 1, per_day: 10 },
  completed: { points: 3, per_day: Infinity },
  completed_late: { points: 1, per_day: Infinity },
  advanced: { points: 1, per_day: 5 },
  daily_goal: { points: 10, per_day: 1 },
  weekly_goal: { points: 25, per_day: 1 },
  overdue: { points: -1, per_day: 10 }, // once a day for each task at least OVERDUE_DAYS late
} as const;
export type KarmaReason = keyof typeof POINTS;
export const OVERDUE_DAYS = 5;

const round = (n: number) => Math.round(n * 100) / 100;

/** Current level and the points where the next one starts (null at the top). */
export function level(points: number): Level & { next: number | null } {
  const i = Math.max(0, LEVELS.findLastIndex((l) => points >= l.min));
  return { ...LEVELS[i]!, next: LEVELS[i + 1]?.min ?? null };
}

/**
 * Change of the score for `count` events when `done_today` of the same reason were already counted that day.
 * Store the result: to undo an event apply `revert(points, delta)`. The score never falls below 0.
 */
export function award(points: number, reason: KarmaReason, done_today = 0, count = 1): number {
  const rule = POINTS[reason];
  const raw = rule.points * Math.max(0, Math.min(count, rule.per_day - done_today));
  return raw > 0 ? round(raw * level(points).factor) : Math.max(raw, -points) + 0;
}
export function revert(points: number, delta: number): number {
  return Math.max(0, round(points - delta));
}

/** `due` is the due date in the user's zone; being late by hours only does not count. */
export function completionReason(due: LocalDate | null, completed_on: LocalDate): KarmaReason {
  return due !== null && due < completed_on ? 'completed_late' : 'completed';
}
export function usesAdvanced(task: Pick<Task, 'labels' | 'due'>, has_reminder: boolean): boolean {
  return has_reminder || task.labels.length > 0 || !!task.due?.is_recurring;
}
export function isLongOverdue(due: LocalDate | null, today: LocalDate): boolean {
  return due !== null && due <= addDays(today, -OVERDUE_DAYS);
}

/** True for the completion that reaches the goal. A goal of 0 is switched off and never reached. */
export function reachesGoal(completed_before: number, goal: number, added = 1): boolean {
  return goal > 0 && completed_before < goal && completed_before + added >= goal;
}

export function weekStart(date: LocalDate, week_start: number): LocalDate {
  return addDays(date, -((isoWeekday(date) - week_start + 7) % 7));
}

/** `count` = periods with the goal met; start and end are null when it is 0. */
export interface Streak { count: number; start: LocalDate | null; end: LocalDate | null }
export interface Streaks { current: Streak; last: Streak; longest: Streak }
/** Days on which karma was paused, both inclusive. */
export interface Pause { from: LocalDate; to: LocalDate }

const NONE: Streak = { count: 0, start: null, end: null };

function streaks(met: Set<LocalDate>, now: LocalDate, step: number, skip: (date: LocalDate) => boolean): Streaks {
  let current = NONE, last = NONE, longest = NONE;
  const first = [...met].sort()[0];
  for (let date = first; date !== undefined && date <= now; date = addDays(date, step)) {
    if (met.has(date)) {
      current = { count: current.count + 1, start: current.start ?? date, end: date };
      if (current.count > longest.count) longest = current;
    } else if (current.count && date !== now && !skip(date)) { // the running period can still be met
      last = current;
      current = NONE;
    }
  }
  return { current, last, longest };
}

/** `met` = days on which the goal was reached. Days off and paused days neither break nor extend, unless met. */
export function dailyStreaks(met: Iterable<LocalDate>, today: LocalDate, days_off: number[], pauses: Pause[] = []): Streaks {
  return streaks(new Set(met), today, 1, (d) => days_off.includes(isoWeekday(d)) || pauses.some((p) => p.from <= d && d <= p.to));
}

/** `met` = any day of each week in which the weekly goal was reached. A week touched by a pause does not break the streak. */
export function weeklyStreaks(met: Iterable<LocalDate>, today: LocalDate, week_start: number, pauses: Pause[] = []): Streaks {
  return streaks(new Set(Array.from(met, (d) => weekStart(d, week_start))), weekStart(today, week_start), 7,
    (d) => pauses.some((p) => p.from <= addDays(d, 6) && d <= p.to));
}
