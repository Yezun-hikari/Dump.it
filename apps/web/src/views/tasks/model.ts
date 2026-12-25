import {
  addDays, addMonths, arrange, keyBetween, LIMITS,
  type Completion, type FilterEnv, type ID, type Lang, type NowContext, type Priority, type Section, type Store, type Task, type ViewOptions,
} from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import type { CommandInput } from '../../lib/hooks.ts';
import { byOrder } from '../../lib/order.ts';
import { onDate } from '../task/logic.ts';
import type { TaskDefaults, TaskPosition } from '../task/types.ts';
import type { TaskContext } from './context.ts';

/** `occurrence_of`: a finished occurrence of a recurring task, made from its completion. It can only be looked at. */
export type ViewTask = Task & { occurrence_of?: ID };
export interface TaskGroup { title: string; tasks: ViewTask[] }

/** Heading with tasks: a block of the list and table, a column of the board. */
export interface Block {
  key: string;
  kind: 'plain' | 'list' | 'section' | 'overdue' | 'day' | 'group' | 'completed';
  title: string;
  list?: string; // name of the surrounding list when a view has several
  value: string; // key of the group: date, priority, id ...
  section?: Section;
  tasks: ViewTask[];
  defaults: TaskDefaults | null; // attributes of tasks added here; null = nothing can be added
}

export const isDayView = (view: string) => view === 'today' || view === 'upcoming';
/** Project with sections, indents and order; any grouping makes a flat list out of it. */
export const isTree = (o: ViewOptions, c: TaskContext) => !!c.project_id && o.group_by === 'none';
export const isManual = (o: ViewOptions, c: TaskContext) => isTree(o, c) && o.sort_by === 'manual';

export function dayTitle(date: string, ctx: NowContext, lang: Lang): string {
  const n = Math.round((Date.parse(date) - Date.parse(ctx.now.slice(0, 10))) / 864e5);
  const locale = lang === 'de' ? 'de-DE' : ctx.date_format === 'MDY' ? 'en-US' : 'en-GB';
  const format = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...o }).format(new Date(`${date}T00:00:00Z`));
  const near = n === 0 ? t('tasks.today') : n === 1 ? t('tasks.tomorrow') : n === -1 ? t('tasks.yesterday') : null;
  return [format({ day: 'numeric', month: 'short', ...(date.slice(0, 4) !== ctx.now.slice(0, 4) && { year: 'numeric' }) }), near, format({ weekday: 'long' })].filter(Boolean).join(' · ');
}

function groupTitle(options: ViewOptions, key: string, title: string, env: FilterEnv, lang: Lang): string {
  if (key === 'overdue') return t('tasks.overdue');
  switch (options.group_by) {
    case 'priority': return t(`tasks.priority_${key as '1'}`);
    case 'assignee': return key ? title || t('tasks.unknown_person') : t('tasks.unassigned');
    case 'label': return key || t('tasks.no_labels');
    case 'workspace': return key ? title : t('shell.my_projects');
    case 'project': return env.store.get('project', key)?.is_inbox ? t('views.inbox') : title;
    default: return key ? dayTitle(key, env.ctx, lang) : t(options.group_by === 'deadline' ? 'tasks.no_deadline' : 'tasks.no_date');
  }
}

/** Attributes that make a new task appear in this view. */
export function viewDefaults(context: TaskContext, env: FilterEnv, lang: Lang): TaskDefaults {
  if (context.project_id) return { project_id: context.project_id };
  if (context.view.startsWith('label:')) return { labels: [context.view.slice(6)] };
  if (isDayView(context.view)) return { due: onDate(null, env.ctx.now.slice(0, 10), lang, env.ctx.tz) };
  return {};
}
/** Attributes that make a task belong to a group. */
export function groupDefaults(options: ViewOptions, key: string, env: FilterEnv, lang: Lang): TaskDefaults {
  if (key === 'overdue') return {};
  const by = options.group_by === 'none' && isDayView(options.view) ? 'due_date' : options.group_by;
  switch (by) {
    case 'due_date': return { due: key ? onDate(null, key, lang, env.ctx.tz) : null };
    case 'deadline': return { deadline: key ? { date: key, lang } : null };
    case 'priority': return { priority: Number(key) as Priority };
    case 'label': return key ? { labels: [key] } : {};
    case 'assignee': return { assignee_id: key || null };
    case 'project': return { project_id: key };
    default: return {};
  }
}

