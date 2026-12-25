import {
  addDays, addMonths, can, dueLocal, isoWeekday, LIMITS, parseDate, parseQuickAdd, projectRole, toInstant,
  type Due, type ID, type Lang, type NowContext, type Priority, type Project, type QuickAddToken, type QuickAddTokenKind, type ReminderDraft, type Store, type Task, type UserPublic,
} from '@dumpit/shared';
import type { CommandInput } from '../../lib/hooks.ts';
import { byOrder, placeKeys } from '../../lib/order.ts';
import type { DateValue, ProjectValue, ReminderValue, TaskDefaults, TaskPosition } from './types.ts';

// ---------- dates ----------
export const localTime = (due: Due | null, tz: string) => (due ? dueLocal(due, due.timezone ?? tz).time : null);

/** A one-time date, or another occurrence of the rule of `from`. `time` HH:MM, `timezone` null = same wall clock everywhere. */
export function makeDue(date: string, time: string | null, timezone: string | null, lang: Lang, from?: Due | null): Due {
  const local = time ? `${date}T${time}:00` : date;
  const zone = time ? timezone : null;
  return {
    date: zone ? new Date(toInstant(local, zone)).toISOString() : local, timezone: zone,
    ...(from?.is_recurring ? { string: from.string, lang: from.lang, is_recurring: true } : { string: time ? `${date} ${time}` : date, lang, is_recurring: false }),
  };
}
export const onDate = (due: Due | null, date: string, lang: Lang, tz: string) => makeDue(date, localTime(due, tz), due?.timezone ?? null, lang, due);
export const hasTime = (due: Due | null | undefined): boolean => !!due && due.date.length > 10;

const daysUntil = (from: string, weekday: number) => ((weekday - isoWeekday(from) + 7) % 7);
export function dateShortcuts(ctx: NowContext) {
  const today = ctx.now.slice(0, 10);
  const weekend = addDays(today, daysUntil(today, ctx.weekend));
  return {
    today, tomorrow: addDays(today, 1),
    weekend: weekend === today ? addDays(today, 7) : weekend,
    next_week: addDays(today, daysUntil(today, ctx.next_week) || 7),
    next_month: addMonths(today, 1),
  };
}

export type RepeatUnit = 'day' | 'workday' | 'week' | 'month' | 'year';
export interface Repeat { n: number; unit: RepeatUnit; weekdays: number[]; from_completion: boolean; until: string | null }
const UNITS: Record<Lang, Record<RepeatUnit, [one: string, many: string]>> = {
  en: { day: ['every day', 'days'], workday: ['every workday', 'workdays'], week: ['every week', 'weeks'], month: ['every month', 'months'], year: ['every year', 'years'] },
  de: { day: ['jeden Tag', 'Tage'], workday: ['jeden Werktag', 'Werktage'], week: ['jede Woche', 'Wochen'], month: ['jeden Monat', 'Monate'], year: ['jedes Jahr', 'Jahre'] },
};
const WEEKDAYS: Record<Lang, string[]> = { en: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], de: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] };

/** The rule as text in the grammar of the date parser, which is what gets stored. */
export function repeatText(r: Repeat, lang: Lang, time: string | null = null): string {
  const all = lang === 'de' ? 'alle' : 'every';
  const [one, many] = UNITS[lang][r.unit];
  const days = r.unit === 'week' && r.n === 1 && r.weekdays.length
    ? `${lang === 'de' ? 'jeden' : 'every'} ${[...r.weekdays].sort().map((d) => WEEKDAYS[lang][d - 1]).join(', ')}` : null;
  let text = days ?? (r.n === 1 ? one : `${all} ${r.n} ${many}`);
  if (r.from_completion) text = text.replace(' ', '! ');
  if (time) text += lang === 'de' ? ` um ${time}` : ` at ${time}`;
  if (r.until) text += lang === 'de' ? ` bis ${r.until}` : ` until ${r.until}`;
  return text;
}
/** First occurrence of the rule from `start` on, keeping a fixed time zone. */
export function startRule(rule: string, start: string, timezone: string | null, lang: Lang, ctx: NowContext): Due | null {
  const until = /^(.*?)( (?:until|bis) \d{4}-\d\d-\d\d)?$/.exec(rule)!;
  const due = parseDate(`${until[1]} ${lang === 'de' ? 'ab' : 'starting'} ${start}${until[2] ?? ''}`, lang, ctx);
  if (!due) return null;
  const { date, time } = dueLocal(due, ctx.tz);
  return makeDue(date, time, timezone, lang, { ...due, string: rule });
}

