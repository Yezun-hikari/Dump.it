import type { Deadline, Due, Duration, ID, Label, Lang, LocalDateTime, Priority, Project, Reminder, Section, UserPublic } from './types.ts';
import { findDates, parseDate, toInstant, toLocal, type NowContext } from './dates.ts';
import { FILLER, leadingMinutes } from './dates/parse.ts';

export type ReminderDraft = Omit<Reminder, 'id' | 'rev' | 'created_at' | 'updated_at' | 'user_id' | 'task_id' | 'project_id' | 'fired_at'>;
export type QuickAddTokenKind =
  | 'date' | 'duration' | 'deadline' | 'priority' | 'project' | 'section' | 'label' | 'assignee' | 'reminder' | 'description';
export interface QuickAddToken { start: number; end: number; kind: QuickAddTokenKind; text: string }
export interface QuickAddOptions {
  lang: Lang; ctx: NowContext;
  smart_date: boolean; // off: neither dates, durations nor {deadlines}
  projects: Pick<Project, 'id' | 'name'>[];
  sections: Pick<Section, 'id' | 'name' | 'project_id'>[];
  labels: Pick<Label, 'name'>[];
  users: Pick<UserPublic, 'id' | 'name' | 'email'>[]; // people the task can be assigned to
  default_project_id?: ID | null; // for "/section" without "#project"
  ignored?: string[]; // token texts the user turned back into plain text
}
export interface QuickAddResult {
  content: string; // starts with "* " when uncompletable
  description: string;
  due?: Due | null; // missing = no date typed; null = "no date", which cancels a default date
  deadline: Deadline | null; duration: Duration | null;
  priority: Priority | null; // null = not typed
  project: ID | null; section: ID | null; assignee: ID | null;
  labels: string[]; // names, may be new
  reminders: ReminderDraft[];
  tokens: QuickAddToken[]; // in text order, for highlighting
}

const draft = (r: Partial<ReminderDraft>): ReminderDraft =>
  ({ type: 'absolute', minute_offset: null, due: null, is_auto: false, is_urgent: false, location: null, ...r });

const inMinutes = (minutes: number, string: string, lang: Lang, ctx: NowContext): Due =>
  ({ date: localMinute(toLocal(toInstant(ctx.now, ctx.tz) + minutes * 6e4, ctx.tz)), timezone: null, string, lang, is_recurring: false });
const localMinute = (l: LocalDateTime) => l.slice(0, 16) + ':00';

/** The text after "!": "30m" (from now), "30mb" / "30mv" (before the task), "later", or any date. A date without time means 9:00. */
export function parseReminder(text: string, lang: Lang, ctx: NowContext): ReminderDraft | null {
  const string = text.trim();
  const span = leadingMinutes(string.replace(/(?<=\d\s*\p{L}+)(?:b|v)$/iu, ' before'), lang, ctx);
  if (span) {
    if (/^(?:before|vorher|davor)$/i.test(span.rest)) return draft({ type: 'relative', minute_offset: span.minutes });
    if (!span.rest && span.minutes) return draft({ due: inMinutes(span.minutes, string, lang, ctx) });
  }
  if ((lang === 'de' ? /^(?:later|sp(?:ä|ae|a\u0308)ter)$/i : /^later$/i).test(string)) {
    const due = inMinutes(240, string, lang, ctx);
    return draft({ due: { ...due, date: due.date.slice(0, 13) + ':00:00' } });
  }
  const due = parseDate(string, lang, ctx);
  const timed = due && (due.date.length > 10 ? due : parseDate(`${string} 09:00`, lang, ctx));
  return timed && draft({ due: timed });
}

const NAME_END = '(?=$|[\\s\\uFFFC]|[.,;:!?)\\]]+(?:$|\\s))';
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
/** Longest known name at `at`; spaces may be escaped ("#My\ Project"). */
function known<T>(text: string, at: number, items: T[], names: (item: T) => string[], patterns: Map<string, RegExp>): { item: T; end: number } | null {
  let best: { item: T; end: number } | null = null;
  for (const item of items) for (const name of names(item)) {
    if (!name.trim()) continue;
    let re = patterns.get(name);
    if (!re) patterns.set(name, (re = new RegExp(name.trim().split(/\s+/).map(escape).join('\\\\?\\s+') + NAME_END, 'iuy')));
    re.lastIndex = at;
    if (re.test(text) && (!best || re.lastIndex > best.end)) best = { item, end: re.lastIndex };
  }
  return best;
}

