import { addDays, addMonths, dueLocal, isoWeekday, toInstant, toLocal, type Due, type Duration, type Lang, type LocalDate, type LocalDateTime, type Task } from '@dumpit/shared';

export type Mode = 'agenda' | 'day' | 'three_days' | 'week' | 'month';
/** Grid of the drag and drop, and length of a task without duration, in minutes. */
export const STEP = 15;
export const DEFAULT_LENGTH = 30;
export const DAY = 1440;

const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (minute: number) => `${pad(Math.floor(minute / 60))}:${pad(minute % 60)}`;
export const minuteOf = (local: string) => +local.slice(11, 13) * 60 + +local.slice(14, 16);
export const snap = (minute: number) => Math.max(0, Math.min(DAY - STEP, Math.round(minute / STEP) * STEP));
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 864e5);

// ---------- days ----------
export const range = (from: LocalDate, n: number): LocalDate[] => Array.from({ length: n }, (_, i) => addDays(from, i));
export const weekStart = (d: LocalDate, week_start: number): LocalDate => addDays(d, -((isoWeekday(d) - week_start + 7) % 7));

/** Days on the screen. A month has whole weeks: four to six of them. */
export function visibleDays(mode: Mode, anchor: LocalDate, week_start: number): LocalDate[] {
  switch (mode) {
    case 'day': return [anchor];
    case 'three_days': return range(anchor, 3);
    case 'week': return range(weekStart(anchor, week_start), 7);
    case 'agenda': return range(anchor, 14);
    case 'month': {
      const first = `${anchor.slice(0, 7)}-01`;
      const from = weekStart(first, week_start);
      return range(from, Math.ceil(daysBetween(from, addMonths(first, 1)) / 7) * 7);
    }
  }
}
export function page(mode: Mode, anchor: LocalDate, n: number): LocalDate {
  if (mode === 'month') return addMonths(`${anchor.slice(0, 7)}-01`, n);
  return addDays(anchor, n * { day: 1, three_days: 3, week: 7, agenda: 14 }[mode]);
}

// ---------- places ----------
/** First free row for each bar; `from` and `to` are inclusive. The order of the bars is kept as far as possible. */
export function lanes(bars: { from: number; to: number }[]): number[] {
  const rows: { from: number; to: number }[][] = [];
  return bars.map((bar) => {
    let row = rows.findIndex((r) => r.every((x) => x.to < bar.from || x.from > bar.to));
    if (row < 0) row = rows.push([]) - 1;
    rows[row]!.push(bar);
    return row;
  });
}

export interface Place { column: number; columns: number; span: number }
/** Overlapping blocks share the width; a block grows to the right over columns that are free beside it. */
export function sideBySide(blocks: { from: number; to: number }[]): Place[] {
  const out: Place[] = blocks.map(() => ({ column: 0, columns: 1, span: 1 }));
  const order = blocks.map((_, i) => i).sort((a, b) => blocks[a]!.from - blocks[b]!.from || blocks[b]!.to - blocks[a]!.to || a - b);
  let group: number[] = [];
  let end = -1;
  const close = () => {
    const columns = Math.max(...group.map((i) => out[i]!.column)) + 1;
    for (const i of group) {
      const blocked = group.filter((j) => out[j]!.column > out[i]!.column && blocks[j]!.from < blocks[i]!.to && blocks[j]!.to > blocks[i]!.from).map((j) => out[j]!.column);
      out[i]!.columns = columns;
      out[i]!.span = Math.min(columns, ...blocked) - out[i]!.column;
    }
  };
  for (const i of order) {
    const { from, to } = blocks[i]!;
    if (from >= end && group.length) { close(); group = []; }
    const used = new Set(group.filter((j) => blocks[j]!.to > from).map((j) => out[j]!.column));
    while (used.has(out[i]!.column)) out[i]!.column++;
    group.push(i);
    end = Math.max(end, to);
  }
  if (group.length) close();
  return out;
}