const filtered = (o: ViewOptions) => Object.values(o.filter).some((x) => x === null || (x !== undefined && x.length > 0));

/** Matching sub-tasks of a filtered project stay below their parents. */
function arrangeTree(tasks: Task[], options: ViewOptions, env: FilterEnv): Task[] {
  const found = arrange(tasks, options, env)[0]!.tasks;
  if (!filtered(options)) return found;
  const known = new Map(tasks.map((x) => [x.id, x]));
  const keep = new Set<ID>();
  for (const x of found) for (let up: Task | undefined = x; up && !keep.has(up.id); up = up.parent_id ? known.get(up.parent_id) : undefined) keep.add(up.id);
  return arrange(tasks, { ...options, filter: {} }, env)[0]!.tasks.filter((x) => keep.has(x.id));
}

export function buildBlocks(lists: TaskGroup[], options: ViewOptions, context: TaskContext, env: FilterEnv, lang: Lang, completed: ViewTask[] = []): Block[] {
  const { view } = options;
  const today = env.ctx.now.slice(0, 10);
  const base = viewDefaults(context, env, lang);
  const several = lists.length > 1;
  const blocks = lists.flatMap(({ title, tasks }, n): Block[] => {
    const key = (k: string) => `${n}:${k}`;
    if (isTree(options, context)) {
      const bySection = new Map<string, Task[]>();
      const add = (id: string, x: Task) => { const list = bySection.get(id); if (list) list.push(x); else bySection.set(id, [x]); };
      const sections = env.store.list('section', { project_id: context.project_id }).filter((s) => !s.is_archived || options.show_completed)
        .sort((a, b) => Number(a.is_archived) - Number(b.is_archived) || byOrder(a, b));
      const known = new Set(sections.map((s) => s.id));
      for (const x of arrangeTree(tasks, options, env)) add(x.section_id && known.has(x.section_id) ? x.section_id : '', x);
      return [
        { key: key(''), kind: 'plain', title: t('tasks.no_section'), value: '', tasks: bySection.get('') ?? [], defaults: { ...base, section_id: null } },
        ...sections.map((s): Block => ({
          key: key(s.id), kind: 'section', title: s.name, value: s.id, section: s, tasks: bySection.get(s.id) ?? [],
          defaults: s.is_archived ? null : { ...base, section_id: s.id },
        })),
      ];
    }
    const groups = arrange(tasks, options, env);
    if (options.group_by === 'none' && !isDayView(view)) {
      return [{ key: key(''), kind: several ? 'list' : 'plain', title: title || t('tasks.list'), value: '', tasks: groups[0]!.tasks, defaults: base }];
    }
    const by_day = isDayView(view) && options.group_by === 'none';
    if (by_day) {
      const days = view === 'today' ? [today] : daysBetween(today, addMonths(today, 24));
      const known = new Map(groups.map((g) => [g.key, g]));
      const first = known.get('overdue');
      groups.splice(0, groups.length, ...(first ? [first] : []), ...days.map((d) => known.get(d) ?? { key: d, title: d, tasks: [] }));
    }
    return groups.map((g): Block => ({
      key: key(g.key), kind: g.key === 'overdue' ? 'overdue' : by_day ? 'day' : 'group', value: g.key, tasks: g.tasks,
      title: groupTitle(options, g.key, g.title, env, lang), ...(several && { list: title }),
      defaults: g.key === 'overdue' || options.group_by === 'added_date' || options.group_by === 'workspace' ? null : { ...base, ...groupDefaults(options, g.key, env, lang) },
    }));
  });
  if (completed.length) blocks.push({ key: 'completed', kind: 'completed', title: t('tasks.completed_today'), value: '', tasks: completed, defaults: null });
  return blocks;
}
function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);
  return days;
}

