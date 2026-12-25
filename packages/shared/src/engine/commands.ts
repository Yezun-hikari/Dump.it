import { addDays, compareLocal, dueLocal, nextOccurrence, toInstant } from '../dates.ts';
import { FilterError, fold, parseFilter, renameInFilter } from '../filter.ts';
import { keyBetween } from '../order.ts';
import {
  LIMITS, type Comment, type Due, type Filter, type ID, type Lang, type ProjectMember, type ProjectRole, type Reminder, type SwipeAction,
  type Task, type UserSettings, type ViewOptions,
} from '../types.ts';
import { can, projectRole } from './access.ts';
import { baseViewOptions, defaultSettings } from './defaults.ts';
import { conflict, denied, notFound, Tx } from './tx.ts';
import * as v from './validate.ts';
import { invalid, opt, nullable, type Args, type Spec } from './validate.ts';

export interface Definition { spec: Spec | ((t: Tx) => Spec); run: (t: Tx, args: never) => void }
const define = <S extends Spec>(spec: S | ((t: Tx) => S), run: (t: Tx, args: Args<S>) => void): Definition => ({ spec, run });

/** Splits the id off, the rest is the patch. */
function split<T extends { id: ID }>({ id, ...patch }: T) {
  return { id, patch };
}

const id = v.id;
const target = { id };
const name = v.title(LIMITS.project_name);
const markdown = v.text(LIMITS.task_description);
const icon = nullable(v.matching(/^[a-z0-9_]{1,50}$/, 'an icon name'));
const newIds = v.record(id, v.newId);
const role = v.oneOf<Exclude<ProjectRole, 'creator'>>('admin', 'read_write', 'edit_only', 'complete_only');
const reorder = { items: v.orderItems };

// ---------- tasks ----------
const taskFields = (t: Tx) => ({
  description: opt(markdown), priority: opt(v.priority), labels: opt(v.labels), due: opt(nullable(v.due(t.clock()))),
  deadline: opt(nullable(v.deadline)), duration: opt(nullable(v.duration)), assignee_id: opt(nullable(id)), is_collapsed: opt(v.bool),
});
const taskContent = v.title(LIMITS.task_content);

function assign(t: Tx, project_id: ID, assignee_id: ID | null) {
  if (assignee_id !== null && !t.canAssign(project_id, assignee_id)) throw invalid('assignee_id must be a member of a shared project');
  return { assignee_id, assigned_by_id: assignee_id === null ? null : t.user };
}

/** Same time of day on another date. */
function onDate(due: Due, date: string, tz: string): Due {
  const { time } = dueLocal(due, due.timezone ?? tz);
  const local = time === null ? date : `${date}T${time}:00`;
  const moved = due.timezone === null ? local : new Date(toInstant(local, due.timezone)).toISOString();
  return { ...due, date: moved, string: due.is_recurring ? due.string : date };
}

