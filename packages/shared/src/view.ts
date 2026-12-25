import { addMonths, toLocal } from './dates.ts';
import { baseViewOptions } from './engine/defaults.ts';
import { FilterError, activeTest, compileNode, effectiveDate, hasDateQuery, localWhen, parseFilter, type FilterEnv, type TaskTest } from './filter.ts';
import type { ID, SortBy, Task, ViewOptions, GroupBy } from './types.ts';

const EPOCH = '1970-01-01T00:00:00.000Z';

export function defaultViewOptions(view: string, user_id: ID): ViewOptions {
  return {
    ...baseViewOptions(view), id: `${view}:${user_id}`, user_id, created_at: EPOCH, updated_at: EPOCH,
    project_id: view.startsWith('project:') ? view.slice(8) : null,
  };
}

/** Open tasks for me or nobody whose date (or deadline, if undated) is not after `last`; overdue ones included. */
function dayTasks(tasks: Task[], env: FilterEnv, last: string): Task[] {
  const active = activeTest(env);
  return tasks.filter((t) => {
    if ((t.assignee_id !== null && t.assignee_id !== env.user_id) || !active(t)) return false;
    const date = effectiveDate(t, env.ctx.tz);
    return date !== null && date.slice(0, 10) <= last;
  });
}
export const todayTasks = (tasks: Task[], env: FilterEnv) => dayTasks(tasks, env, env.ctx.now.slice(0, 10));
export const upcomingTasks = (tasks: Task[], env: FilterEnv) => dayTasks(tasks, env, addMonths(env.ctx.now.slice(0, 10), 24));

/** Sorts after every date, name and order key. */
const LAST = '\uFFFF';
const collator = new Intl.Collator(['de', 'en'], { sensitivity: 'base', numeric: true });
const byText = (a: string, b: string) => (a === b ? 0 : a === LAST ? 1 : b === LAST ? -1 : collator.compare(a, b));
const byCode = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type Criterion = Exclude<SortBy, 'manual' | 'smart'> | 'effective_date' | 'day_order' | 'project_order';
const SMART: Criterion[] = ['effective_date', 'priority', 'deadline', 'day_order', 'added_date'];
const LABEL: Criterion[] = ['priority', 'due_date', 'deadline', 'project_order'];

export interface Group { key: string; title: string; tasks: Task[] }

/**
 * Applies filter, sorting and grouping of a view.
 * - Ungrouped: one group with key ''. Today and Upcoming are always split into 'overdue' and days.
 *   Projects come back as one list ordered by section; the caller splits it by section_id and parent_id.
 * - Keys: 'overdue' | date | '' (date groups), '1'-'4' (priority), id | '' (assignee, project, workspace), name | '' (label).
 *   '' = none and comes last (personal workspace: first). `title` is the name of the object, or the key: the UI translates it.
 * - A task with several labels is in the group of each label. Completed tasks are at the end of each group.
 */