// ---------- time ----------
export const durationMinutes = (d: Duration | null) => (d ? d.amount * (d.unit === 'day' ? DAY : 1) : DEFAULT_LENGTH);

/** Wall clock after real minutes. In the repeated hour of autumn the end could lie before the start, therefore the minimum. */
export function endOf(start: LocalDateTime, minutes: number, tz: string): LocalDateTime {
  const end = toLocal(toInstant(start, tz) + minutes * 60_000, tz);
  return end > start ? end : `${start.slice(0, 11)}${clock(Math.min(DAY - 1, minuteOf(start) + STEP))}:00`;
}
/** Real minutes from a start to a place on the grid (`minute` up to 1440). */
export function minutesUntil(startMs: number, date: LocalDate, minute: number, tz: string): number {
  const end = toInstant(minute >= DAY ? addDays(date, 1) : `${date}T${clock(minute)}:00`, tz);
  return Math.max(STEP, Math.min(DAY, Math.round((end - startMs) / 60_000)));
}
/** Part of a time span on one day, in minutes, or null. */
export function part(start: LocalDateTime, end: LocalDateTime, day: LocalDate): { from: number; to: number } | null {
  const next = addDays(day, 1);
  if (start.slice(0, 10) > day || end <= `${day}T00:00:00`) return null;
  return { from: start.slice(0, 10) < day ? 0 : minuteOf(start), to: end >= `${next}T00:00:00` ? DAY : minuteOf(end) };
}

// ---------- moving ----------
/** 'day' = a day without time axis (month, agenda), 'panel' = the list "No date". */
export type Target = { zone: 'slot'; date: LocalDate; minute: number } | { zone: 'allday' | 'day'; date: LocalDate } | { zone: 'panel' };

/** `due` moved to a place; a rule goes on from there. Fixed times stay in their zone, times that do not exist move forward. */
export function dueAt(due: Due | null, date: LocalDate, time: string | null, tz: string, lang: Lang): Due {
  const base = due?.is_recurring ? due : { lang, is_recurring: false, string: date };
  if (time === null) return { ...base, date, timezone: null };
  const at = toInstant(`${date}T${time}:00`, tz);
  return { ...base, date: due?.timezone ? new Date(at).toISOString() : toLocal(at, tz), timezone: due?.timezone ?? null };
}

/** Changed fields, or null if the task is already there. `keep_time`: several tasks moved together keep their own times. */
export function moveTo(task: Task, to: Target, keep_time: boolean, tz: string, lang: Lang): Partial<Pick<Task, 'due' | 'duration'>> | null {
  const { due, duration } = task;
  if (to.zone === 'panel') return due && { due: null };
  const old = due && dueLocal(due, tz);
  const own = keep_time || to.zone === 'day';
  const time = own ? old?.time ?? null : to.zone === 'slot' ? clock(to.minute) : null;
  if (old && old.date === to.date && old.time === time) return null;
  const next = dueAt(due, to.date, time, tz, lang);
  return !own && time && !old?.time && duration?.unit !== 'minute' ? { due: next, duration: { amount: DEFAULT_LENGTH, unit: 'minute' } } : { due: next };
}

/** Next place for an arrow key. `vertical` and `horizontal` are -1, 0 or 1; `far` = with Shift. */
export function stepTarget(at: Target, mode: Mode, horizontal: number, vertical: number, far: boolean): Target {
  if (at.zone === 'panel') return at;
  if (mode === 'month') return { ...at, date: addDays(at.date, horizontal + vertical * 7) };
  if (mode === 'agenda') return { ...at, date: addDays(at.date, horizontal + vertical) };
  const date = addDays(at.date, horizontal);
  if (!vertical) return { ...at, date };
  if (at.zone !== 'slot') return vertical > 0 ? { zone: 'slot', date, minute: 480 } : at;
  const minute = at.minute + vertical * (far ? 60 : STEP);
  return minute < 0 ? { zone: 'allday', date } : { zone: 'slot', date, minute: Math.min(DAY - STEP, minute) };
}

