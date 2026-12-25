import { addDays, COLORS, dueLocal, occurrences, toLocal, type Color, type Completion, type Due, type LocalDate, type LocalDateTime, type NowContext, type Task } from '@dumpit/shared';
import { plainText } from '../../lib/native-sync.ts';
import { DAY, durationMinutes, endOf } from './layout.ts';

/** Answer of GET /calendar-events. All-day: dates, the end is exclusive; otherwise UTC. */
export interface ExternalEvent {
  id: string; calendar_id: string; title: string; description: string; location: string; url: string | null; all_day: boolean; start: string; end: string;
}

/** Something in the calendar. Only open tasks at their own date (`kind: 'task'`) can be moved. */
export interface Entry {
  key: string;
  kind: 'task' | 'deadline' | 'future' | 'done' | 'event';
  title: string;
  color: string | null; // CSS colour, null = neutral
  task?: Task;
  event?: ExternalEvent;
  from: LocalDate; to: LocalDate; // first and last day
  start: LocalDateTime | null; end: LocalDateTime | null; // null = all-day
}

export interface EntrySource {
  tasks: Task[]; // open, in the order for a day
  done: Task[];
  occurrences: { completion: Completion; task: Task }[];
  events: ExternalEvent[];
  future: boolean;
  color(task: Task): string | null;
  event_color(event: ExternalEvent): Color;
  from: LocalDate; to: LocalDate; // visible days
  ctx: NowContext;
}

function dates(due: Due, task: Task, tz: string): Pick<Entry, 'from' | 'to' | 'start' | 'end'> {
  const { date, time } = dueLocal(due, tz);
  if (time) {
    const start = `${date}T${time}:00`;
    const end = endOf(start, durationMinutes(task.duration), tz);
    // Ending at midnight belongs to the day before.
    return { from: date, to: end.endsWith('T00:00:00') ? addDays(end.slice(0, 10), -1) : end.slice(0, 10), start, end };
  }
  const days = task.duration?.unit === 'day' ? task.duration.amount : 1;
  return { from: date, to: addDays(date, days - 1), start: null, end: null };
}

/** Entries that touch the visible days: timed ones by time, others in the order of `tasks`. */
export function buildEntries(s: EntrySource): Entry[] {
  const { from, to, ctx } = s;
  const out: Entry[] = [];
  const add = (e: Entry) => { if (e.from <= to && e.to >= from) out.push(e); };
  for (const event of s.events) {
    const color = COLORS[s.event_color(event)];
    const base = { key: `event:${event.id}`, kind: 'event' as const, title: event.title, color, event };
    const [start, end] = event.all_day ? [event.start, event.end] : [toLocal(event.start, ctx.tz), toLocal(event.end, ctx.tz)];
    // The end is exclusive; events of a day or longer would fill whole columns.
    const last = end.length === 10 || end.endsWith('T00:00:00') ? addDays(end.slice(0, 10), -1) : end.slice(0, 10);
    const span = { from: start.slice(0, 10), to: last < start.slice(0, 10) ? start.slice(0, 10) : last };
    const long = event.all_day || Date.parse(event.end) - Date.parse(event.start) >= DAY * 60_000;
    add({ ...base, ...span, start: long ? null : start, end: long ? null : end > start ? end : endOf(start, 15, ctx.tz) });
  }
  for (const task of s.tasks) {
    const base = { title: plainText(task.content), color: s.color(task), task };
    if (task.due) {
      add({ ...base, key: task.id, kind: 'task', ...dates(task.due, task, ctx.tz) });
      if (s.future && task.due.is_recurring) {
        // A few days earlier, so that long tasks that began before the first visible day are found.
        for (const due of occurrences(task.due, addDays(from, -Math.ceil(durationMinutes(task.duration) / DAY)), to, ctx)) {
          add({ ...base, key: `future:${task.id}:${due.date}`, kind: 'future', ...dates(due, task, ctx.tz) });
        }
      }
    }
    if (task.deadline) add({ ...base, key: `deadline:${task.id}`, kind: 'deadline', from: task.deadline.date, to: task.deadline.date, start: null, end: null });
  }
  const done = (key: string, task: Task, name: string, at: string) => {
    const date = toLocal(at, ctx.tz).slice(0, 10);
    add({ key: `done:${key}`, kind: 'done', title: plainText(name), color: s.color(task), task, from: date, to: date, start: null, end: null });
  };
  for (const task of s.done) done(task.id, task, task.content, task.completed_at!);
  for (const { completion, task } of s.occurrences) done(completion.id, task, completion.content, completion.completed_at);
  const rank = { event: 0, deadline: 1, task: 2, future: 3, done: 4 };
  const time = (e: Entry) => e.start ?? '';
  return out.map((e, i) => ({ e, i })).sort((a, b) =>
    (time(a.e) < time(b.e) ? -1 : time(a.e) > time(b.e) ? 1 : 0) || (a.e.start ? 0 : rank[a.e.kind] - rank[b.e.kind]) || a.i - b.i).map((x) => x.e);
}
/** Entries of one day in reading order. */
export const onDay = (entries: Entry[], day: LocalDate) => entries.filter((e) => e.from <= day && e.to >= day);
