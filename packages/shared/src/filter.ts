import { addDays, addMonths, parseDate, toInstant, toLocal, type NowContext } from './dates.ts';
import type { Due, ID, Lang, LocalDate, LocalDateTime, Priority, Project, Store, Task, UserPublic } from './types.ts';

export class FilterError extends Error {
  token: string;
  position: number;
  constructor(token: string, position: number) {
    super(token ? `Not understood at position ${position}: ${token}` : `Something is missing at position ${position}`);
    this.name = 'FilterError';
    this.token = token;
    this.position = position;
  }
}

/** `users` must include the user themselves. On the server `tasks` and `store` may cover more than the user can see. */
export interface FilterEnv { store: Store; user_id: ID; users: UserPublic[]; ctx: NowContext }
export type TaskTest = (task: Task) => boolean;

type Field = 'date' | 'deadline' | 'due' | 'created';
type Op = 'on' | 'before' | 'after';
type Flag = 'all' | 'no_date' | 'no_time' | 'no_deadline' | 'recurring' | 'subtask' | 'uncompletable' | 'no_labels' | 'shared' | 'assigned';
export type FilterNode =
  | { type: 'and' | 'or'; items: FilterNode[] }
  | { type: 'not'; item: FilterNode }
  | { type: 'flag'; flag: Flag }
  | { type: 'priority'; priority: Priority }
  | { type: 'label' | 'project' | 'project_tree' | 'section' | 'workspace' | 'search' | 'added_by' | 'assigned_to' | 'assigned_by'; name: string }
  | { type: 'date'; field: Field; op: Op; text: string; lang: Lang };
export interface FilterList { title: string; node: FilterNode }

// ---------- keywords: both languages always work, so changing the app language breaks no saved filter ----------

const FLAGS: [RegExp, Flag][] = [
  [/^(view all|all|alle anzeigen|alle)$/i, 'all'],
  [/^(no (due )?date|kein (fälligkeits)?datum)$/i, 'no_date'],
  [/^(no time|keine (uhr)?zeit)$/i, 'no_time'],
  [/^(no|keine) deadline$/i, 'no_deadline'],
  [/^(recurring|wiederkehrend)$/i, 'recurring'],
  [/^(subtask|unteraufgabe)$/i, 'subtask'],
  [/^(uncompletable|unerledigbar)$/i, 'uncompletable'],
  [/^(no labels?|keine etiketten|kein etikett)$/i, 'no_labels'],
  [/^(shared|geteilt)$/i, 'shared'],
  [/^(assigned|zugewiesen)$/i, 'assigned'],
];
const NAMED = [
  [/^(?:search|suche) ?: ?(.*)$/i, 'search'],
  [/^workspace ?: ?(.*)$/i, 'workspace'],
  [/^(?:added by|hinzugefügt von) ?: ?(.*)$/i, 'added_by'],
  [/^(?:assigned to|zugewiesen an) ?: ?(.*)$/i, 'assigned_to'],
  [/^(?:assigned by|zugewiesen von) ?: ?(.*)$/i, 'assigned_by'],
] as const;
const DATE_FIELD = /^(date|datum|deadline|due|fällig|created|erstellt)(?: (before|vor|after|nach))? ?: ?(.*)$/i;
const FIELDS: Record<string, Field> = {
  date: 'date', datum: 'date', deadline: 'deadline', due: 'due', fällig: 'due', created: 'created', erstellt: 'created',
};
const OPS: Record<string, Op> = { before: 'before', vor: 'before', after: 'after', nach: 'after' };
const OVERDUE = /^(over ?due|od|überfällige?)$/i;
const PRIORITY = /^(?:p|priority |priorität )([1-4])$/i;
const NO_PRIORITY = /^(no priority|keine priorität)$/i;
const ME = /^(me|mich|mir)$/i;
const OTHERS = /^(others|andere|anderen)$/i;
const SYMBOLS = { '##': 'project_tree', '#': 'project', '/': 'section', '@': 'label', '%': 'label' } as const;

// ---------- parser ----------

const LITERAL_STAR = '\uE000'; // stands for "\*" after unescaping