/** Finished tasks and finished occurrences of recurring ones, the newest first. */
export function completedRows(done: Task[], occurrences: { completion: Completion; task: Task }[]): ViewTask[] {
  return [...done, ...occurrences.map(({ completion: c, task }): ViewTask => (
    { ...task, id: c.id, occurrence_of: task.id, content: c.content, priority: c.priority, due: c.due, checked: true, completed_at: c.completed_at }
  ))].sort((a, b) => (a.completed_at! < b.completed_at! ? 1 : -1));
}

/** Tasks that can be ticked; "* " marks headings. */
export const countShown = (tasks: Task[]) => tasks.filter((x) => !x.checked && !x.content.startsWith('* ')).length;

// ---------- rows ----------
export type Editor = { block: string; position?: TaskPosition; parent_id?: ID | null; defaults: TaskDefaults } | { task_id: ID; key: string };
export type SectionEditor = { after: ID | null } | { id: ID };
interface Base { key: string; block: Block }
export interface TaskRow extends Base { type: 'task'; task: ViewTask; depth: number; open: boolean | null; count: number } // open null = no sub-tasks
export type Row = TaskRow
  | (Base & { type: 'list' | 'block' | 'add' | 'tomorrow' | 'more' })
  | (Base & { type: 'editor'; depth: number; editor: Editor })
  | (Base & { type: 'section_add' | 'section_editor' });

export interface RowOptions {
  tree: boolean;
  children: Map<ID, Task[]>; // open sub-tasks of all tasks, for flat views
  isOpen(task: ViewTask): boolean;
  isBlockOpen(block: Block): boolean;
  editor: Editor | null;
  sectionEditor: SectionEditor | null;
  headers: boolean | 'all'; // 'all' = also without a name, for the columns of the board
  add: boolean;
  sections: boolean; // sections can be added
  tomorrow?: boolean;
  more?: boolean; // button that loads more completed tasks
}

export function childMap(tasks: Task[]): Map<ID, Task[]> {
  const map = new Map<ID, Task[]>();
  for (const x of tasks) {
    if (!x.parent_id) continue;
    const list = map.get(x.parent_id);
    if (list) list.push(x);
    else map.set(x.parent_id, [x]);
  }
  return map;
}

export function buildRows(blocks: Block[], o: RowOptions): Row[] {
  const rows: Row[] = [];
  const editor = o.editor;
  const adding = editor && 'block' in editor ? editor : null;
  let list: string | undefined;
  for (const block of blocks) {
    const base = { block };
    if (o.headers && block.list !== undefined && block.list !== list) rows.push({ ...base, type: 'list', key: `${block.key}|list` });
    list = block.list;
    if (o.headers && block.section && o.sectionEditor && 'id' in o.sectionEditor && o.sectionEditor.id === block.section.id) rows.push({ ...base, type: 'section_editor', key: `${block.key}|edit` });
    else if (o.headers === 'all' || (o.headers && block.kind !== 'plain')) rows.push({ ...base, type: 'block', key: block.key });
    const mine = adding?.block === block.key ? adding : null;
    const write = (key: string, depth: number) => rows.push({ ...base, type: 'editor', key: `${block.key}|new|${key}`, depth, editor: mine! });
    let written = false;
    if (o.isBlockOpen(block)) {
      const children = o.tree ? childMap(block.tasks) : o.children;
      const present = o.tree ? new Set(block.tasks.map((x) => x.id)) : null;
      const walk = (tasks: ViewTask[], depth: number, path: string) => {
        for (const task of tasks) {
          const below = depth < 10 ? children.get(task.id) ?? [] : [];
          const key = `${path}/${task.id}`;
          const at = mine?.position && typeof mine.position === 'object' ? mine.position : null;
          if (at && 'before' in at && at.before === task.id) { write('at', depth); written = true; }
          if (editor && 'task_id' in editor && editor.task_id === task.id && editor.key === key) rows.push({ ...base, type: 'editor', key: `${key}|edit`, depth, editor });
          else rows.push({ ...base, type: 'task', key, task, depth, open: below.length ? o.isOpen(task) : null, count: below.length });
          if (below.length && o.isOpen(task)) walk(o.tree ? below : below.toSorted(byOrder), depth + 1, key);
          if ((at && 'after' in at && at.after === task.id) || (mine && !at && mine.parent_id === task.id)) {
            write('at', at ? depth : depth + 1);
            written = true;
          }
        }
      };
      if (mine?.position === 'top' && !mine.parent_id) { write('top', 0); written = true; }
      walk(present ? block.tasks.filter((x) => !x.parent_id || !present.has(x.parent_id)) : block.tasks, 0, block.key);
      if (mine && !written) write('end', 0);
      else if (o.add && block.defaults && !mine) rows.push({ ...base, type: 'add', key: `${block.key}|add` });
    }
    const here = block.section?.id ?? null;
    if (o.sections && !block.section?.is_archived) {
      const open = o.sectionEditor && 'after' in o.sectionEditor && o.sectionEditor.after === here;
      rows.push({ ...base, type: open ? 'section_editor' : 'section_add', key: `${block.key}|section` });
    }
  }
  const last = blocks.at(-1);
  if (last && o.more) rows.push({ block: last, type: 'more', key: 'more' });
  if (last && o.tomorrow) rows.push({ block: last, type: 'tomorrow', key: 'tomorrow' });
  return rows;
}