// ---------- editor ----------
export interface TaskFields extends DateValue {
  deadline: Task['deadline']; priority: Priority; labels: string[]; project: ProjectValue; assignee_id: ID | null; reminders: ReminderValue[];
}
export interface ParseEnv { store: Store; user_id: ID; users: UserPublic[]; ctx: NowContext; lang: Lang; smart_date: boolean }
export interface Interpreted extends TaskFields { content: string; typed_description: string; tokens: QuickAddToken[] }

export function membersOf(store: Store, project_id: ID, users: UserPublic[]): UserPublic[] {
  return store.list('project_member', { project_id }).flatMap((m) => users.find((u) => u.id === m.user_id && !u.is_deleted) ?? []);
}
/** People a task of the project can be assigned to; empty in projects of a single person. */
export function assignees(store: Store, project_id: ID, users: UserPublic[]): UserPublic[] {
  const list = membersOf(store, project_id, users);
  return list.length > 1 || store.get('project', project_id)?.workspace_id ? list : [];
}
/** Members of the team who are not in the project yet. Guests only belong to their own projects. */
export function teammates(store: Store, project_id: ID, users: UserPublic[]): UserPublic[] {
  const workspace_id = store.get('project', project_id)?.workspace_id;
  if (!workspace_id) return [];
  const mates = new Set(store.list('workspace_member', { workspace_id }).filter((m) => m.role !== 'guest').map((m) => m.user_id));
  return users.filter((u) => mates.has(u.id) && !u.is_deleted && !store.get('project_member', `${project_id}:${u.id}`));
}
/** Projects the user can add tasks to. */
export function openProjects(store: Store, user_id: ID): Project[] {
  return store.list('project', {}).filter((p) => {
    const role = projectRole(store, p.id, user_id);
    return role && can(role, 'add_task') && !p.is_archived && !store.get('project_pref', `${p.id}:${user_id}`)?.is_archived;
  });
}

/** What will be saved: typed tokens win over attributes set with buttons, those win over the defaults of the view. */
export function interpret(text: string, ignored: string[], set: Partial<TaskFields>, defaults: TaskFields, env: ParseEnv): Interpreted {
  const { store, user_id, users, ctx, lang, smart_date } = env;
  const base = { ...defaults, ...set };
  const projects = openProjects(store, user_id);
  const parse = (project_id: ID) => parseQuickAdd(text, {
    lang, ctx, smart_date, ignored, projects, sections: store.list('section', { is_archived: false }), labels: store.list('label', { user_id }),
    users: assignees(store, project_id, users), default_project_id: project_id,
  });
  let q = parse(base.project.project_id);
  if (q.project && q.project !== base.project.project_id) q = parse(q.project); // other people, other sections
  const project_id = q.project ?? base.project.project_id;
  const due = q.due !== undefined ? q.due : base.due;
  const assignee_id = q.assignee ?? base.assignee_id;
  // The parser does not know a time that was set with a button and turns "30 min before" into "+30 min" from now.
  const typed = q.reminders.map((r) => {
    const minutes = q.due === undefined && hasTime(due) && /^\+(\d+) min$/.exec(r.due?.string ?? '');
    return minutes ? reminderDraft({ type: 'relative', minute_offset: +minutes[1]!, is_urgent: r.is_urgent }) : r;
  });
  return {
    content: q.content, typed_description: q.description, tokens: q.tokens,
    due, duration: q.duration ?? base.duration, deadline: q.deadline ?? base.deadline, priority: q.priority ?? base.priority,
    labels: [...new Set([...base.labels, ...q.labels])],
    project: { project_id, section_id: q.section ?? (project_id === base.project.project_id ? base.project.section_id : null) },
    assignee_id: assignee_id && assignees(store, project_id, users).some((u) => u.id === assignee_id) ? assignee_id : null,
    reminders: [...base.reminders, ...typed].filter((r: ReminderValue) => r.id || r.type !== 'relative' || hasTime(due)),
  };
}

/** Cuts tokens out of the text, for example because their value was replaced with a button. */
export function withoutTokens(text: string, tokens: QuickAddToken[], ...kinds: QuickAddTokenKind[]): string {
  for (const x of tokens.filter((k) => kinds.includes(k.kind)).toReversed()) {
    const before = text.slice(0, x.start).trimEnd(), after = text.slice(x.end).trimStart();
    text = before + (before && after ? ' ' : '') + after;
  }
  return text;
}