const tasks = {
  task_add: define((t) => ({
    id: v.newId, content: taskContent, project_id: opt(id), section_id: opt(nullable(id)), parent_id: opt(nullable(id)),
    order_key: opt(v.orderKey), ...taskFields(t),
  }), (t, a) => {
    const place = t.place(a, 'add_task');
    if (place.parent_id !== null && t.depth(t.store.get('task', place.parent_id)!) >= LIMITS.max_task_depth)
      throw new v.CommandError('limit', `Tasks can only be nested ${LIMITS.max_task_depth} levels deep`);
    const task = t.create('task', {
      description: '', priority: 4, labels: [], due: null, deadline: null, duration: null, is_collapsed: false,
      ...a, ...place, ...assign(t, place.project_id, a.assignee_id ?? null),
      created_by_id: t.user, order_key: a.order_key ?? t.endKey(t.siblings(place)),
      checked: false, completed_at: null, completed_by_id: null, comment_count: 0, postponed_count: 0, completed_count: 0,
    } as Task);
    t.autoReminder(task);
    t.emit('task.added', task.id, task.project_id, { after: task });
    if (task.assignee_id) t.emit('task.assigned', task.id, task.project_id, { after: task });
  }),

  task_update: define((t) => ({ id, content: opt(taskContent), ...taskFields(t) }), (t, a) => {
    const { patch } = split(a);
    const before = t.openTask(a.id, 'edit_task');
    const assigned = a.assignee_id !== undefined && a.assignee_id !== before.assignee_id;
    const after = t.set('task', before, { ...patch, ...(assigned && assign(t, before.project_id, a.assignee_id!)) } as Partial<Task>);
    if (!v.hasTime(before.due)) t.autoReminder(after);
    if (Object.keys(patch).some((key) => key !== 'is_collapsed')) t.emit('task.updated', a.id, after.project_id, { before, after });
    if (assigned && after.assignee_id) t.emit('task.assigned', a.id, after.project_id, { before, after });
  }),

  task_move: define({ id, project_id: opt(id), section_id: opt(id), parent_id: opt(id), order_key: opt(v.orderKey) }, (t, a) => {
    if ([a.project_id, a.section_id, a.parent_id].filter((x) => x !== undefined).length !== 1)
      throw invalid('Give exactly one of project_id, section_id and parent_id');
    const before = t.openTask(a.id, 'edit_task');
    const place = t.place(a, 'edit_task');
    if (place.project_id !== before.project_id) {
      const from = t.project(before.project_id, 'delete_task');
      t.checkTeamBorder(from, t.project(place.project_id, 'add_task'));
    }
    const subtree = t.subtree(before);
    if (subtree.some((s) => s.id === place.parent_id)) throw invalid('A task cannot be moved into itself');
    t.checkDepth(place.parent_id, subtree);
    const order_key = a.order_key ?? t.endKey(t.siblings(place).filter((s) => s.id !== a.id));
    t.relocate(subtree, place.project_id, place.section_id);
    const after = t.set('task', t.store.get('task', a.id)!, { parent_id: place.parent_id, order_key });
    t.emit('task.moved', a.id, after.project_id, { before, after });
  }),

  task_reorder: define(reorder, (t, a) => {
    for (const item of a.items) t.set('task', t.task(item.id, 'edit_task'), { order_key: item.order_key });
  }),

  task_day_reorder: define({ items: v.list(v.obj({ id, order_key: nullable(v.orderKey) })) }, (t, a) => {
    for (const item of a.items) {
      const task = t.task(item.id, 'view');
      const row = { id: `${task.id}:${t.user}`, user_id: t.user, task_id: task.id };
      const old = t.store.get('day_order', row.id);
      if (item.order_key === null) t.store.remove('day_order', row.id);
      else if (old) t.set('day_order', old, { order_key: item.order_key });
      else t.create('day_order', { ...row, order_key: item.order_key });
    }
  }),

  task_complete: define({
    id, due_date: opt(nullable(v.dueDate)), completed_at: opt(v.instant), reset_subtasks: opt(v.bool), forever: opt(v.bool),
  }, (t, a) => {
    const task = t.task(a.id, 'complete');
    // Completed on two devices: the second one must not skip the next occurrence.
    if (task.checked || (task.due?.is_recurring && !a.forever && a.due_date !== undefined && a.due_date !== task.due.date)) return;
    if (task.content.startsWith('* ')) throw invalid('This task cannot be completed');
    // Clock differences between devices must not produce completions in the future.
    const at = a.completed_at !== undefined && a.completed_at < t.now ? a.completed_at : t.now;
    // Seen from the moment of completion, so that a late sync gives the same date as the device had.
    const clock = t.clock(at);
    const due = task.due?.is_recurring && !a.forever ? nextOccurrence(task.due, clock, clock.now) : null;
    if (!due) {
      for (const sub of t.subtree(task)) if (!sub.checked) t.completeTask(sub, at, sub.id === task.id ? undefined : { root_id: task.id });
      return;
    }
    const reset = a.reset_subtasks ?? t.settings.reset_subtasks ? t.subtree(task).filter((s) => s.checked) : [];
    for (const sub of reset) t.set('task', sub, { checked: false, completed_at: null, completed_by_id: null });
    const completion = t.addCompletion(task, at, true);
    const after = t.set('task', task, { due, completed_count: task.completed_count + 1 });
    t.emit('task.completed', task.id, task.project_id, {
      before: task, after, extra: { is_occurrence: true, completion_id: completion.id, reset_ids: reset.map((s) => s.id) },
    });
  }),

  task_uncomplete: define({ id, order_key: opt(v.orderKey) }, (t, a) => {
    const task = t.task(a.id, 'complete');
    if (!task.checked) return;
    if (task.section_id !== null) {
      const section = t.store.get('section', task.section_id);
      if (section?.is_archived) {
        const order_key = t.endKey(t.sections(task.project_id).filter((s) => !s.is_archived));
        const after = t.set('section', section, { is_archived: false, archived_at: null, order_key });
        t.emit('section.unarchived', section.id, task.project_id, { before: section, after });
      }
    }
    t.uncompleteTask(task, a.order_key ?? t.endKey(t.siblings(task)));
    for (let up = task.parent_id; up !== null; ) {
      const parent = t.store.get('task', up);
      if (!parent) break; // a completed task the client does not have; the server reopens it
      if (parent.checked) t.uncompleteTask(parent, t.endKey(t.siblings(parent)));
      up = parent.parent_id;
    }
  }),

  task_postpone: define({ id }, (t, a) => {
    const before = t.openTask(a.id, 'edit_task');
    if (!before.due) throw invalid('The task has no date');
    const clock = t.clock();
    const today = clock.now.slice(0, 10);
    const { date, time } = dueLocal(before.due, clock.tz);
    const overdue = date < today || (time !== null && compareLocal(`${date}T${time}:00`, clock.now) < 0);
    const due = before.due.is_recurring && !overdue
      ? nextOccurrence(before.due, clock, clock.now)
      : onDate(before.due, addDays(date > today ? date : today, 1), clock.tz);
    if (!due) throw conflict('The series has no further date');
    const after = t.set('task', before, { due, postponed_count: before.postponed_count + 1 });
    t.emit('task.updated', a.id, before.project_id, { before, after, extra: { postponed: true } });
  }),

  /** With completion_id: undo of a completed occurrence; the date comes from the completion. Else: undo of a postponement. */
  restore_occurrence: define((t) => ({
    id, due: opt(v.due(t.clock())), completion_id: opt(nullable(id)), subtask_ids: opt(v.list(id)),
  }), (t, a) => {
    if (a.completion_id == null) {
      const before = t.openTask(a.id, 'edit_task');
      if (!a.due) throw invalid('due is missing');
      const after = t.set('task', before, { due: a.due, postponed_count: Math.max(0, before.postponed_count - 1) });
      t.emit('task.updated', a.id, before.project_id, { before, after, extra: { postponed: false } });
      return;
    }
    const before = t.openTask(a.id, 'complete');
    const completion = t.store.get('completion', a.completion_id);
    if (completion?.task_id !== a.id || completion.user_id !== t.user || !completion.is_occurrence) throw notFound('Completion');
    const below = new Map(t.subtree(before).slice(1).map((s) => [s.id, s]));
    for (const sub_id of a.subtask_ids ?? []) {
      const sub = below.get(sub_id);
      if (!sub) throw notFound('Sub-task');
      if (sub.checked) continue;
      const earlier = t.lastCompletion(sub_id);
      if (!earlier) throw notFound('Completion');
      t.set('task', sub, { checked: true, completed_at: earlier.completed_at, completed_by_id: earlier.user_id });
    }
    t.store.remove('completion', completion.id);
    const after = t.set('task', before, { due: completion.due, completed_count: Math.max(0, before.completed_count - 1) });
    t.emit('task.uncompleted', a.id, before.project_id, { before, after, extra: { is_occurrence: true } });
  }),

  task_delete: define(target, (t, a) => {
    const task = t.task(a.id, 'delete_task');
    for (const sub of t.subtree(task)) {
      t.deleteTask(sub);
      t.emit('task.deleted', sub.id, sub.project_id, { before: sub, ...(sub.id !== a.id && { extra: { root_id: a.id } }) });
    }
  }),

  task_duplicate: define({ id, new_ids: newIds }, (t, a) => {
    const task = t.openTask(a.id, 'add_task');
    if (!Object.hasOwn(a.new_ids, a.id)) throw invalid('new_ids must contain the task');
    t.copyTasks(task, task, t.keyAfter(task, t.siblings(task)), a.new_ids);
  }),
};

// ---------- sections ----------
const sectionName = v.title(LIMITS.section_name);

const sections = {
  section_add: define({
    id: v.newId, project_id: id, name: sectionName, description: opt(markdown), order_key: opt(v.orderKey), is_collapsed: opt(v.bool),
  }, (t, a) => {
    t.project(a.project_id, 'manage_sections');
    const after = t.create('section', {
      description: '', is_collapsed: false, ...a, order_key: a.order_key ?? t.endKey(t.sections(a.project_id)), is_archived: false, archived_at: null,
    });
    t.emit('section.added', a.id, a.project_id, { after });
  }),

  section_update: define({ id, name: opt(sectionName), description: opt(markdown), is_collapsed: opt(v.bool) }, (t, a) => {
    const { patch } = split(a);
    const onlyCollapse = Object.keys(patch).every((key) => key === 'is_collapsed');
    const before = t.section(a.id, onlyCollapse ? 'edit_task' : 'manage_sections');
    const after = t.set('section', before, patch);
    if (!onlyCollapse) t.emit('section.updated', a.id, before.project_id, { before, after });
  }),

  section_move: define({ id, project_id: id, order_key: opt(v.orderKey) }, (t, a) => {
    const before = t.section(a.id, 'manage_sections');
    if (before.is_archived) throw conflict('The section is archived');
    const to = t.project(a.project_id, 'manage_sections');
    t.checkTeamBorder(t.project(before.project_id, 'manage_sections'), to);
    const order_key = a.order_key ?? t.endKey(t.sections(to.id).filter((s) => s.id !== a.id));
    t.relocate(t.store.list('task', { project_id: before.project_id, section_id: a.id }), to.id, a.id);
    const after = t.set('section', before, { project_id: to.id, order_key });
    t.emit('section.updated', a.id, to.id, { before, after });
  }),

  section_reorder: define(reorder, (t, a) => {
    for (const item of a.items) t.set('section', t.section(item.id, 'manage_sections'), { order_key: item.order_key });
  }),

  section_archive: define(target, (t, a) => {
    const before = t.section(a.id, 'manage_sections');
    if (before.is_archived) return;
    for (const task of t.store.list('task', { project_id: before.project_id, section_id: a.id, checked: false }))
      t.completeTask(task, t.now, { section_id: a.id });
    const after = t.set('section', before, { is_archived: true, archived_at: t.now });
    t.emit('section.archived', a.id, before.project_id, { before, after });
  }),

  section_unarchive: define(target, (t, a) => {
    const before = t.section(a.id, 'manage_sections');
    if (!before.is_archived) return;
    const after = t.set('section', before, { is_archived: false, archived_at: null });
    t.emit('section.unarchived', a.id, before.project_id, { before, after });
  }),

  section_delete: define(target, (t, a) => {
    const before = t.section(a.id, 'manage_sections');
    t.deleteSection(before);
    t.emit('section.deleted', a.id, before.project_id, { before });
  }),

  section_duplicate: define({ id, new_ids: newIds }, (t, a) => {
    const section = t.section(a.id, 'manage_sections');
    if (section.is_archived) throw conflict('The section is archived');
    if (!Object.hasOwn(a.new_ids, a.id)) throw invalid('new_ids must contain the section');
    const order_key = t.keyAfter(section, t.sections(section.project_id));
    t.copySection(section, section.project_id, { name: t.copyName(section.name, LIMITS.section_name), order_key }, a.new_ids);
  }),
};