/** `onTerm` gets every single condition with its place in the query; `end` may include spaces. */
export function parseFilter(query: string, lang: Lang, onTerm?: (node: FilterNode, start: number, end: number) => void): FilterList[] {
  let pos = 0;
  const peek = () => {
    while (/\s/.test(query[pos] ?? '')) pos++;
    return query[pos] ?? '';
  };
  const chain = (type: 'and' | 'or', operator: string, next: () => FilterNode): FilterNode => {
    const items = [next()];
    while (peek() === operator) {
      pos++;
      items.push(next());
    }
    return items.length === 1 ? items[0]! : { type, items };
  };
  const or = () => chain('or', '|', and);
  const and = () => chain('and', '&', not);
  const not = (): FilterNode => {
    const char = peek();
    const start = pos;
    if (char === '!') {
      pos++;
      return { type: 'not', item: not() };
    }
    if (char === '(') {
      pos++;
      const node = or();
      if (peek() !== ')') throw pos < query.length ? new FilterError(query[pos]!, pos) : new FilterError('(', start);
      pos++;
      return node;
    }
    let text = '';
    while (pos < query.length && !'&|,()'.includes(query[pos]!)) {
      if (query[pos] === '\\' && pos + 1 < query.length) {
        pos++;
        text += query[pos] === '*' ? LITERAL_STAR : query[pos];
      } else text += query[pos];
      pos++;
    }
    if (pos === start) throw new FilterError(query[pos] ?? '', pos);
    const node = term(text.normalize('NFC').replace(/\s+/g, ' ').trim(), query[start]!, lang);
    if (!node) throw new FilterError(query.slice(start, pos).trim(), start);
    onTerm?.(node, start, pos);
    return node;
  };

  const lists: FilterList[] = [];
  for (;;) {
    const start = pos;
    const node = or();
    lists.push({ title: query.slice(start, pos).trim(), node });
    const char = peek();
    if (!char) return lists;
    if (char !== ',') throw new FilterError(char, pos);
    pos++;
  }
}

/** The query after a label or project got a new name. Names with a wildcard and unreadable queries stay as they are. */
export function renameInFilter(query: string, lang: Lang, types: ('label' | 'project' | 'project_tree')[], from: string, to: string): string {
  const old = fold(from.replace(/\s+/g, ' ').trim());
  let result = '';
  let done = 0;
  try {
    parseFilter(query, lang, (node, start, end) => {
      if (!(types as string[]).includes(node.type) || !('name' in node)) return;
      if (node.name.includes('*') || fold(node.name.replaceAll(LITERAL_STAR, '*')) !== old) return;
      const raw = query.slice(start, end);
      const symbol = raw.slice(0, node.type === 'project_tree' ? 2 : 1);
      const space = node.type === 'project' && to.startsWith('#') ? ' ' : ''; // "##" would mean the project tree
      result += query.slice(done, start) + symbol + space + to.replace(/[\\&|,()*]/g, '\\$&') + /\s*$/.exec(raw)![0];
      done = end;
    });
  } catch (error) {
    if (error instanceof FilterError) return query;
    throw error;
  }
  return result + query.slice(done);
}

function term(text: string, first: string, lang: Lang): FilterNode | null {
  if (first === '#' || first === '/' || first === '@' || first === '%') {
    const symbol = text.startsWith('##') ? '##' : first;
    const name = text.slice(symbol.length).trim();
    return name ? { type: SYMBOLS[symbol], name } : null;
  }
  for (const [pattern, flag] of FLAGS) if (pattern.test(text)) return { type: 'flag', flag };
  for (const [pattern, type] of NAMED) {
    const name = pattern.exec(text)?.[1];
    if (name !== undefined) return name ? { type, name } : null;
  }
  const priority = PRIORITY.exec(text)?.[1];
  if (priority) return { type: 'priority', priority: Number(priority) as Priority };
  if (NO_PRIORITY.test(text)) return { type: 'priority', priority: 4 };

  const [, field = 'due', op, value = text] = DATE_FIELD.exec(text) ?? [];
  const node = { type: 'date', field: FIELDS[field.toLowerCase()]!, op: op ? OPS[op.toLowerCase()]! : 'on', text: value, lang } as const;
  if (node.op === 'on' && node.field !== 'created' && OVERDUE.test(value)) return { ...node, op: 'before', text: 'today' };
  return PROBES.some((ctx) => resolveDate(value, lang, ctx, node.op === 'on')) ? node : null;
}

/** Only used to tell dates from nonsense while parsing. A leap year, so that 29 February is accepted. */
const PROBES = (['DMY', 'MDY'] as const).map((date_format): NowContext =>
  ({ now: '2028-01-01T12:00:00', tz: 'UTC', week_start: 1, next_week: 1, weekend: 6, date_format }));

// ---------- dates ----------

/** A day, a point in time, or an inclusive range of either. Strings of 10 characters are days. */
type When = LocalDate | LocalDateTime | [LocalDate, LocalDate] | [LocalDateTime, LocalDateTime];