export function arrange(tasks: Task[], options: ViewOptions, env: FilterEnv): Group[] {
  const { store, user_id, ctx } = env;
  const { view, group_by, sort_by } = options;
  const day_view = view === 'today' || view === 'upcoming';
  const users = new Map(env.users.map((u) => [u.id, u.name]));
  const projectRank = lazy(() => projectRanks(env));

  // ----- sorting -----
  const timedFirst = (when: string | null | undefined) => (!when ? LAST : when.length === 10 ? when + 'U' : when); // 'T' < 'U'
  const workspaceOf = (t: Task) => store.get('project', t.project_id)?.workspace_id ?? '';
  const read: Record<Criterion, (t: Task) => string> = {
    alphabetically: (t) => t.content.replace(/^\* /, ''),
    assignee: (t) => (t.assignee_id ? users.get(t.assignee_id) ?? '' : LAST),
    added_date: (t) => t.created_at,
    due_date: (t) => timedFirst(t.due && localWhen(t.due, ctx.tz)),
    effective_date: (t) => timedFirst(effectiveDate(t, ctx.tz)),
    deadline: (t) => t.deadline?.date ?? LAST,
    label: (t) => (t.labels.length ? [...t.labels].sort(byText).join(' ') : LAST),
    priority: (t) => String(t.priority),
    project: (t) => projectRank().get(t.project_id) ?? LAST,
    workspace: (t) => (workspaceOf(t) ? store.get('workspace', workspaceOf(t))?.name ?? '' : ''),
    day_order: (t) => store.get('day_order', `${t.id}:${user_id}`)?.order_key ?? LAST,
    project_order: (t) => `${projectRank().get(t.project_id) ?? LAST}\t${taskPath(t, env)}`,
  };
  const textual = new Set<Criterion>(['alphabetically', 'assignee', 'label', 'workspace']);

  const defaults: Criterion[] = view.startsWith('project:') ? ['project_order']
    : day_view || (view.startsWith('filter:') && filterHasDate(view.slice(7), env)) ? SMART : LABEL;
  const criteria: Criterion[] = sort_by === 'manual' && day_view ? ['day_order', ...SMART]
    : sort_by === 'smart' && view.startsWith('project:') ? ['effective_date', 'priority', 'deadline', 'project_order']
    : sort_by === 'manual' || sort_by === 'smart' ? defaults
    : [sort_by, ...defaults];
  const flip = options.sort_dir === 'desc' && sort_by !== 'manual' && sort_by !== 'smart' ? -1 : 1;

  const visible = tasks.filter(optionTest(options, env));
  const values = new Map(visible.map((t) => [t, criteria.map((c) => read[c](t))]));
  visible.sort((a, b) => {
    if (a.checked !== b.checked) return a.checked ? 1 : -1;
    const [x, y] = [values.get(a)!, values.get(b)!];
    for (let i = 0; i < criteria.length; i++) {
      const order = (textual.has(criteria[i]!) ? byText : byCode)(x[i]!, y[i]!);
      if (order) return i === 0 ? order * flip : order;
    }
    return byCode(a.created_at, b.created_at) || byCode(a.id, b.id);
  });

  // ----- grouping -----
  const today = ctx.now.slice(0, 10);
  const dayKey = (when: string | null | undefined, checked: boolean) =>
    !when ? '' : when.slice(0, 10) < today && !checked ? 'overdue' : when.slice(0, 10);
  const grouping: GroupBy = group_by === 'none' && day_view ? 'due_date' : group_by;
  const keys = (t: Task): string[] => {
    switch (grouping) {
      case 'none': return [''];
      case 'assignee': return [t.assignee_id ?? ''];
      case 'added_date': return [toLocal(t.created_at, ctx.tz).slice(0, 10)];
      case 'due_date': return [dayKey(day_view ? effectiveDate(t, ctx.tz) : t.due && localWhen(t.due, ctx.tz), t.checked)];
      case 'deadline': return [dayKey(t.deadline?.date, t.checked)];
      case 'label': return t.labels.length ? t.labels : [''];
      case 'priority': return [String(t.priority)];
      case 'project': return [t.project_id];
      case 'workspace': return [workspaceOf(t)];
    }
  };
  const groups = new Map<string, Group>();
  for (const t of visible) {
    for (const key of keys(t)) {
      let group = groups.get(key);
      if (!group) groups.set(key, (group = { key, title: key, tasks: [] }));
      group.tasks.push(t);
    }
  }
  if (grouping === 'none') return groups.size ? [...groups.values()] : [{ key: '', title: '', tasks: [] }];

  const label_order = lazy(() => new Map(store.list('label', { user_id }).map((l) => [l.name, l.order_key])));
  const rank = (g: Group): string => {
    if (g.key === '') return grouping === 'workspace' ? '' : LAST;
    if (g.key === 'overdue') return '';
    if (grouping === 'project') return projectRank().get(g.key) ?? LAST;
    if (grouping === 'label') return label_order().get(g.key) ?? '~'; // shared labels after the personal ones
    return grouping === 'assignee' || grouping === 'workspace' ? '~' : g.key;
  };
  for (const g of groups.values()) {
    if (!g.key) continue;
    if (grouping === 'assignee') g.title = users.get(g.key) ?? '';
    if (grouping === 'project') g.title = store.get('project', g.key)?.name ?? '';
    if (grouping === 'workspace') g.title = store.get('workspace', g.key)?.name ?? '';
  }
  return [...groups.values()].sort((a, b) =>
    (grouping === 'added_date' ? -1 : 1) * byCode(rank(a), rank(b)) || byText(a.title, b.title) || byCode(a.key, b.key));
}