// ---------- projects ----------
const projectFields = { name: opt(name), color: opt(v.color), icon: opt(icon), description: opt(markdown) };
const access = v.oneOf('restricted', 'team', 'public');

/** Checks a new place in the personal tree; the project itself may have children. */
function checkParent(t: Tx, parent_id: ID, moved?: ID) {
  const parent = t.project(parent_id, 'view');
  if (parent.workspace_id !== null || parent.is_inbox) throw invalid('Only personal projects can have sub-projects');
  const parentOf = (project_id: ID) => t.store.get('project_pref', `${project_id}:${t.user}`)?.parent_id ?? null;
  const level = (project_id: ID, top: ID | null = null) => {
    let n = 1;
    for (let up = parentOf(project_id); up !== top && up !== null; up = parentOf(up)) n++;
    return n;
  };
  const below = moved === undefined ? [] : t.subprojects(moved);
  if (parent_id === moved || below.includes(parent_id)) throw invalid('A project cannot be moved into itself');
  const height = Math.max(1, ...below.map((p) => level(p, moved) + 1));
  if (level(parent_id) + height > LIMITS.max_project_depth)
    throw new v.CommandError('limit', `Projects can only be nested ${LIMITS.max_project_depth} levels deep`);
}

function checkFolder(t: Tx, folder_id: ID | null | undefined, workspace_id: ID | null) {
  if (folder_id != null && (workspace_id === null || t.store.get('folder', folder_id)?.workspace_id !== workspace_id)) throw notFound('Folder');
}

/** Order shared by folders and projects at the top level of a team, or by the projects of one folder. */
function teamKey(t: Tx, workspace_id: ID, folder_id: ID | null) {
  return t.endKey([
    ...t.store.list('project', { workspace_id, folder_id }), ...(folder_id === null ? t.store.list('folder', { workspace_id }) : []),
  ]);
}

/** Rewrites the personal filters of the user. */
function renameInFilters(t: Tx, types: Parameters<typeof renameInFilter>[2], from: string, to: string) {
  for (const row of t.store.list('filter', { user_id: t.user, workspace_id: null })) {
    const query = renameInFilter(row.query, row.lang, types, from, to);
    if (query !== row.query) t.set('filter', row, { query });
  }
}
/** Filters stay as they are while the old name still finds another project. */
function renameProjectInFilters(t: Tx, from: string, to: string) {
  const isOld = (row: { name: string } | undefined) => row !== undefined && fold(row.name) === fold(from);
  if (t.store.list('project_member', { user_id: t.user }).some((m) => fold(from) !== fold(to) && isOld(t.store.get('project', m.project_id)))) return;
  const folder = t.store.list('workspace_member', { user_id: t.user })
    .some((m) => t.store.list('folder', { workspace_id: m.workspace_id }).some(isOld));
  renameInFilters(t, folder ? ['project'] : ['project', 'project_tree'], from, to);
}

function checkPublicToken(t: Tx, token: string | undefined, project_id: ID): string {
  if (!token) throw invalid('A public project needs a public_token');
  if (t.store.list('project', { public_token: token }).some((p) => p.id !== project_id)) throw conflict('The public_token is already used');
  return token;
}

