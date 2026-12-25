import type { Due, LocalDate, LocalDateTime } from '../types.ts';
import { dayNumber, toInstant, toLocal, type NowContext } from './core.ts';
import { parseRule } from './parse.ts';
import { advance, isClock, unitMs } from './rule.ts';

const iso = (ms: number) => new Date(ms).toISOString();

/** Rule plus the current occurrence as wall clock in the due's own zone. */
function open(due: Due, ctx: NowContext) {
  const rule = due.is_recurring ? parseRule(due.string, due.lang, ctx) : null;
  if (!rule) return null;
  const tz = due.timezone ?? ctx.tz;
  const local = (l: LocalDateTime) => (tz === ctx.tz ? l : toLocal(toInstant(l, ctx.tz), tz));
  const wrap = (l: string): Due => ({ ...due, date: due.timezone && l.length > 10 ? iso(toInstant(l, tz)) : l, timezone: l.length > 10 ? due.timezone : null });
  return { rule, tz, local, wrap, current: due.date.endsWith('Z') ? toLocal(due.date, tz) : due.date };
}

/** Next occurrence after completing `due` at `completedAt` (wall clock in ctx.tz, default now). null = not recurring or finished. */
export function nextOccurrence(due: Due, ctx: NowContext, completedAt: LocalDateTime = ctx.now): Due | null {
  const o = open(due, ctx);
  if (!o) return null;
  const done = o.local(completedAt);
  let next: string | null;
  if (o.rule.from_completion && o.rule.every && isClock(o.rule.every.unit)) {
    next = toLocal(toInstant(done, o.tz) + o.rule.every.n * unitMs(o.rule.every.unit), o.tz).slice(0, 16) + ':00';
    if (o.rule.end !== null && dayNumber(next) > o.rule.end) next = null;
  } else next = advance(o.rule, o.rule.from_completion ? done : o.current, done);
  return next ? o.wrap(next) : null;
}

/** Future occurrences AFTER the current one, days `from` to `to` inclusive in the viewer's zone. `every!` assumes completion on time. */
export function occurrences(due: Due, from: LocalDate, to: LocalDate, ctx: NowContext): Due[] {
  const o = open(due, ctx);
  const out: Due[] = [];
  if (!o) return out;
  const { rule, current } = o;
  let after = o.local(ctx.now);
  for (let cur = advance(rule, current, after); cur; cur = advance(rule, cur, after)) {
    const next = o.wrap(cur);
    const day = (next.date.endsWith('Z') ? toLocal(next.date, ctx.tz) : next.date).slice(0, 10);
    if (day > to) break;
    if (day >= from) out.push(next);
    after = cur.length > 10 ? cur : cur + 'T00:00:00';
  }
  return out;
}