export function parseQuickAdd(text: string, q: QuickAddOptions): QuickAddResult {
  const { lang, ctx } = q;
  const ignored = new Set(q.ignored);
  const r: QuickAddResult = {
    content: '', description: '', deadline: null, duration: null, priority: null,
    project: null, section: null, assignee: null, labels: [], reminders: [], tokens: [],
  };
  let rest = text; // same length as `text`; everything already understood is replaced by FILLER
  const hide = (start: number, end: number) => { rest = rest.slice(0, start) + FILLER.repeat(end - start) + rest.slice(end); };
  /** False when the user turned this token into plain text. It is hidden anyway, so no other rule picks up a part of it. */
  const take = (kind: QuickAddTokenKind, start: number, end: number): boolean => {
    const token = text.slice(start, end);
    hide(start, end);
    if (ignored.has(token)) return false;
    r.tokens.push({ start, end, kind, text: token });
    return true;
  };
  const patterns = new Map<string, RegExp>(); // building them again for every "#" would be slow
  const each = (re: RegExp, f: (m: RegExpExecArray) => void) => {
    for (let m = re.exec(rest); m; m = re.exec(rest)) f(m);
  };

  if (/^\s*\* /.test(text)) hide(0, text.indexOf('*') + 2);
  each(/`[^`\n]+`|\bhttps?:\/\/\S+/gi, (m) => hide(m.index, m.index + m[0].length));

  const slashes = /(?<=^|[\s\uFFFC])\/\//.exec(rest);
  if (slashes && take('description', slashes.index, text.length)) r.description = text.slice(slashes.index + 2).trim();

  each(/(?<=^|\s)[#＃]/g, (m) => {
    const hit = known(rest, m.index + 1, q.projects, (p) => [p.name], patterns);
    if (hit && take('project', m.index, hit.end)) r.project = hit.item.id;
  });
  const project = r.project ?? q.default_project_id;
  each(/(?<=^|\s)\//g, (m) => {
    const hit = known(rest, m.index + 1, q.sections.filter((s) => s.project_id === project), (s) => [s.name], patterns);
    if (hit && take('section', m.index, hit.end)) r.section = hit.item.id;
  });
  each(/(?<=^|\s)[@%]/g, (m) => {
    const hit = known(rest, m.index + 1, q.labels, (l) => [l.name], patterns);
    let name = hit?.item.name, end = hit?.end ?? 0;
    if (!hit) {
      const fresh = /^\p{L}(?:\\ |[\p{L}\p{N}_-])*(?=$|[\s\uFFFC]|[.,;:!?)\]]+(?:$|\s))/u.exec(rest.slice(m.index + 1));
      if (!fresh || (m[0] === '%' && /\d\s*$/.test(rest.slice(0, m.index)))) return; // "100 %ig"
      name = fresh[0].replace(/\\ /g, ' ');
      end = m.index + 1 + fresh[0].length;
    }
    if (take('label', m.index, end) && !r.labels.includes(name!)) r.labels.push(name!);
  });
  // a first name, surname or "Lucile D." counts only when it is unique
  const short = new Map<string, number>();
  const nicknames = (name: string) => {
    const parts = name.trim().split(/\s+/);
    return parts.length < 2 ? [] : [parts[0]!, parts.at(-1)!, `${parts[0]} ${parts.at(-1)![0]}.`, `${parts[0]} ${parts.at(-1)![0]}`];
  };
  for (const u of q.users) for (const n of new Set([u.name, ...nicknames(u.name)].map((x) => x.toLowerCase()))) short.set(n, (short.get(n) ?? 0) + 1);
  each(/(?<=^|\s)[+＋]/g, (m) => {
    const hit = known(rest, m.index + 1, q.users, (u) => [u.email, ...[u.name, ...nicknames(u.name)].filter((n) => short.get(n.toLowerCase()) === 1)], patterns);
    if (hit && take('assignee', m.index, hit.end)) r.assignee = hit.item.id;
  });
  each(/(?<=^|\s)(?:p|!!)([1-4])(?=$|[\s\uFFFC]|[.,;:!?)\]]+(?:$|\s))/gi, (m) => {
    if (take('priority', m.index, m.index + m[0].length)) r.priority = +m[1]! as Priority;
  });
  if (q.smart_date) each(/\{([^{}]+)\}/g, (m) => {
    const due = parseDate(m[1]!, lang, ctx);
    if (due && !due.is_recurring && take('deadline', m.index, m.index + m[0].length)) r.deadline = { date: due.date.slice(0, 10), lang };
    hide(m.index, m.index + m[0].length); // a wrong deadline is not a date either
  });

  const found: ReminderDraft[] = [];
  each(/(?<=^|\s)!(?=[^\s!\uFFFC])/g, (m) => {
    const start = m.index + 1;
    const line = /^[^\uFFFC\n]*/.exec(rest.slice(start))![0];
    const close = line.indexOf('!');
    let hit = close > 0 && line[close - 1] !== ' ' ? parseReminder(line.slice(0, close), lang, ctx) : null;
    let end = start + close + 1;
    if (hit) hit.is_urgent = true;
    // else the longest run of words that is a reminder
    const words = [...line.slice(0, 150).matchAll(/\S+/g)].slice(0, 12);
    for (let k = words.length - 1; k >= 0 && !hit; k--) {
      const phrase = line.slice(0, words[k]!.index + words[k]![0].replace(/[,;!?)]+$/, '').length);
      hit = parseReminder(phrase, lang, ctx);
      end = start + phrase.length;
    }
    if (hit && take('reminder', m.index, end)) found.push(hit);
  });

  if (q.smart_date) {
    const dates = findDates(rest, lang, ctx).filter((d) => !ignored.has(text.slice(d.start, d.end)));
    const isDate = (d: (typeof dates)[number]) => !!d.due || !d.duration;
    // "Prepare Monday meeting tomorrow": the last one counts, the others stay in the text
    const date = dates.findLast(isDate);
    const duration = dates.findLast((d) => !isDate(d));
    if (date && take('date', date.start, date.end)) {
      r.due = date.due ?? null;
      r.duration = date.duration ?? null;
    }
    if (duration && take('duration', duration.start, duration.end)) r.duration = duration.duration!;
  }

  // without a task time "1h before" means in one hour
  const timed = !!r.due && r.due.date.length > 10;
  r.reminders = found.map((x) => (x.minute_offset && !timed
    ? draft({ is_urgent: x.is_urgent, due: inMinutes(x.minute_offset, `+${x.minute_offset} min`, lang, ctx) }) : x));

  r.tokens.sort((a, b) => a.start - b.start);
  let content = text;
  for (const t of r.tokens.toReversed()) {
    const before = content.slice(0, t.start).replace(/[ \t]+$/, ''), after = content.slice(t.end).replace(/^[ \t]+/, '');
    content = before + (before && after && !/^[\s.,;:!?)\]]/.test(after) && !/\s$/.test(before) ? ' ' : '') + after;
  }
  r.content = content.trim();
  return r;
}