const projects = {
  project_add: define({
    id: v.newId, ...projectFields, name, parent_id: opt(nullable(id)), order_key: opt(v.orderKey), is_favorite: opt(v.bool),
    workspace_id: opt(nullable(id)), folder_id: opt(nullable(id)), access: opt(access), public_token: opt(v.secret), template_id: opt(id),
  }, (t, a) => {
    if (a.template_id !== undefined) template(t, a.template_id);
    const workspace_id = a.workspace_id ?? null;
    const folder_id = a.folder_id ?? null;
    const team = workspace_id === null ? null : t.team(workspace_id, 'admin', 'member');
    const workspace = workspace_id === null ? null : t.store.get('workspace', workspace_id)!;
    checkFolder(t, folder_id, workspace_id);
    const parent_id = a.parent_id ?? null;
    if (parent_id !== null) {
      if (team) throw invalid('Team projects cannot be nested');
      checkParent(t, parent_id);
    }
    const level = a.access ?? workspace?.default_access ?? 'restricted';
    if (level === 'team' && !team) throw invalid('A personal project cannot be open to a team');
    if (level === 'public' && team && team.role !== 'admin') throw denied('Only team admins can publish team projects');
    if (level !== 'public' && a.public_token) throw invalid('public_token needs access public');
    if (team && a.order_key && team.role !== 'admin') throw denied('Only team admins set the order');
    const project = t.create('project', {
      id: a.id, name: a.name, color: a.color ?? 'charcoal', icon: a.icon ?? null, description: a.description ?? '',
      owner_id: t.user, is_inbox: false, workspace_id, folder_id,
      order_key: workspace_id === null ? 'a1' : a.order_key ?? teamKey(t, workspace_id, folder_id),
      is_archived: false, access: level, public_token: level === 'public' ? checkPublicToken(t, a.public_token, a.id) : null,
      hide_collaborator_details: false, disable_duplication: false, status: null, collaborator_role_default: 'read_write',
      ...(a.template_id !== undefined && { template_id: a.template_id }),
    });
    const roots = t.store.list('project_pref', { user_id: t.user, parent_id });
    t.addMember(a.id, t.user, 'creator', {
      parent_id, is_favorite: a.is_favorite ?? false, order_key: (!team && a.order_key) || t.endKey(roots),
    });
    for (const user_id of workspace?.default_collaborator_ids ?? []) {
      const member = t.store.get('workspace_member', `${workspace_id}:${user_id}`);
      if (member && member.role !== 'guest' && user_id !== t.user) t.addMember(a.id, user_id, 'read_write');
    }
    t.emit('project.added', a.id, a.id, { after: project });
  }),

  project_update: define({
    id, ...projectFields, folder_id: opt(nullable(id)), order_key: opt(v.orderKey),
    status: opt(nullable(v.oneOf('planned', 'in_progress', 'paused', 'completed', 'canceled'))),
    access: opt(access), public_token: opt(v.secret), hide_collaborator_details: opt(v.bool), disable_duplication: opt(v.bool),
    collaborator_role_default: opt(role),
  }, (t, a) => {
    const { patch } = split(a);
    const before = t.project(a.id, 'edit_project');
    if (before.is_inbox && Object.keys(patch).some((key) => key !== 'description')) throw denied('The Inbox cannot be changed');
    if ([a.access, a.public_token, a.hide_collaborator_details, a.disable_duplication, a.collaborator_role_default].some((x) => x !== undefined))
      t.project(a.id, 'manage_project');
    const { workspace_id } = before;
    if (workspace_id === null) {
      if (a.order_key !== undefined || a.status !== undefined || a.folder_id != null || a.access === 'team')
        throw invalid('Folder, order, status and team access only exist in team projects');
    } else {
      if (a.folder_id !== undefined) t.team(workspace_id, 'admin', 'member');
      if (a.order_key !== undefined) t.team(workspace_id, 'admin');
      checkFolder(t, a.folder_id, workspace_id);
    }
    const level = a.access ?? before.access;
    let public_token: string | null = null;
    if (level === 'public') {
      if (workspace_id !== null && (a.access || a.public_token)) t.team(workspace_id, 'admin');
      public_token = a.public_token ? checkPublicToken(t, a.public_token, a.id) : before.public_token ?? checkPublicToken(t, undefined, a.id);
    } else if (a.public_token) throw invalid('public_token needs access public');
    const after = t.set('project', before, { ...patch, public_token });
    if (after.name !== before.name) renameProjectInFilters(t, before.name, after.name);
    t.emit('project.updated', a.id, a.id, { before, after });
  }),

  project_pref_update: define({
    id, parent_id: opt(nullable(id)), order_key: opt(v.orderKey), is_favorite: opt(v.bool), is_collapsed: opt(v.bool),
  }, (t, a) => {
    const { patch } = split(a);
    const project = t.project(a.id, 'view', true);
    if (a.parent_id != null) {
      if (project.workspace_id !== null || project.is_inbox) throw invalid('Only personal projects can be nested');
      checkParent(t, a.parent_id, a.id);
    }
    const pref = t.setPref(a.id, t.user, {});
    const moved = a.parent_id !== undefined && a.parent_id !== pref.parent_id && a.order_key === undefined;
    const siblings = () => t.store.list('project_pref', { user_id: t.user, parent_id: a.parent_id! });
    t.set('project_pref', pref, { ...patch, ...(moved && { order_key: t.endKey(siblings()) }) });
  }),

  /** Personal projects are archived with their sub-projects and only for the acting user, team projects for everybody. */
  project_archive: define(target, (t, a) => {
    const project = t.project(a.id, 'view', true);
    if (project.is_inbox) throw denied('The Inbox cannot be archived');
    if (project.workspace_id !== null) {
      t.project(a.id, 'manage_project', true);
      if (project.is_archived) return;
      t.emit('project.archived', a.id, a.id, { before: project, after: t.set('project', project, { is_archived: true }) });
      return;
    }
    for (const project_id of [a.id, ...t.subprojects(a.id)]) {
      if (t.store.get('project_pref', `${project_id}:${t.user}`)?.is_archived) continue;
      t.setPref(project_id, t.user, { is_archived: true });
      const row = t.store.get('project', project_id);
      if (row) t.emit('project.archived', project_id, project_id, { before: row, after: row, extra: { for_user_id: t.user } });
    }
  }),

  project_unarchive: define(target, (t, a) => {
    const project = t.project(a.id, 'view', true);
    if (project.workspace_id !== null) {
      t.project(a.id, 'manage_project', true);
      if (project.is_archived) t.emit('project.unarchived', a.id, a.id, { before: project, after: t.set('project', project, { is_archived: false }) });
    }
    if (!t.store.get('project_pref', `${a.id}:${t.user}`)?.is_archived) return;
    t.setPref(a.id, t.user, { is_archived: false, parent_id: null, order_key: t.endKey(t.prefRoots(t.user)) });
    t.emit('project.unarchived', a.id, a.id, { before: project, after: project, extra: { for_user_id: t.user } });
  }),

  project_delete: define(target, (t, a) => {
    const project = t.project(a.id, 'view', true);
    if (project.is_inbox) throw denied('The Inbox cannot be deleted');
    if (project.workspace_id !== null) {
      const admin = t.store.get('workspace_member', `${project.workspace_id}:${t.user}`)?.role === 'admin';
      if (!admin) t.project(a.id, 'delete_project', true);
      if (!project.is_archived && !project.template_id) throw conflict('A team project must be archived first');
      t.deleteProject(project);
      return;
    }
    t.project(a.id, 'delete_project', true);
    // Sub-projects that belong to somebody else stay and become root projects, and all of them when only the editing of a template ends.
    for (const project_id of [a.id, ...(project.template_id ? [] : t.subprojects(a.id))]) {
      const row = t.store.get('project', project_id);
      if (row && projectRole(t.store, project_id, t.user) === 'creator') t.deleteProject(row);
    }
  }),

  project_duplicate: define({ id, new_ids: newIds }, (t, a) => {
    const source = t.project(a.id, 'view');
    if (source.is_inbox) throw denied('The Inbox cannot be duplicated');
    if (!Object.hasOwn(a.new_ids, a.id)) throw invalid('new_ids must contain the project');
    if (source.workspace_id !== null) t.team(source.workspace_id, 'admin', 'member');
    const new_id = t.copyId(a.id, a.new_ids);
    const project = t.create('project', {
      ...source, id: new_id, name: t.copyName(source.name, LIMITS.project_name), owner_id: t.user,
      access: source.access === 'public' ? 'restricted' : source.access, public_token: null, template_id: undefined,
      order_key: source.workspace_id === null ? 'a1'
        : t.keyAfter(source, t.store.list('project', { workspace_id: source.workspace_id, folder_id: source.folder_id })),
    });
    const pref = t.store.get('project_pref', `${a.id}:${t.user}`);
    const parent_id = pref?.parent_id ?? null;
    t.addMember(new_id, t.user, 'creator', pref && {
      parent_id, order_key: t.keyAfter(pref, t.store.list('project_pref', { user_id: t.user, parent_id })),
    });
    t.emit('project.added', new_id, new_id, { after: project, extra: { duplicate_of: a.id } });
    for (const task of t.siblings({ project_id: a.id, section_id: null, parent_id: null }))
      t.copyTasks(task, { project_id: new_id, section_id: null, parent_id: null }, task.order_key, a.new_ids);
    for (const section of t.store.list('section', { project_id: a.id, is_archived: false })) t.copySection(section, new_id, section, a.new_ids);
    const view = `project:${new_id}`;
    for (const user_id of [null, t.user]) {
      const options = t.store.get('view_options', `project:${a.id}:${user_id ?? 'default'}`);
      if (options) t.create('view_options', { ...options, id: `${view}:${user_id ?? 'default'}`, view, project_id: new_id });
    }
  }),

  /** A project with sub-projects becomes a folder of the same name that holds all of them. */
  project_move_to_workspace: define({
    id, workspace_id: id, access: opt(v.oneOf('restricted', 'team')), folder_id: opt(nullable(id)),
  }, (t, a) => {
    const project = t.project(a.id, 'delete_project');
    if (project.is_inbox) throw denied('The Inbox cannot be moved');
    if (project.workspace_id !== null) throw conflict('The project already belongs to a team');
    t.team(a.workspace_id, 'admin', 'member');
    const workspace = t.store.get('workspace', a.workspace_id)!;
    checkFolder(t, a.folder_id, a.workspace_id);
    const mine = (project_id: ID) => projectRole(t.store, project_id, t.user) === 'creator'
      && !t.store.get('project_pref', `${project_id}:${t.user}`)?.is_archived;
    const moving = [a.id, ...t.subprojects(a.id).filter(mine)];
    let folder_id = a.folder_id ?? null;
    if (moving.length > 1) {
      if (folder_id !== null) throw invalid('A project with sub-projects becomes a folder itself, folder_id is not possible');
      folder_id = t.create('folder', {
        id: `${t.uuid}:folder`, workspace_id: a.workspace_id, name: project.name, order_key: teamKey(t, a.workspace_id, null),
      }).id;
    }
    for (const project_id of moving) {
      const before = t.store.get('project', project_id)!;
      const after = t.set('project', before, {
        workspace_id: a.workspace_id, folder_id, order_key: teamKey(t, a.workspace_id, folder_id),
        access: a.access ?? workspace.default_access, public_token: null,
      });
      t.detachChildren(project_id);
      for (const { user_id } of t.store.list('project_member', { project_id })) {
        const pref = t.setPref(project_id, user_id, {});
        if (pref.parent_id !== null) t.set('project_pref', pref, { parent_id: null, order_key: t.endKey(t.prefRoots(user_id)) });
        const row = { id: `${a.workspace_id}:${user_id}`, workspace_id: a.workspace_id, user_id };
        if (t.store.get('workspace_member', row.id)) continue;
        if (!workspace.allow_guests) throw conflict('This team does not allow guests, but the project has members outside of the team');
        t.create('workspace_member', { ...row, role: 'guest' });
      }
      t.emit('project.moved', project_id, project_id, { before, after });
    }
  }),

  project_move_to_personal: define(target, (t, a) => {
    const before = t.project(a.id, 'view');
    if (before.workspace_id === null) throw conflict('The project is already personal');
    t.team(before.workspace_id, 'admin');
    t.project(a.id, 'delete_project');
    const after = t.set('project', before, { workspace_id: null, folder_id: null, status: null, access: 'restricted', public_token: null });
    const members = t.store.list('project_member', { project_id: a.id });
    if (members.length === 1)
      for (const task of t.store.list('task', { project_id: a.id })) if (task.assignee_id) t.set('task', task, { assignee_id: null, assigned_by_id: null });
    for (const { user_id } of members) t.dropGuest(before.workspace_id, user_id);
    t.emit('project.moved', a.id, a.id, { before, after });
  }),

  project_join: define(target, (t, a) => {
    if (t.isMember(a.id, t.user)) return;
    const project = t.store.get('project', a.id);
    const member = project?.workspace_id ? t.store.get('workspace_member', `${project.workspace_id}:${t.user}`) : undefined;
    if (!project || !member || member.role === 'guest' || project.access === 'restricted') throw notFound('Project');
    if (project.is_archived) throw conflict('The project is archived');
    t.addMember(a.id, t.user, project.collaborator_role_default);
  }),

  project_member_add: define({ id, user_id: id }, (t, a) => {
    const project = t.project(a.id, 'manage_members');
    const mate = project.workspace_id === null ? undefined : t.store.get('workspace_member', `${project.workspace_id}:${a.user_id}`);
    if (!mate || mate.role === 'guest') throw invalid('Only members of the team can be added directly, everybody else is invited');
    if (project.is_archived) throw conflict('The project is archived');
    if (!t.isMember(a.id, a.user_id)) t.addMember(a.id, a.user_id, project.collaborator_role_default);
  }),

  project_leave: define(target, (t, a) => {
    const project = t.project(a.id, 'view', true);
    if (t.store.list('project_member', { project_id: a.id }).length === 1) throw conflict('The last member cannot leave, delete the project instead');
    t.removeMember(project, t.user);
    t.emit('project.left', a.id, a.id, { before: project, extra: { user_id: t.user } });
  }),

  project_member_update: define({ id, user_id: id, role }, (t, a) => {
    t.project(a.id, 'manage_members');
    const member = projectMember(t, a.id, a.user_id);
    t.set('project_member', member, { role: a.role });
  }),

  project_member_remove: define({ id, user_id: id }, (t, a) => {
    const project = t.project(a.id, 'manage_members');
    if (a.user_id === t.user) throw invalid('Use project_leave');
    projectMember(t, a.id, a.user_id);
    t.removeMember(project, a.user_id);
    t.emit('project.member_removed', a.id, a.id, { before: project, extra: { user_id: a.user_id } });
  }),
};