const UNITS: [RegExp, 'minute' | 'hour' | 'day' | 'week' | 'month' | 'year'][] = [
  [/^min/i, 'minute'], [/^(h|st)/i, 'hour'], [/^(d|t)/i, 'day'], [/^w/i, 'week'], [/^mon/i, 'month'], [/^(y|j)/i, 'year'],
];
const UNIT = '(minutes?|min|minuten?|hours?|stunden?|days?|tage?n?|weeks?|wochen?|months?|monate?n?|years?|jahre?n?)';
const AMOUNT = new RegExp(`^(in den nächsten |in the next |die nächsten |nächsten? |next |in |vor |\\+ ?|- ?)?(\\d{1,4}) ?${UNIT}( ago)?$`, 'i');
const ANCHORED = new RegExp(`^(\\d{1,4}) ?${UNIT} (after|before|nach|vor) (.+)$`, 'i');
const FIRST_DAY = /^(first day|erster tag)$/i;

function shift(from: LocalDate | LocalDateTime, amount: number, unit: string, now: LocalDateTime): string | null {
  const kind = UNITS.find(([pattern]) => pattern.test(unit))![1];
  let result: string;
  if (kind === 'minute' || kind === 'hour') {
    const start = from.length > 10 ? from : from + now.slice(10);
    result = new Date(Date.parse(start.slice(0, 19) + 'Z') + amount * (kind === 'hour' ? 3600000 : 60000)).toISOString().slice(0, 19);
  } else {
    const date = from.slice(0, 10);
    result = (kind === 'day' ? addDays(date, amount)
      : kind === 'week' ? addDays(date, amount * 7)
      : addMonths(date, kind === 'month' ? amount : amount * 12)) + from.slice(10);
  }
  return /^\d{4}-/.test(result) ? result : null; // beyond the years 0 to 9999 strings no longer compare
}

function resolveDate(text: string, lang: Lang, ctx: NowContext, allow_range: boolean): When | null {
  const today = ctx.now.slice(0, 10);
  if (FIRST_DAY.test(text)) return addMonths(today.slice(0, 8) + '01', 1);

  const amount = AMOUNT.exec(text);
  if (amount) {
    const [, prefix = '', digits, unit = '', ago] = amount;
    const sign = prefix.trim().toLowerCase();
    const past = sign === '-' || sign === 'vor' || !!ago;
    const timed = /^(min|h|st)/i.test(unit);
    const end = shift(timed ? ctx.now : today, past ? -Number(digits) : Number(digits), unit, ctx.now);
    if (!end || !allow_range || ago || sign === 'in' || sign === '+' || sign === 'vor') return end;
    if (timed) return past ? [end, ctx.now] : [ctx.now, end];
    return past ? [end, addDays(today, -1)] : [today, addDays(end, -1)]; // "5 days" = today and the four days after it
  }
  const anchored = ANCHORED.exec(text);
  if (anchored) {
    const [, digits, unit = '', direction = '', rest = ''] = anchored;
    const anchor = resolveDate(rest, lang, ctx, false);
    return typeof anchor === 'string' ? shift(anchor, /^(before|vor)$/i.test(direction) ? -Number(digits) : Number(digits), unit, ctx.now) : null;
  }
  const due = parseDate(text, lang, ctx) ?? parseDate(text, lang === 'en' ? 'de' : 'en', ctx);
  return due && !due.is_recurring ? localWhen(due, ctx.tz) : null;
}

/** Date, or date and time, in the viewer's zone. */
export function localWhen(due: Due, tz: string): LocalDate | LocalDateTime {
  return due.date.endsWith('Z') ? toLocal(due.date, tz) : due.date;
}
/** The date, or the deadline of a task without a date: what "due" means everywhere. */
export function effectiveDate(task: Task, tz: string): LocalDate | LocalDateTime | null {
  return task.due ? localWhen(task.due, tz) : (task.deadline?.date ?? null);
}

function dateTest(op: Op, when: When): (value: string) => boolean {
  if (typeof when !== 'string') {
    const [from, to] = when;
    return from.length === 10
      ? (v) => v.slice(0, 10) >= from && v.slice(0, 10) <= to
      : (v) => v.length > 10 && v >= from && v <= to;
  }
  const day = when.slice(0, 10);
  if (when.length === 10) {
    if (op === 'on') return (v) => v.slice(0, 10) === day;
    return op === 'before' ? (v) => v.slice(0, 10) < day : (v) => v.slice(0, 10) > day;
  }
  if (op === 'on') return (v) => v.slice(0, 16) === when.slice(0, 16);
  // all-day values have no place inside a day: before a time only on earlier days, never after a time
  return op === 'before' ? (v) => (v.length > 10 ? v < when : v < day) : (v) => v.length > 10 && v > when;
}