// ---------- drag and drop ----------
export interface Landing { block: Block; depth: number; parent_id: ID | null; before?: ID; after?: ID } // neither = at the end
/**
 * Place for a drop at the row `over`. `moving` = dragged tasks with everything below them, `levels` = height of the
 * dragged subtree, `depth` = wanted indent, which is limited to what the neighbours allow.
 */
export function land(rows: Row[], over: number, side: 'before' | 'after', moving: ReadonlySet<ID>, tree: boolean, depth = 0, levels = 1): Landing | null {
  const target = rows[over];
  if (!target) return null;
  const { block } = target;
  let i = 0;
  const own: TaskRow[] = [];
  rows.forEach((r, n) => {
    if (r.type !== 'task' || r.block !== block || r.task.checked || moving.has(r.task.id) || (!tree && r.depth > 0)) return;
    own.push(r);
    if (n < over || (n === over && side === 'after')) i = own.length;
  });
  if (target.type === 'block') i = 0;
  const above = own[i - 1];
  const below = own[i];
  const max = tree ? Math.max(0, Math.min(above ? above.depth + 1 : 0, LIMITS.max_task_depth + 1 - levels)) : 0;
  const d = Math.max(Math.min(below?.depth ?? 0, max), Math.min(depth, max));
  const result: Landing = { block, depth: d, parent_id: null };
  let parent: TaskRow | undefined;
  for (let j = i - 1; d > 0 && !parent && j >= 0; j--) if (own[j]!.depth === d - 1) parent = own[j];
  result.parent_id = parent?.task.id ?? null;
  if (parent?.open === false) return result; // its sub-tasks are not visible
  for (let j = i - 1; j >= 0 && own[j]!.depth >= d; j--) if (own[j]!.depth === d) return { ...result, after: own[j]!.task.id };
  return below?.depth === d ? { ...result, before: below.task.id } : result;
}

interface Keyed { id: ID; order_key: string }
/** New keys for `moved`, put before or after a sibling or at the end. All get new keys when there is no room between two neighbours. */
export function insertKeys(siblings: Keyed[], moved: ID[], at: { before?: ID; after?: ID }): Keyed[] {
  const rest = siblings.filter((s) => !moved.includes(s.id));
  const anchor = rest.findIndex((s) => s.id === (at.before ?? at.after));
  const i = anchor < 0 ? rest.length : at.before ? anchor : anchor + 1;
  const order = [...rest.slice(0, i).map((s) => s.id), ...moved, ...rest.slice(i).map((s) => s.id)];
  if (order.length === siblings.length && siblings.every((s, n) => s.id === order[n])) return [];
  let low = rest[i - 1]?.order_key ?? null;
  const high = rest[i]?.order_key ?? null;
  if (low !== null && high !== null && low >= high) {
    low = null;
    return order.map((id) => ({ id, order_key: (low = keyBetween(low, null)) }));
  }
  return moved.map((id) => ({ id, order_key: (low = keyBetween(low, high)) }));
}