function projectMember(t: Tx, project_id: ID, user_id: ID): ProjectMember {
  const member = t.store.get('project_member', `${project_id}:${user_id}`);
  if (!member) throw notFound('Member');
  if (member.role === 'creator') throw denied('The creator of a project cannot be changed or removed');
  return member;
}

// ---------- comments ----------
const commentFields = { file: opt(nullable(v.file)), notify_user_ids: opt(v.set(id)) };
const commentText = v.text(LIMITS.comment);

function comment(t: Tx, comment_id: ID): Comment {
  const row = t.store.get('comment', comment_id);
  if (!row || !projectRole(t.store, row.project_id, t.user)) throw notFound('Comment');
  t.project(row.project_id, 'comment');
  return row;
}
function ownComment(t: Tx, comment_id: ID): Comment {
  const row = comment(t, comment_id);
  if (row.author_id !== t.user) throw denied('Only the author can change a comment');
  return row;
}
const recipients = (t: Tx, project_id: ID, ids: ID[]) => ids.filter((u) => u !== t.user && t.isMember(project_id, u));
function checkComment(row: { content: string; file: unknown }) {
  if (!row.content.trim() && !row.file) throw invalid('A comment needs a text or a file');
}

const comments = {
  comment_add: define({ id: v.newId, task_id: opt(nullable(id)), project_id: opt(id), content: commentText, ...commentFields }, (t, a) => {
    if ((a.task_id != null) === (a.project_id !== undefined)) throw invalid('Give either task_id or project_id');
    const task = a.task_id != null ? t.task(a.task_id, 'comment') : null;
    const project_id = task ? task.project_id : t.project(a.project_id!, 'comment').id;
    checkComment({ content: a.content, file: a.file });
    const after = t.create('comment', {
      id: a.id, project_id, task_id: task?.id ?? null, author_id: t.user, content: a.content, file: a.file ?? null,
      notify_user_ids: recipients(t, project_id, a.notify_user_ids ?? []), reactions: {},
    });
    if (task) t.set('task', task, { comment_count: task.comment_count + 1 });
    t.emit('comment.added', a.id, project_id, { after });
  }),

  comment_update: define({ id, content: opt(commentText), ...commentFields }, (t, a) => {
    const { patch } = split(a);
    const before = ownComment(t, a.id);
    if (patch.notify_user_ids) patch.notify_user_ids = recipients(t, before.project_id, patch.notify_user_ids);
    const after = t.set('comment', before, patch as Partial<Comment>);
    checkComment(after);
    t.emit('comment.updated', a.id, before.project_id, { before, after });
  }),

  comment_delete: define(target, (t, a) => {
    const before = ownComment(t, a.id);
    t.store.remove('comment', a.id);
    const task = before.task_id !== null ? t.store.get('task', before.task_id) : undefined;
    if (task) t.set('task', task, { comment_count: Math.max(0, task.comment_count - 1) });
    t.emit('comment.deleted', a.id, before.project_id, { before });
  }),

  comment_react: define({ id, emoji: v.emoji }, (t, a) => {
    const row = comment(t, a.id);
    const users = row.reactions[a.emoji] ?? [];
    if (!users.includes(t.user)) t.set('comment', row, { reactions: { ...row.reactions, [a.emoji]: [...users, t.user] } });
  }),

  comment_unreact: define({ id, emoji: v.emoji }, (t, a) => {
    const row = comment(t, a.id);
    const { [a.emoji]: users = [], ...others } = row.reactions;
    const rest = users.filter((u) => u !== t.user);
    if (rest.length < users.length) t.set('comment', row, { reactions: rest.length ? { ...row.reactions, [a.emoji]: rest } : others });
  }),
};