/** Works on instants, because converting the creation time of every task to local time would be slow. */
function createdTest(op: Op, when: When, tz: string): TaskTest {
  const start = (v: string) => toInstant(v, tz);
  const end = (v: string) => (v.length === 10 ? start(addDays(v, 1)) : start(v) + 60000);
  const [from, to] = typeof when === 'string' ? [start(when), end(when)] : [start(when[0]), end(when[1])];
  if (op === 'before') return (t) => Date.parse(t.created_at) < from;
  if (op === 'after') return (t) => Date.parse(t.created_at) >= to;
  return (t) => Date.parse(t.created_at) >= from && Date.parse(t.created_at) < to;
}

// ---------- names ----------

export const fold = (s: string) => s.normalize('NFC').toLowerCase();

/** Case-insensitive test with "*" as wildcard. No regular expression: a hostile pattern must not become slow. */
function nameTest(pattern: string): (name: string) => boolean {
  const parts = fold(pattern).split('*').map((part) => part.replaceAll(LITERAL_STAR, '*'));
  const [first, last] = [parts[0]!, parts.at(-1)!];
  if (parts.length === 1) return (name) => fold(name) === first;
  return (raw) => {
    const name = fold(raw);
    if (!name.startsWith(first)) return false;
    const at = indexAfter(name, parts.slice(1, -1), first.length);
    return at >= 0 && name.length - last.length >= at && name.endsWith(last);
  };
}
/** Position after all parts, found one behind the other; -1 if one is missing. */
function indexAfter(text: string, parts: string[], at: number): number {
  for (const part of parts) {
    const found = text.indexOf(part, at);
    if (found < 0) return -1;
    at = found + part.length;
  }
  return at;
}

function searchTest(text: string): TaskTest {
  const words = fold(text).split(' ').map((word) => (word === '*' ? ['*'] : word.split('*').map((part) => part.replaceAll(LITERAL_STAR, '*'))));
  return (t) => {
    const haystack = fold(`${t.content.replace(/^\* /, '')}\n${t.description}`);
    return words.every((parts) => indexAfter(haystack, parts, 0) >= 0);
  };
}

function userTest(name: string, { user_id, users }: FilterEnv): (id: ID | null) => boolean {
  if (ME.test(name)) return (id) => id === user_id;
  if (OTHERS.test(name)) return (id) => id !== null && id !== user_id;
  const matches = nameTest(name);
  let found = users.filter((u) => matches(u.name) || matches(u.email));
  if (!found.length) {
    found = users.filter((u) => matches(u.name.trim().split(/\s+/)[0]!));
    if (found.length > 1) found = []; // a first name counts only when it is unambiguous
  }
  const ids = new Set<ID | null>(found.map((u) => u.id));
  return (id) => ids.has(id);
}

// ---------- evaluation ----------

/** Projects the user takes part in and has not archived. */
export function activeProjects({ store, user_id }: FilterEnv): Map<ID, Project> {
  const projects = new Map<ID, Project>();
  for (const { project_id } of store.list('project_member', { user_id })) {
    const project = store.get('project', project_id);
    if (project && !project.is_archived && !store.get('project_pref', `${project_id}:${user_id}`)?.is_archived) projects.set(project_id, project);
  }
  return projects;
}

/** True for open tasks in active projects: the only tasks any query can return. */
export function activeTest(env: FilterEnv, projects = activeProjects(env)): TaskTest {
  const archived = memo((id: ID) => !!env.store.get('section', id)?.is_archived);
  return (t) => !t.checked && projects.has(t.project_id) && !(t.section_id && archived(t.section_id));
}

function memo<T>(compute: (id: ID) => T): (id: ID) => T {
  const cache = new Map<ID, T>();
  return (id) => {
    let value = cache.get(id);
    if (value === undefined) cache.set(id, (value = compute(id)));
    return value;
  };
}

const INBOX_NAMES = ['Inbox', 'Eingang'];

