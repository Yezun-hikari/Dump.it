import type { LocalDate, LocalDateTime } from '../types.ts';
import { dayNumber, fromDayNumber, toInstant, toLocal, weekdayOf, ymd, type NowContext } from './core.ts';

export type Unit = 'minute' | 'hour' | 'day' | 'workday' | 'week' | 'month' | 'quarter' | 'year';
/** One selector of a fixed-day rule. n / d = -1 means the last one; m = only in that month. */
export type Day =
  | { k: 'date'; d: number; m?: number }
  | { k: 'weekday'; wd: number; n?: number; m?: number }
  | { k: 'workday'; n: number; m?: number };
export interface Rule {
  days?: Day[]; // fixed days ...
  every?: { n: number; unit: Unit; wd?: number }; // ... or an interval; wd: weeks bound to a weekday
  from_completion: boolean;
  time: string | null; // HH:MM
  end: number | null; // last possible day, as day number
}

const MAX_DAY = dayNumber('9999-12-31');
const SEARCH_DAYS = 41 * 366; // "5th Friday of February" can take 40 years
export const isClock = (u: Unit): u is 'hour' | 'minute' => u === 'hour' || u === 'minute';
export const unitMs = (u: 'hour' | 'minute'): number => (u === 'hour' ? 36e5 : 6e4);

/** Adds whole days, workdays (Mon to Fri), weeks, months or years to a day number. */
export function addUnit(day: number, n: number, unit: Unit): number {
  if (unit === 'day') return day + n;
  if (unit === 'week') return day + 7 * n;
  if (unit === 'workday') {
    const step = Math.sign(n);
    for (let left = Math.abs(n); left > 0; ) if (weekdayOf((day += step)) < 6) left--;
    return day;
  }
  const d = fromDayNumber(day);
  return ymd(+d.slice(0, 4), +d.slice(5, 7) + n * (unit === 'year' ? 12 : unit === 'quarter' ? 3 : 1), +d.slice(8));
}

function matches(rule: Day, day: number): boolean {
  const date = new Date(day * 864e5);
  const d = date.getUTCDate(), m = date.getUTCMonth() + 1, wd = weekdayOf(day);
  const last = new Date(Date.UTC(date.getUTCFullYear(), m, 0)).getUTCDate();
  if (rule.m && rule.m !== m) return false;
  if (rule.k === 'date') return d === (rule.d < 0 ? last : Math.min(rule.d, last));
  if (rule.k === 'weekday') return wd === rule.wd && (!rule.n || (rule.n < 0 ? d + 7 > last : Math.ceil(d / 7) === rule.n));
  if (wd > 5) return false;
  if (rule.n < 0) return d + (wd === 5 ? 3 : 1) > last;
  let count = 0;
  for (let i = 0; i < d; i++) if (weekdayOf(day - i) < 6) count++;
  return count === rule.n;
}

const at = (day: number, time: string | null): string => fromDayNumber(day) + (time ? `T${time}:00` : '');
/** Is `value` in the future of `after`? All-day values compare by day. */
const isAfter = (value: string, after: string) => value > after.slice(0, value.length);

function search(rule: Rule, from: number, after: string): string | null {
  for (let day = from; day < from + SEARCH_DAYS && day <= MAX_DAY; day++)
    if (rule.days!.some((r) => matches(r, day)) && isAfter(at(day, rule.time), after)) return at(day, rule.time);
  return null;
}
const bounded = (rule: Rule, value: string | null) =>
  value && value.length < 20 && (rule.end === null || dayNumber(value) <= rule.end) ? value : null;

/** The first occurrence later than `current` and later than `after`; null when the series is over. */
export function advance(rule: Rule, current: LocalDate | LocalDateTime, after: LocalDateTime): string | null {
  let day = dayNumber(current);
  if (rule.days) {
    const only = rule.days.length === 1 ? rule.days[0]! : null;
    // "every 4th Saturday": always in a later month than the current date, even if it was moved
    const from = only?.k === 'weekday' && only.n && !only.m ? ymd(+current.slice(0, 4), +current.slice(5, 7) + 1, 1) : day + 1;
    return bounded(rule, search(rule, Math.max(from, dayNumber(after)), after));
  }
  const { n, unit, wd } = rule.every!;
  if (isClock(unit)) {
    const start = Date.parse((current.length > 10 ? current : current + after.slice(10)) + 'Z');
    const step = n * unitMs(unit);
    const k = Math.max(1, Math.floor((Date.parse(after + 'Z') - start) / step) + 1);
    return bounded(rule, new Date(start + k * step).toISOString().slice(0, -5));
  }
  if (wd) day += ((wd - weekdayOf(day) + 10) % 7) - 3; // an occurrence moved by up to 3 days keeps the rhythm
  const days = unit === 'day' ? n : unit === 'week' ? 7 * n : 0;
  let k = days ? Math.max(1, Math.floor((dayNumber(after) - day) / days)) : 1;
  for (; ; k++) {
    if (unit === 'workday') day = addUnit(day, n, unit);
    const next = unit === 'workday' ? day : addUnit(day, k * n, unit); // always from `day`: the 31st must not drift within one step
    if (next > MAX_DAY) return null;
    if (isAfter(at(next, rule.time), after)) return bounded(rule, at(next, rule.time));
  }
}

/** First occurrence of a new rule. `start` = explicit start day; `skip`: "every other Fri" begins with the second Friday. */
export function first(rule: Rule, start: number | null, skip: boolean, ctx: NowContext): string | null {
  const today = dayNumber(ctx.now);
  const now = ctx.now.slice(0, 16) + ':00';
  let day = start ?? today;
  if (rule.every && isClock(rule.every.unit)) {
    if (start === null && !rule.time) return bounded(rule, toLocal(toInstant(now, ctx.tz) + rule.every.n * unitMs(rule.every.unit), ctx.tz));
    const anchor = at(day, rule.time ?? now.slice(11, 16));
    return anchor >= now ? bounded(rule, anchor) : advance(rule, anchor, now);
  }
  if (day === today && rule.time && at(day, rule.time) <= ctx.now) day++;
  if (rule.days) return bounded(rule, search(rule, day, ''));
  const { n, unit, wd } = rule.every!;
  if (unit === 'workday' && weekdayOf(day) > 5) day = addUnit(day, 1, unit);
  if (wd) day += ((wd - weekdayOf(day) + 7) % 7) + (skip && start === null ? 7 * (n - 1) : 0);
  return bounded(rule, day > MAX_DAY ? null : at(day, rule.time));
}