// ---------- labels ----------
function ownLabel(t: Tx, label_id: ID) {
  const row = t.store.get('label', label_id);
  if (row?.user_id !== t.user) throw notFound('Label');
  return row;
}
function checkFree(t: Tx, label: string) {
  if (t.store.list('label', { user_id: t.user, name: label }).length) throw conflict('A label with this name already exists');
}
/** Open tasks with this label in all projects where the user may edit tasks. */
export function labelledTasks(t: Tx, label: string): Task[] {
  return t.store.list('project_member', { user_id: t.user })
    .filter((m) => { const r = projectRole(t.store, m.project_id, t.user); return r !== null && can(r, 'edit_task'); })
    .flatMap((m) => t.store.list('task', { project_id: m.project_id, checked: false }))
    .filter((task) => task.labels.includes(label));
}
/** Renames (or removes, with null) a label in tasks. */
function replaceLabel(t: Tx, from: string, to: string | null): number {
  const found = labelledTasks(t, from);
  for (const task of found)
    t.set('task', task, { labels: [...new Set(task.labels.flatMap((l) => (l !== from ? [l] : to === null ? [] : [to])))] });
  return found.length;
}
/** Follows a new label name in the personal filters, the home view and the navigation bar. */
function renameLabelReferences(t: Tx, from: string, to: string) {
  moveLabelView(t, from, to);
  const settings = t.store.get('user_settings', t.user);
  const [old, view] = [`label:${from}`, `label:${to}`];
  if (settings && (settings.home_view === old || settings.nav_bar.includes(old)))
    t.set('user_settings', settings, {
      home_view: settings.home_view === old ? view : settings.home_view,
      nav_bar: [...new Set(settings.nav_bar.map((key) => (key === old ? view : key)))],
    });
  // Filters ignore case, so the old name may still find another label.
  if (!t.store.list('label', { user_id: t.user }).some((l) => l.name !== from && l.name !== to && fold(l.name) === fold(from)))
    renameInFilters(t, ['label'], from, to);
}
function moveLabelView(t: Tx, from: string, to: string | null) {
  const old = t.store.get('view_options', `label:${from}:${t.user}`);
  if (!old) return;
  t.store.remove('view_options', old.id);
  const view = `label:${to}`;
  if (to !== null) t.store.put('view_options', { ...old, id: `${view}:${t.user}`, view, updated_at: t.now });
}

const labels = {
  label_add: define({ id: v.newId, name: v.label, color: opt(v.color), order_key: opt(v.orderKey), is_favorite: opt(v.bool) }, (t, a) => {
    checkFree(t, a.name);
    const after = t.create('label', {
      color: 'charcoal', is_favorite: false, ...a, user_id: t.user, order_key: a.order_key ?? t.endKey(t.store.list('label', { user_id: t.user })),
    });
    t.emit('label.added', a.id, null, { after });
  }),

  label_update: define({ id, name: opt(v.label), color: opt(v.color), order_key: opt(v.orderKey), is_favorite: opt(v.bool) }, (t, a) => {
    const { patch } = split(a);
    const before = ownLabel(t, a.id);
    let tasks = 0;
    if (a.name !== undefined && a.name !== before.name) {
      checkFree(t, a.name);
      tasks = replaceLabel(t, before.name, a.name);
      renameLabelReferences(t, before.name, a.name);
    }
    const after = t.set('label', before, patch);
    t.emit('label.updated', a.id, null, { before, after, extra: { tasks } });
  }),

  /** cascade false keeps the name on the tasks, the label then is a shared one. */
  label_delete: define({ id, cascade: opt(v.bool) }, (t, a) => {
    const before = ownLabel(t, a.id);
    const cascade = a.cascade ?? true;
    const tasks = cascade ? replaceLabel(t, before.name, null) : 0;
    if (cascade) moveLabelView(t, before.name, null);
    t.store.remove('label', a.id);
    t.emit('label.deleted', a.id, null, { before, extra: { tasks } });
  }),

  label_rename_shared: define({ name: v.label, new_name: v.label }, (t, a) => {
    if (a.name === a.new_name) return;
    const tasks = replaceLabel(t, a.name, a.new_name);
    if (!tasks) throw notFound('Label');
    renameLabelReferences(t, a.name, a.new_name);
    t.emit('label.updated', a.name, null, { extra: { shared: true, name: a.name, new_name: a.new_name, tasks } });
  }),

  label_delete_shared: define({ name: v.label }, (t, a) => {
    const tasks = replaceLabel(t, a.name, null);
    if (!tasks) throw notFound('Label');
    moveLabelView(t, a.name, null);
    t.emit('label.deleted', a.name, null, { extra: { shared: true, name: a.name, tasks } });
  }),
};

// ---------- filters, folders, templates ----------
const filterFields = {
  query: opt(v.title(LIMITS.filter_query)), lang: opt(v.lang), description: opt(markdown), color: opt(v.color),
  order_key: opt(v.orderKey), is_favorite: opt(v.bool),
};
const filterName = v.title(LIMITS.filter_name);

function filter(t: Tx, filter_id: ID): Filter {
  const row = t.store.get('filter', filter_id);
  if (!row) throw notFound('Filter');
  if (row.workspace_id === null) {
    if (row.user_id !== t.user) throw notFound('Filter');
  } else t.team(row.workspace_id, 'admin', 'member');
  return row;
}

function checkQuery(query: string, lang: Lang) {
  try {
    parseFilter(query, lang);
  } catch (error) {
    throw error instanceof FilterError ? invalid(error.message) : error;
  }
}

function folder(t: Tx, folder_id: ID) {
  const row = t.store.get('folder', folder_id);
  if (!row) throw notFound('Folder');
  t.team(row.workspace_id, 'admin', 'member');
  return row;
}

const templateFields = {
  about: opt(v.text(1000)), project_description: opt(markdown), color: opt(v.color), icon: opt(icon), layout: opt(v.oneOf('list', 'board', 'calendar', 'table')),
};
const csvText = v.text(5_000_000);

function template(t: Tx, template_id: ID) {
  const row = t.store.get('template', template_id);
  if (!row || (row.workspace_id === null && row.user_id !== t.user)) throw notFound('Template');
  if (row.workspace_id !== null && t.team(row.workspace_id, 'admin', 'member').role !== 'admin' && row.user_id !== t.user)
    throw denied('Only the creator and team admins can change a template');
  return row;
}