/** Turns a query into a test without the check for open tasks and active projects. */
export function compileNode(node: FilterNode, env: FilterEnv, projects = activeProjects(env)): TaskTest {
  const { store, user_id, ctx } = env;
  const compile = (n: FilterNode): TaskTest => {
    switch (n.type) {
      case 'and': {
        const tests = n.items.map(compile);
        return (t) => tests.every((test) => test(t));
      }
      case 'or': {
        const tests = n.items.map(compile);
        return (t) => tests.some((test) => test(t));
      }
      case 'not': {
        const test = compile(n.item);
        return (t) => !test(t);
      }
      case 'flag': return flagTest(n.flag);
      case 'priority': return (t) => t.priority === n.priority;
      case 'label': {
        const matches = memo(nameTest(n.name));
        return (t) => t.labels.some(matches);
      }
      case 'project': case 'project_tree': {
        const ids = projectIds(n.name, n.type === 'project_tree');
        return (t) => ids.has(t.project_id);
      }
      case 'section': {
        const matches = nameTest(n.name);
        const test = memo((id) => matches(store.get('section', id)?.name ?? ''));
        return (t) => t.section_id !== null && test(t.section_id);
      }
      case 'workspace': {
        const matches = nameTest(n.name);
        const personal = matches('My projects') || matches('Meine Projekte');
        const test = memo((id) => matches(store.get('workspace', id)?.name ?? ''));
        return (t) => {
          const project = projects.get(t.project_id);
          return !!project && (project.workspace_id ? test(project.workspace_id) : personal);
        };
      }
      case 'search': return searchTest(n.name);
      case 'added_by': {
        const test = userTest(n.name, env);
        return (t) => test(t.created_by_id);
      }
      case 'assigned_to': {
        const test = userTest(n.name, env);
        return (t) => test(t.assignee_id);
      }
      case 'assigned_by': {
        const test = userTest(n.name, env);
        return (t) => t.assignee_id !== null && test(t.assigned_by_id);
      }
      case 'date': {
        const when = resolveDate(n.text, n.lang, ctx, n.op === 'on');
        if (!when) return () => false; // e.g. 29 February outside a leap year
        if (n.field === 'created') return createdTest(n.op, when, ctx.tz);
        const test = dateTest(n.op, when);
        const read = n.field === 'due' ? (t: Task) => effectiveDate(t, ctx.tz)
          : n.field === 'date' ? (t: Task) => t.due && localWhen(t.due, ctx.tz)
          : (t: Task) => t.deadline?.date;
        return (t) => {
          const value = read(t);
          return !!value && test(value);
        };
      }
    }
  };

  const flagTest = (flag: Flag): TaskTest => {
    switch (flag) {
      case 'all': return () => true;
      case 'no_date': return (t) => !t.due;
      case 'no_time': return (t) => !!t.due && t.due.date.length === 10;
      case 'no_deadline': return (t) => !t.deadline;
      case 'recurring': return (t) => !!t.due?.is_recurring;
      case 'subtask': return (t) => t.parent_id !== null;
      case 'uncompletable': return (t) => t.content.startsWith('* ');
      case 'no_labels': return (t) => !t.labels.length;
      case 'assigned': return (t) => t.assignee_id !== null;
      case 'shared': {
        const shared = memo((project_id) => store.list('project_member', { project_id }).length > 1);
        return (t) => shared(t.project_id);
      }
    }
  };

  const projectIds = (name: string, tree: boolean): Set<ID> => {
    const matches = nameTest(name);
    const ids = new Set<ID>();
    for (const p of projects.values()) {
      const names = p.is_inbox && p.owner_id === user_id ? [p.name, ...INBOX_NAMES] : [p.name];
      if (tree && p.folder_id) names.push(store.get('folder', p.folder_id)?.name ?? '');
      if (names.some(matches)) ids.add(p.id);
    }
    if (tree) {
      const isBelow = (id: ID, depth = 0): boolean => {
        const parent = store.get('project_pref', `${id}:${user_id}`)?.parent_id;
        return !!parent && depth < 10 && (ids.has(parent) || isBelow(parent, depth + 1));
      };
      for (const id of projects.keys()) if (isBelow(id)) ids.add(id);
    }
    return ids;
  };

  return compile(node);
}

/** For a single task. Use runFilter for many: this builds all lookups anew. */
export function matchTask(node: FilterNode, task: Task, env: FilterEnv): boolean {
  const projects = activeProjects(env);
  return activeTest(env, projects)(task) && compileNode(node, env, projects)(task);
}

export function runFilter(query: string, lang: Lang, tasks: Task[], env: FilterEnv): { title: string; tasks: Task[] }[] {
  const lists = parseFilter(query, lang);
  const projects = activeProjects(env);
  const active = tasks.filter(activeTest(env, projects));
  return lists.map(({ title, node }) => ({ title, tasks: active.filter(compileNode(node, env, projects)) }));
}

/** Such filters are sorted like Today, all others like a label. */
export function hasDateQuery(node: FilterNode): boolean {
  if (node.type === 'and' || node.type === 'or') return node.items.some(hasDateQuery);
  if (node.type === 'not') return hasDateQuery(node.item);
  return node.type === 'date' && node.field !== 'created';
}