/** Lines of a pasted list without bullets, numbers and tick boxes. */
export const splitLines = (text: string): string[] =>
  text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:(?:[-*•–+]|\d{1,3}[.)])\s+)?(?:\[[ xX]?\]\s+)?/, '').trim()).filter(Boolean);

// ---------- autocomplete ----------
export type TriggerKind = 'emoji' | 'project' | 'section' | 'label' | 'assignee' | 'deadline' | 'reminder';
export interface Trigger { kind: TriggerKind; start: number; query: string }
const TRIGGERS: Record<string, TriggerKind> = { '#': 'project', '＃': 'project', '/': 'section', '@': 'label', '%': 'label', '+': 'assignee', '＋': 'assignee', '{': 'deadline', '!': 'reminder' };
/** The word with a symbol that is being typed in front of the caret. */
export function triggerAt(text: string, caret: number): Trigger | null {
  const m = /(?:^|\s)([#＃/@%+＋!{])((?![\s/!])[^\n#＃@%{}!]{0,60})?$/u.exec(text.slice(0, caret));
  if (!m) return null;
  const query = m[2] ?? '';
  const start = caret - query.length - 1;
  if (m[1] === '%' && /\d\s*$/.test(text.slice(0, start))) return null; // "100 %"
  return { kind: TRIGGERS[m[1]!]!, start, query };
}
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
/** ":smi" in front of the caret. Two characters at least, so that ":" and ":)" stay what they are. */
export function emojiAt(text: string, caret: number): Trigger | null {
  const query = /(?:^|[\s(*_~]):([\p{L}\p{N}+][\p{L}\p{N}_-]{1,30})$/u.exec(text.slice(0, caret))?.[1];
  return query ? { kind: 'emoji', start: caret - query.length - 1, query } : null;
}
/** Names that contain the query, best match first. */
export function search<T>(items: T[], query: string, name: (item: T) => string): T[] {
  const q = fold(query.trim());
  if (!q) return items;
  const rank = (item: T) => { const n = fold(name(item)); return n === q ? 0 : n.startsWith(q) ? 1 : n.includes(` ${q}`) ? 2 : n.includes(q) ? 3 : 4; };
  return items.map((item) => ({ item, r: rank(item) })).filter((x) => x.r < 4).sort((a, b) => a.r - b.r).map((x) => x.item);
}

// ---------- saving ----------
/** Commands for labels that nobody uses yet. */
export function newLabels(store: Store, user_id: ID, names: string[]): CommandInput[] {
  if (!names.length) return [];
  const known = new Set(store.list('label', { user_id }).map((l) => l.name));
  const missing = [...new Set(names)].filter((n) => !known.has(n));
  if (!missing.length) return [];
  const shared = new Set(store.list('task', {}).flatMap((x) => x.labels));
  return missing.filter((n) => !shared.has(n)).map((name) => ({ type: 'label_add', args: { id: crypto.randomUUID(), name } }));
}
function reminderArgs(r: ReminderValue): Record<string, unknown> {
  return {
    type: r.type, ...(r.type === 'relative' ? { minute_offset: r.minute_offset } : r.type === 'absolute' ? { due: r.due } : { location: r.location }),
    ...(r.type !== 'location' && { is_urgent: r.is_urgent }), ...(r.user_id && { user_id: r.user_id }),
  };
}
/** Commands that turn the reminders `before` of a task into `after`. */
export function reminderCommands(task_id: ID, before: ReminderValue[], after: ReminderValue[]): CommandInput[] {
  const kept = new Set(after.map((r) => r.id));
  return [
    ...before.filter((r) => r.id && !kept.has(r.id)).map((r) => ({ type: 'reminder_delete', args: { id: r.id } })),
    ...after.filter((r) => !r.id).map((r) => ({ type: 'reminder_add', args: { id: crypto.randomUUID(), task_id, ...reminderArgs(r) } })),
  ];
}
export const reminderDraft = (r: Partial<ReminderDraft>): ReminderDraft =>
  ({ type: 'absolute', minute_offset: null, due: null, is_auto: false, is_urgent: false, location: null, ...r });

/** Where a new task goes, and commands for its neighbours if two of them had the same key. */
function placeOf(id: ID, project: ProjectValue, parent_id: ID | null, position: TaskPosition | undefined, store: Store) {
  const ref = position && position !== 'top' ? store.get('task', 'before' in position ? position.before : position.after) : undefined;
  const near = ref && ref.project_id === project.project_id && !ref.checked ? ref : undefined;
  const place = near ? { project_id: near.project_id, section_id: near.section_id, parent_id: near.parent_id } : { ...project, parent_id };
  if (!near && position !== 'top') return { place, more: [] };
  const siblings = store.list('task', { ...place, checked: false }).sort(byOrder);
  const index = near ? siblings.findIndex((s) => s.id === near.id) + ('after' in (position as object) ? 1 : 0) : 0;
  siblings.splice(index, 0, { id, order_key: '' } as Task);
  const keys = placeKeys(siblings, id);
  return { place: { ...place, order_key: keys.find((k) => k.id === id)!.order_key }, more: keys.filter((k) => k.id !== id) };
}

export function addCommands(id: ID, task: Omit<Interpreted, 'tokens' | 'typed_description'>, description: string, target: { parent_id?: ID | null; position?: TaskPosition }, store: Store, user_id: ID): CommandInput[] {
  const parent = target.parent_id ? store.get('task', target.parent_id) : undefined;
  const { place, more } = placeOf(id, task.project, parent && !parent.checked && parent.project_id === task.project.project_id ? parent.id : null, target.position, store);
  // The parent decides the section.
  const { section_id, ...rest } = place;
  const where = rest.parent_id ? { ...rest } : { ...rest, section_id };
  return [
    ...newLabels(store, user_id, task.labels),
    ...(more.length ? [{ type: 'task_reorder', args: { items: more } }] : []),
    {
      type: 'task_add', args: {
        id, ...where, content: task.content, description, priority: task.priority, labels: task.labels, due: task.due, deadline: task.deadline,
        duration: task.duration, ...(task.assignee_id && { assignee_id: task.assignee_id }),
      },
    },
    ...reminderCommands(id, [], task.reminders),
  ];
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Only what differs, so that parallel changes of other people survive. */
export function updateCommands(before: Task, reminders: ReminderValue[], next: Interpreted, description: string, store: Store, user_id: ID): CommandInput[] {
  const patch: Record<string, unknown> = {};
  const values = { content: next.content, description, priority: next.priority, labels: next.labels, due: next.due, deadline: next.deadline, duration: next.duration, assignee_id: next.assignee_id };
  for (const [k, v] of Object.entries(values)) if (!same(v, before[k as keyof Task])) patch[k] = v;
  const { project_id, section_id } = next.project;
  const moved = project_id !== before.project_id || section_id !== before.section_id;
  return [
    ...newLabels(store, user_id, next.labels.filter((l) => !before.labels.includes(l))),
    ...(moved ? [{ type: 'task_move', args: { id: before.id, ...(section_id ? { section_id } : { project_id }) } }] : []),
    ...(Object.keys(patch).length ? [{ type: 'task_update', args: { id: before.id, ...patch } }] : []),
    ...reminderCommands(before.id, reminders, next.reminders),
  ];
}

export function fullDefaults(d: TaskDefaults, inbox_id: ID): TaskFields {
  return {
    due: d.due ?? null, duration: d.duration ?? null, deadline: d.deadline ?? null, priority: d.priority ?? 4, labels: d.labels ?? [],
    project: { project_id: d.project_id ?? inbox_id, section_id: d.section_id ?? null }, assignee_id: d.assignee_id ?? null, reminders: [],
  };
}

/** Comments added at once have the same time, so their ids decide the order. */
export const sortedIds = (n: number): ID[] => Array.from({ length: n }, () => crypto.randomUUID() as ID).sort();

/** Who is told about a new comment: the same people as last time, at the beginning those the task belongs to. */
export function defaultRecipients(comments: { author_id: ID; notify_user_ids: ID[] }[], task: Pick<Task, 'created_by_id' | 'assignee_id' | 'assigned_by_id'> | undefined, members: ID[], me: ID): ID[] {
  const last = comments.at(-1);
  const ids = last ? [...last.notify_user_ids, last.author_id] : task ? [task.created_by_id, task.assignee_id, task.assigned_by_id] : [];
  return [...new Set(ids)].filter((id): id is ID => !!id && id !== me && members.includes(id));
}

/** "52.52, 13.405", as copied from any map. */
export function parseCoordinates(text: string): { lat: number; lng: number } | null {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text);
  const [lat, lng] = [Number(m?.[1]), Number(m?.[2])];
  return m && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
export const MAX_CONTENT = LIMITS.task_content;