const shared = {
  filter_add: define({ id: v.newId, ...filterFields, name: filterName, query: v.title(LIMITS.filter_query), workspace_id: opt(nullable(id)) }, (t, a) => {
    const workspace_id = a.workspace_id ?? null;
    if (workspace_id !== null) t.team(workspace_id, 'admin', 'member');
    checkQuery(a.query, a.lang ?? t.settings.lang);
    const rows = workspace_id === null ? t.store.list('filter', { user_id: t.user, workspace_id: null }) : t.store.list('filter', { workspace_id });
    const first = rows.map((r) => r.order_key).sort()[0] ?? null;
    const after = t.create('filter', {
      lang: t.settings.lang, description: '', color: 'charcoal', ...a, user_id: t.user, workspace_id,
      is_favorite: workspace_id === null && (a.is_favorite ?? false),
      ...(workspace_id !== null && { favorite_user_ids: a.is_favorite ? [t.user] : [] }),
      order_key: a.order_key ?? (workspace_id === null ? t.endKey(rows) : keyBetween(null, first)),
    });
    t.emit('filter.added', a.id, null, { after });
  }),

  filter_update: define({ id, name: opt(filterName), ...filterFields }, (t, a) => {
    const { patch } = split(a);
    const before = filter(t, a.id);
    if (a.query !== undefined) checkQuery(a.query, a.lang ?? before.lang);
    if (before.workspace_id !== null && patch.is_favorite !== undefined) {
      const others = (before.favorite_user_ids ?? []).filter((u) => u !== t.user);
      Object.assign(patch, { favorite_user_ids: patch.is_favorite ? [...others, t.user] : others });
      delete patch.is_favorite;
    }
    const after = t.set('filter', before, patch);
    t.emit('filter.updated', a.id, null, { before, after });
  }),

  filter_delete: define(target, (t, a) => {
    const before = filter(t, a.id);
    t.deleteFilter(a.id);
    t.emit('filter.deleted', a.id, null, { before });
  }),

  folder_add: define({ id: v.newId, workspace_id: id, name, order_key: opt(v.orderKey) }, (t, a) => {
    const member = t.team(a.workspace_id, 'admin', 'member');
    if (a.order_key && member.role !== 'admin') throw denied('Only team admins set the order');
    t.create('folder', { ...a, order_key: a.order_key ?? teamKey(t, a.workspace_id, null) });
  }),

  folder_update: define({ id, name: opt(name), order_key: opt(v.orderKey) }, (t, a) => {
    const row = folder(t, a.id);
    if (a.order_key !== undefined) t.team(row.workspace_id, 'admin');
    t.set('folder', row, split(a).patch);
  }),

  folder_delete: define(target, (t, a) => {
    const { workspace_id } = folder(t, a.id);
    for (const project of t.store.list('project', { workspace_id, folder_id: a.id }))
      t.set('project', project, { folder_id: null, order_key: teamKey(t, workspace_id, null) });
    t.store.remove('folder', a.id);
  }),

  template_add: define({ id: v.newId, name, csv: csvText, ...templateFields, workspace_id: opt(nullable(id)) }, (t, a) => {
    if (a.workspace_id != null) t.team(a.workspace_id, 'admin', 'member');
    t.create('template', {
      about: '', project_description: '', color: 'charcoal', layout: 'list', ...a, workspace_id: a.workspace_id ?? null, user_id: t.user,
    });
  }),

  template_update: define({ id, name: opt(name), csv: opt(csvText), ...templateFields, workspace_id: opt(nullable(id)) }, (t, a) => {
    const row = template(t, a.id);
    if (a.workspace_id !== undefined && a.workspace_id !== row.workspace_id) {
      if (row.user_id !== t.user) throw denied('Only the creator can change who sees a template');
      if (a.workspace_id !== null) t.team(a.workspace_id, 'admin', 'member');
    }
    t.set('template', row, split(a).patch);
  }),

  template_delete: define(target, (t, a) => t.store.remove('template', template(t, a.id).id)),
};

// ---------- reminders ----------
const reminderFields = (t: Tx) => ({
  minute_offset: opt(v.int(0, 525_600)), due: opt(v.due(t.clock())), location: opt(v.location), is_urgent: opt(v.bool),
});
const DETAIL = { relative: 'minute_offset', absolute: 'due', location: 'location' } as const;

/** Each type has exactly one detail field. */
function checkReminder(type: Reminder['type'], a: Partial<Record<'minute_offset' | 'due' | 'location' | 'is_urgent', unknown>>) {
  for (const [other, field] of Object.entries(DETAIL))
    if (other !== type && a[field] !== undefined) throw invalid(`${field} does not fit a reminder of type ${type}`);
  if (type === 'absolute' && a.due && !v.hasTime(a.due as Due)) throw invalid('A reminder needs a time');
  if (type === 'location' && a.is_urgent) throw invalid('Location reminders cannot be urgent');
}
function ownReminder(t: Tx, reminder_id: ID): Reminder {
  const row = t.store.get('reminder', reminder_id);
  if (row?.user_id !== t.user) throw notFound('Reminder');
  return row;
}

const reminders = {
  reminder_add: define((t) => ({
    id: v.newId, task_id: id, type: v.oneOf('relative', 'absolute', 'location'), user_id: opt(id), ...reminderFields(t),
  }), (t, a) => {
    const task = t.openTask(a.task_id, 'view');
    const user_id = a.user_id ?? t.user;
    if (!t.isMember(task.project_id, user_id)) throw notFound('Member');
    checkReminder(a.type, a);
    if (a[DETAIL[a.type]] === undefined) throw invalid(`${DETAIL[a.type]} is missing`);
    if (a.type === 'relative' && !v.hasTime(task.due)) throw invalid('The task has no time');
    t.create('reminder', {
      minute_offset: null, due: null, location: null, is_urgent: false, ...a, user_id, project_id: task.project_id, is_auto: false, fired_at: null,
    });
  }),

  reminder_update: define((t) => ({ id, ...reminderFields(t) }), (t, a) => {
    const row = ownReminder(t, a.id);
    t.project(row.project_id, 'view');
    checkReminder(row.type, a);
    const { patch } = split(a);
    const moved = a.due !== undefined || a.minute_offset !== undefined;
    t.set('reminder', row, { ...patch, ...(moved && { fired_at: null, is_auto: false }) });
  }),

  reminder_delete: define(target, (t, a) => t.store.remove('reminder', ownReminder(t, a.id).id)),
};

// ---------- view options and settings ----------
const viewKey = v.matching(/^(today|upcoming|assigned|(project|filter):[\w:-]{1,300}|label:[^\x00-\x1f\x7f]{1,60})$/, 'a view');
const groupBy = ['assignee', 'added_date', 'due_date', 'deadline', 'label', 'priority', 'project', 'workspace'] as const;
const ids = v.set(id);
const dateQuery = v.text(LIMITS.date_string);
const viewFields = {
  layout: opt(v.oneOf('list', 'board', 'calendar', 'table')), group_by: opt(v.oneOf('none', ...groupBy)),
  sort_by: opt(v.oneOf('manual', 'smart', 'alphabetically', ...groupBy)), sort_dir: opt(v.oneOf('asc', 'desc')),
  show_completed: opt(v.bool),
  filter: opt(v.obj({
    assignee: opt(nullable(ids)), priority: opt(v.set(v.priority)), label: opt(v.set(v.label)), due: opt(dateQuery),
    deadline: opt(dateQuery), workspace: opt(ids),
  })),
  calendar: opt(v.obj({
    mode: v.oneOf('day', 'three_days', 'week', 'month'), color_by: v.oneOf('priority', 'label', 'project'), future_occurrences: v.bool,
  })),
  table: opt(v.obj({ columns: v.set(v.title(50), 100), widths: v.record(v.matching(/^\w{1,50}$/, 'a column'), v.num(0, 10_000)) })),
};

/** Checks access to the view and returns the key fields of its options row. */
function viewRow(t: Tx, view: string, everyone: boolean | undefined) {
  const ref = view.slice(view.indexOf(':') + 1);
  const project_id = view.startsWith('project:') ? ref : null;
  if (view.startsWith('filter:')) filter(t, ref);
  if (everyone) {
    if (project_id === null) throw invalid('Only projects have a common view');
    const { workspace_id } = t.project(project_id, 'edit_project');
    if (workspace_id !== null) t.team(workspace_id, 'admin', 'member');
  } else if (project_id !== null) t.project(project_id, 'view');
  return { id: `${view}:${everyone ? 'default' : t.user}`, view, user_id: everyone ? null : t.user, project_id };
}

const swipe = v.oneOf<SwipeAction>('complete', 'schedule', 'delete', 'select', 'reminders', 'none');
const channel = v.obj({ email: v.bool, push: v.bool });
const notificationType = v.oneOf(
  'share_invitation_sent', 'share_invitation_accepted', 'share_invitation_rejected', 'user_left_project', 'user_removed_from_project',
  'project_archived', 'project_moved', 'item_assigned', 'item_completed', 'item_uncompleted', 'note_added', 'workspace_invitation_created',
  'workspace_invitation_accepted', 'workspace_invitation_rejected', 'removed_from_workspace', 'workspace_deleted', 'karma_level', 'sync_notice',
);
/** Pages to start with; a team page is one, but has no view options. */
const homeKey: v.Check<string> = (value, field) => (typeof value === 'string' && /^workspace:[\w-]{1,300}$/.test(value) ? value : viewKey(value, field));
const navKey: v.Check<string> = (value, field) => (value === 'browse' ? value : homeKey(value, field));
const weekday = v.int(1, 7);

