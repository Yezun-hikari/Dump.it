import type { Due, ISODateTime, LocalDate, LocalDateTime, UserSettings } from '../types.ts';

export interface NowContext {
  now: LocalDateTime; // wall clock in `tz`
  tz: string;
  week_start: number; next_week: number; weekend: number; // ISO 1 = Monday ... 7 = Sunday
  date_format: 'DMY' | 'MDY';
}

const DAY = 864e5;
const pad = (n: number) => String(n).padStart(2, '0');

/** Days since 1970-01-01. Accepts a date with or without time. */
export const dayNumber = (d: string): number => Date.parse(d.slice(0, 10) + 'T00:00:00Z') / DAY;
export const fromDayNumber = (n: number): LocalDate => new Date(n * DAY).toISOString().slice(0, 10);
/** Day number of a calendar day; `d` is clamped to the end of the month, `m` (1-12) may overflow. */
export function ymd(y: number, m: number, d: number): number {
  const last = Date.UTC(y, m, 0) / DAY;
  return Math.min(Date.UTC(y, m - 1, 1) / DAY + d - 1, last);
}

/** Keeps the time part, if any. */
export const addDays = <T extends LocalDate | LocalDateTime>(d: T, n: number): T =>
  (fromDayNumber(dayNumber(d) + n) + d.slice(10)) as T;
/** Keeps the time part; the day is clamped to the length of the month (31 Jan + 1 = 28 Feb). */
export const addMonths = <T extends LocalDate | LocalDateTime>(d: T, n: number): T =>
  (fromDayNumber(ymd(+d.slice(0, 4), +d.slice(5, 7) + n, +d.slice(8, 10))) + d.slice(10)) as T;
/** Order of two local dates or date-times. A date without time sorts before every time of that day. */
export const compareLocal = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** 1 = Monday ... 7 = Sunday */
export const isoWeekday = (d: LocalDate | LocalDateTime): number => weekdayOf(dayNumber(d));
export const weekdayOf = (n: number): number => ((((n + 3) % 7) + 7) % 7) + 1;

const formats = new Map<string, Intl.DateTimeFormat>();
/** UTC instant (ISO string or epoch ms) as wall clock in `tz`, to the second. */
export function toLocal(instant: ISODateTime | number, tz: string): LocalDateTime {
  let f = formats.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    formats.set(tz, f);
  }
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(new Date(instant))) p[x.type] = +x.value;
  return `${String(p.year).padStart(4, '0')}-${pad(p.month!)}-${pad(p.day!)}T${pad(p.hour!)}:${pad(p.minute!)}:${pad(p.second!)}`;
}

/** Epoch ms of a wall clock (a bare date = midnight). DST: a skipped time moves forward, a repeated time is the first one. */
export function toInstant(local: LocalDate | LocalDateTime, tz: string): number {
  const utc = Date.parse((local.length === 10 ? local + 'T00:00:00' : local) + 'Z');
  const offset = (at: number) => Date.parse(toLocal(at, tz) + 'Z') - at;
  const first = utc - offset(utc - DAY);
  if (Date.parse(toLocal(first, tz) + 'Z') === utc) return first;
  const second = utc - offset(utc + DAY);
  return Date.parse(toLocal(second, tz) + 'Z') === utc ? second : first;
}

export const nowContext = (now: ISODateTime, s: UserSettings): NowContext => ({
  now: toLocal(now, s.timezone), tz: s.timezone,
  week_start: s.week_start, next_week: s.next_week, weekend: s.weekend, date_format: s.date_format,
});

/** `time` is "HH:MM", or null for all-day. */
export function dueLocal(due: Due, tz: string): { date: LocalDate; time: string | null } {
  const l = due.date.endsWith('Z') ? toLocal(due.date, tz) : due.date;
  return { date: l.slice(0, 10), time: l.length > 10 ? l.slice(11, 16) : null };
}
/** Epoch ms; all-day = start of that day in `tz`. */
export const dueInstant = (due: Due, tz: string): number =>
  due.date.endsWith('Z') ? Date.parse(due.date) : toInstant(due.date, tz);