function lazy<T>(compute: () => T): () => T {
  let value: T | undefined;
  return () => (value ??= compute());
}

/** Options of the Display menu. In `assignee`, null means nobody; inside a list '' does ("me and unassigned"). */
function optionTest({ filter, show_completed }: ViewOptions, env: FilterEnv): TaskTest {
  const tests: TaskTest[] = show_completed ? [] : [(t) => !t.checked];
  const { assignee, priority, label, workspace } = filter;
  if (assignee === null) tests.push((t) => !t.assignee_id);
  else if (assignee?.length) tests.push((t) => assignee.includes(t.assignee_id ?? ''));
  if (priority?.length) tests.push((t) => priority.includes(t.priority));
  if (label?.length) tests.push((t) => t.labels.some((l) => label.includes(l)));
  if (workspace?.length) tests.push((t) => workspace.includes(env.store.get('project', t.project_id)?.workspace_id ?? ''));
  if (filter.due) tests.push(dateOption('date', filter.due, env));
  if (filter.deadline) tests.push(dateOption('deadline', filter.deadline, env));
  return (t) => tests.every((test) => test(t));
}

/** `value` is a date expression ("today", "next 7 days", "overdue") or a whole query ("no date"). */
function dateOption(field: 'date' | 'deadline', value: string, env: FilterEnv): TaskTest {
  let lists;
  try {
    lists = parseFilter(`${field}: ${value}`, 'en');
  } catch (e) {
    if (!(e instanceof FilterError)) throw e;
    lists = parseFilter(value, 'en');
  }
  return compileNode({ type: 'or', items: lists.map((l) => l.node) }, env);
}

function filterHasDate(id: ID, { store }: FilterEnv): boolean {
  const filter = store.get('filter', id);
  try {
    return !!filter && parseFilter(filter.query, filter.lang).some((l) => hasDateQuery(l.node));
  } catch {
    return false; // the view itself shows the error of an invalid query
  }
}

/** Order of the sidebar: Inbox, personal projects as a tree, then the workspaces by name. */
function projectRanks({ store, user_id }: FilterEnv): Map<ID, string> {
  const ids = store.list('project_member', { user_id }).map((m) => m.project_id);
  const pathOf = (id: ID, depth = 0): string => {
    const project = store.get('project', id);
    const pref = store.get('project_pref', `${id}:${user_id}`);
    if (!project) return LAST;
    if (project.is_inbox && project.owner_id === user_id) return '0';
    const order = project.workspace_id ? project.order_key : (pref?.order_key ?? project.order_key);
    const folder = project.folder_id ? store.get('folder', project.folder_id)?.order_key ?? '' : '';
    const parent = pref?.parent_id && depth < 10 ? pathOf(pref.parent_id, depth + 1)
      : project.workspace_id ? `2 ${store.get('workspace', project.workspace_id)?.name.toLowerCase() ?? ''} ${project.workspace_id} ${folder}` : '1';
    return `${parent} ${order} ${id}`;
  };
  return new Map(ids.map((id) => [id, pathOf(id)]));
}

/** Position inside the project: section, then the order keys from the top task down. ' ' and '/' sort before all key characters. */
function taskPath(task: Task, { store }: FilterEnv): string {
  const section = task.section_id ? store.get('section', task.section_id) : undefined;
  let path = `${task.order_key} ${task.id}`;
  let parent = task.parent_id;
  for (let depth = 0; parent && depth < 10; depth++) {
    const above = store.get('task', parent);
    if (!above) break;
    path = `${above.order_key} ${above.id} ${path}`;
    parent = above.parent_id;
  }
  return `${section ? `${section.order_key} ${section.id}` : ''}/${path}`;
}