const personal = {
  view_options_set: define({ view: viewKey, everyone: opt(v.bool), ...viewFields }, (t, { view, everyone, ...patch }) => {
    const row = viewRow(t, view, everyone);
    const old = t.store.get('view_options', row.id);
    if (old) return void t.set('view_options', old, patch as Partial<ViewOptions>);
    // The first personal change starts from what the user sees, which is the project default.
    const common = row.project_id === null ? undefined : t.store.get('view_options', `${view}:default`);
    t.create('view_options', { ...(common ?? baseViewOptions(view)), ...patch, ...row } as ViewOptions);
  }),

  view_options_reset: define({ view: viewKey, everyone: opt(v.bool) }, (t, a) =>
    t.store.remove('view_options', viewRow(t, a.view, a.everyone).id)),

  settings_update: define({
    lang: opt(v.lang), timezone: opt(v.timezone), time_format: opt(v.oneOf(12, 24)), date_format: opt(v.oneOf('DMY', 'MDY')),
    week_start: opt(weekday), next_week: opt(weekday), weekend: opt(weekday), home_view: opt(homeKey),
    smart_date: opt(v.bool), reset_subtasks: opt(v.bool), sound: opt(v.bool), auto_accept_invites: opt(v.bool),
    theme: opt(v.oneOf('dumpit', 'moonstone', 'tangerine', 'kale', 'blueberry', 'lavender', 'raspberry', 'gold', 'aquamarine')),
    appearance: opt(v.oneOf('light', 'dark', 'system')), sync_theme: opt(v.bool),
    auto_reminder: opt(nullable(v.int(0, 525_600))), snooze_minutes: opt(v.int(1, 10_080)), urgent_device_id: opt(nullable(id)),
    reminder_channels: opt(v.obj({ push: v.bool, desktop: v.bool, email: v.bool })),
    notify: opt(v.obj({ desktop: v.bool, matrix: v.record(notificationType, channel) })),
    daily_digest: opt(v.bool), morning_overview: opt(nullable(v.clock)), evening_review: opt(nullable(v.clock)), new_login_alert: opt(v.bool),
    karma_enabled: opt(v.bool), daily_goal: opt(v.int(0, 1000)), weekly_goal: opt(v.int(0, 10_000)), days_off: opt(v.set(weekday)),
    celebrations: opt(v.bool),
    sidebar: opt(v.obj({ hidden: v.set(v.title(400), 1000), show_counts: v.bool })), nav_bar: opt(v.set(navKey, 5)),
    swipe: opt(v.obj({ left: swipe, right: swipe })),
    quick_add: opt(v.obj({
      actions: v.list(v.obj({
        id: v.oneOf('date', 'deadline', 'priority', 'assignee', 'reminders', 'labels', 'location', 'attachment'), visible: v.bool,
      }), 8),
      labels: v.bool, description: v.bool,
    })),
    onboarding: opt(v.obj({ done: v.set(v.title(100), 100), dismissed: v.bool })), ai_enabled: opt(v.bool),
  }, (t, a) => {
    const old = t.store.get('user_settings', t.user) ?? t.create('user_settings', defaultSettings(t.user, 'en', 'UTC'));
    t.set('user_settings', old, a as Partial<UserSettings>);
  }),

  notification_read: define(target, (t, a) => setUnread(t, a.id, false)),
  notification_unread: define(target, (t, a) => setUnread(t, a.id, true)),
  notification_read_all: define({}, (t) => {
    for (const row of t.store.list('notification', { user_id: t.user, is_unread: true })) t.set('notification', row, { is_unread: false });
  }),
};

function setUnread(t: Tx, notification_id: ID, is_unread: boolean) {
  const row = t.store.get('notification', notification_id);
  if (row?.user_id !== t.user) throw notFound('Notification');
  t.set('notification', row, { is_unread });
}

// ---------- workspaces ----------
const workspaceFields = {
  description: opt(markdown), logo_file_id: opt(nullable(id)), default_access: opt(v.oneOf('restricted', 'team')), allow_guests: opt(v.bool),
};

/** An admin may only go when another one stays. */
function checkLastAdmin(t: Tx, workspace_id: ID, user_id: ID) {
  const admins = t.store.list('workspace_member', { workspace_id, role: 'admin' });
  if (admins.length === 1 && admins[0]!.user_id === user_id) throw conflict('The team needs at least one admin');
}

const workspaces = {
  workspace_add: define({ id: v.newId, name, ...workspaceFields }, (t, a) => {
    t.create('workspace', {
      description: '', logo_file_id: null, default_access: 'team', allow_guests: true, ...a, default_collaborator_ids: [], invite_token: null,
    });
    t.create('workspace_member', { id: `${a.id}:${t.user}`, workspace_id: a.id, user_id: t.user, role: 'admin' });
  }),

  workspace_update: define({
    id, name: opt(name), ...workspaceFields, default_collaborator_ids: opt(ids), invite_token: opt(nullable(v.secret)),
  }, (t, a) => {
    t.team(a.id, 'admin');
    for (const user_id of a.default_collaborator_ids ?? []) {
      const member = t.store.get('workspace_member', `${a.id}:${user_id}`);
      if (!member || member.role === 'guest') throw notFound('Member');
    }
    if (a.invite_token && t.store.list('workspace', { invite_token: a.invite_token }).some((w) => w.id !== a.id))
      throw conflict('The invite_token is already used');
    t.set('workspace', t.store.get('workspace', a.id)!, split(a).patch);
  }),

  workspace_delete: define(target, (t, a) => {
    t.team(a.id, 'admin');
    const before = t.store.get('workspace', a.id)!;
    const workspace_id = a.id;
    const members = t.store.list('workspace_member', { workspace_id });
    for (const project of t.store.list('project', { workspace_id })) t.deleteProject(project);
    for (const row of t.store.list('filter', { workspace_id })) t.deleteFilter(row.id);
    for (const type of ['folder', 'template', 'workspace_member'] as const)
      for (const row of t.store.list(type, { workspace_id })) t.store.remove(type, row.id);
    t.store.remove('workspace', a.id);
    t.emit('workspace.deleted', a.id, null, { before, extra: { member_ids: members.map((m) => m.user_id) } });
  }),

  workspace_member_update: define({ id, user_id: id, role: v.oneOf('admin', 'member') }, (t, a) => {
    t.team(a.id, 'admin');
    const member = t.store.get('workspace_member', `${a.id}:${a.user_id}`);
    if (!member) throw notFound('Member');
    if (a.role !== 'admin') checkLastAdmin(t, a.id, a.user_id);
    t.set('workspace_member', member, { role: a.role });
  }),

  workspace_member_remove: define({ id, user_id: id }, (t, a) => {
    t.team(a.id, 'admin');
    if (a.user_id === t.user) throw invalid('Use workspace_leave');
    if (!t.store.get('workspace_member', `${a.id}:${a.user_id}`)) throw notFound('Member');
    t.removeFromTeam(a.id, a.user_id);
  }),

  workspace_leave: define(target, (t, a) => {
    t.team(a.id, 'admin', 'member', 'guest');
    checkLastAdmin(t, a.id, t.user);
    t.removeFromTeam(a.id, t.user);
  }),
};

export const DEFINITIONS: Record<string, Definition> = {
  ...tasks, ...sections, ...projects, ...comments, ...labels, ...shared, ...reminders, ...personal, ...workspaces,
};