/** Commands that put tasks at a place of a project, in the given order. Sub-tasks come along. */
export function moveCommands(roots: Task[], to: { project_id: ID; section_id: ID | null; parent_id: ID | null; before?: ID; after?: ID }, store: Store): CommandInput[] {
  const place = { project_id: to.project_id, section_id: to.section_id, parent_id: to.parent_id };
  const keys = insertKeys(store.list('task', { ...place, checked: false }).sort(byOrder), roots.map((x) => x.id), to);
  const here = (x: Task | undefined) => x?.project_id === place.project_id && x.section_id === place.section_id && x.parent_id === place.parent_id;
  const target = to.parent_id ? { parent_id: to.parent_id } : to.section_id ? { section_id: to.section_id } : { project_id: to.project_id };
  const reorder = keys.filter((k) => here(store.get('task', k.id)));
  return [
    ...(reorder.length ? [{ type: 'task_reorder', args: { items: reorder } }] : []),
    ...keys.filter((k) => !reorder.includes(k)).map((k) => ({ type: 'task_move', args: { id: k.id, ...target, order_key: k.order_key } })),
  ];
}

/** Personal order of a day. Tasks without a place get one as soon as somebody orders the day. */
export function dayOrderCommands(tasks: Task[], moved: ID[], at: { before?: ID; after?: ID }, env: FilterEnv): CommandInput[] {
  const keyOf = (id: ID) => env.store.get('day_order', `${id}:${env.user_id}`)?.order_key;
  const siblings = tasks.map(({ id }) => ({ id, order_key: keyOf(id) ?? '' }));
  let items: Keyed[];
  if (siblings.some((s) => !moved.includes(s.id) && !s.order_key)) {
    let last: string | null = null;
    const numbered = siblings.filter((s) => !moved.includes(s.id)).map((s) => ({ id: s.id, order_key: (last = keyBetween(last, null)) }));
    const added = insertKeys(numbered, moved, at);
    items = [...numbered, ...added];
  } else items = insertKeys(siblings, moved, at);
  return items.length ? [{ type: 'task_day_reorder', args: { items } }] : [];
}

/** Commands that give a task the attribute of the group it is dropped on. null = not possible there. */
export function regroup(task: Task, from: Block | undefined, to: Block, options: ViewOptions, env: FilterEnv, lang: Lang): CommandInput[] | null {
  if (to.kind === 'overdue' || to.kind === 'completed' || to.kind === 'list' || to.kind === 'plain') return null;
  const by = options.group_by === 'none' ? 'due_date' : options.group_by;
  const update = (args: object) => [{ type: 'task_update', args: { id: task.id, ...args } }];
  switch (by) {
    case 'due_date': return update({ due: to.value ? onDate(task.due, to.value, lang, env.ctx.tz) : null });
    case 'label': return update({ labels: [...new Set([...task.labels.filter((l) => l !== from?.value), ...(to.value ? [to.value] : [])])] });
    case 'project': return to.value === task.project_id ? [] : [{ type: 'task_move', args: { id: task.id, project_id: to.value } }];
    case 'added_date': case 'workspace': return null;
    default: return update(groupDefaults(options, to.value, env, lang));
  }
}

/** Without tasks that come along with another one anyway. */
export function rootsOf(ids: Iterable<ID>, store: Store): Task[] {
  const all = new Set(ids);
  return [...all].flatMap((id) => store.get('task', id) ?? []).filter((task) => {
    for (let up = task.parent_id; up; up = store.get('task', up)?.parent_id ?? null) if (all.has(up)) return false;
    return true;
  });
}
/** Ids of the tasks and everything below them, and the height of the tallest subtree. */
export function subtree(roots: ID[], children: Map<ID, Task[]>): { ids: Set<ID>; levels: number } {
  const ids = new Set<ID>();
  let levels = 0;
  for (let layer = roots; layer.length && levels < 20; levels++) {
    for (const id of layer) ids.add(id);
    layer = layer.flatMap((id) => (children.get(id) ?? []).map((c) => c.id));
  }
  return { ids, levels };
}
