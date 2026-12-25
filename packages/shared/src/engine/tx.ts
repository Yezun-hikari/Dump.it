import { dueInstant, nowContext, type NowContext } from '../dates.ts';
import { keyBetween } from '../order.ts';
import {
  LIMITS, type Command, type Completion, type DomainEvent, type EngineContext, type Entity, type EntityMap, type EntityType, type ID,
  type ISODateTime, type Project, type ProjectMember, type ProjectPref, type Section, type Store, type Task, type UserSettings,
  type WorkspaceMember, type WorkspaceRole,
} from '../types.ts';
import { can, projectRole, type ProjectAction } from './access.ts';
import { defaultSettings } from './defaults.ts';
import { Overlay } from './store.ts';
import { CommandError, hasTime, invalid } from './validate.ts';

const ROLE_ORDER = ['creator', 'admin', 'read_write', 'edit_only', 'complete_only'];

export const last = <T extends string>(keys: T[]): T | null => keys.reduce<T | null>((a, b) => (a === null || b > a ? b : a), null);
/** Oldest first; the id decides equal times, so that client and server agree. */
const byAge = (a: Entity, b: Entity) => (a.created_at + a.id < b.created_at + b.id ? -1 : 1);

export const denied = (message = 'Not allowed') => new CommandError('forbidden', message);
export const conflict = (message: string) => new CommandError('conflict', message);
export const notFound = (what: string) => new CommandError('not_found', `${what} not found`);

type New<T extends EntityType> = Omit<EntityMap[T], 'created_at' | 'updated_at' | 'rev'>;
export interface Place { project_id: ID; section_id: ID | null; parent_id: ID | null }

/** One command: buffered store, permission checks and the operations shared by several commands. */
export class Tx {
  readonly store: Overlay;
  readonly user: ID;
  readonly now: ISODateTime;
  readonly uuid: ID;
  readonly events: DomainEvent[] = [];
  readonly settings: UserSettings;

  constructor(store: Store, command: Command, ctx: EngineContext) {
    this.store = new Overlay(store);
    this.user = ctx.user_id;
    this.now = ctx.now;
    this.uuid = command.uuid;
    this.settings = store.get('user_settings', ctx.user_id) ?? defaultSettings(ctx.user_id, 'en', 'UTC');
  }

  clock(at: ISODateTime = this.now): NowContext {
    return nowContext(at, this.settings);
  }

  // ---------- writing ----------
  create<T extends EntityType>(type: T, row: New<T>): EntityMap[T] {
    if (this.store.get(type, row.id)) throw conflict(`This ${type} id already exists`);
    const entity = { ...row, rev: 0, created_at: this.now, updated_at: this.now } as unknown as EntityMap[T];
    this.store.put(type, entity);
    return entity;
  }

  set<T extends EntityType>(type: T, before: EntityMap[T], patch: Partial<EntityMap[T]>): EntityMap[T] {
    const after = { ...before, ...patch, updated_at: this.now };
    this.store.put(type, after);
    return after;
  }

  emit(type: DomainEvent['type'], object_id: ID, project_id: ID | null, rest: Pick<DomainEvent, 'before' | 'after' | 'extra'> = {}) {
    this.events.push({ type, object_id, project_id, ...rest });
  }

  // ---------- access ----------
  /** Strangers get not_found, so that they cannot probe for ids. */
  project(id: ID, action: ProjectAction, archivedToo = false): Project {
    const project = this.store.get('project', id);
    const role = projectRole(this.store, id, this.user);
    if (!project || !role) throw notFound('Project');
    if (!can(role, action)) throw denied(`Your role in this project does not allow this`);
    if (!archivedToo && (project.is_archived || this.store.get('project_pref', `${id}:${this.user}`)?.is_archived))
      throw conflict('The project is archived');
    return project;
  }

  task(id: ID, action: ProjectAction): Task {
    const task = this.store.get('task', id);
    if (!task || !projectRole(this.store, task.project_id, this.user)) throw notFound('Task');
    this.project(task.project_id, action);
    return task;
  }

  openTask(id: ID, action: ProjectAction): Task {
    const task = this.task(id, action);
    if (task.checked) throw conflict('The task is completed');
    return task;
  }

  section(id: ID, action: ProjectAction): Section {
    const section = this.store.get('section', id);
    if (!section || !projectRole(this.store, section.project_id, this.user)) throw notFound('Section');
    this.project(section.project_id, action);
    return section;
  }

  team(id: ID, ...roles: WorkspaceRole[]): WorkspaceMember {
    const member = this.store.get('workspace_member', `${id}:${this.user}`);
    if (!member || !this.store.get('workspace', id)) throw notFound('Workspace');
    if (!roles.includes(member.role)) throw denied('Your role in this team does not allow this');
    return member;
  }

  isMember(project_id: ID, user_id: ID): boolean {
    return this.store.get('project_member', `${project_id}:${user_id}`) !== undefined;
  }

  /** Tasks can only be assigned to members, and only where there is somebody to share with. */
  canAssign(project_id: ID, user_id: ID): boolean {
    return this.isMember(project_id, user_id) && (this.store.get('project', project_id)!.workspace_id !== null
      || this.store.list('project_member', { project_id }).length > 1);
  }

  // ---------- order ----------
  endKey(rows: { order_key: string }[]): string {
    return keyBetween(last(rows.map((r) => r.order_key)), null);
  }

  /** Key directly after `row` among its siblings. */
  keyAfter(row: { order_key: string }, siblings: { order_key: string }[]): string {
    const next = siblings.map((s) => s.order_key).filter((k) => k > row.order_key).sort()[0] ?? null;
    return keyBetween(row.order_key, next);
  }

  /** Open tasks only: clients do not have the completed ones, and both sides must get the same key. */
  siblings({ project_id, section_id, parent_id }: Place): Task[] {
    return parent_id !== null
      ? this.store.list('task', { parent_id, checked: false })
      : this.store.list('task', { project_id, checked: false }).filter((t) => t.parent_id === null && t.section_id === section_id);
  }

  sections(project_id: ID): Section[] {
    return this.store.list('section', { project_id });
  }

  prefRoots(user_id: ID): ProjectPref[] {
    return this.store.list('project_pref', { user_id, parent_id: null });
  }

  // ---------- tasks ----------
  /** The task and everything below it, parents before children. */
  subtree(task: Task): Task[] {
    const all = [task];
    for (const t of all) all.push(...this.store.list('task', { parent_id: t.id }));
    return all;
  }

  depth(task: Task): number {
    let depth = 0;
    for (let t = task; t.parent_id !== null; depth++) t = this.store.get('task', t.parent_id)!;
    return depth;
  }

  /** Exactly one of the fields decides where a task goes; the others must fit. */
  place(a: { project_id?: ID | undefined; section_id?: ID | null | undefined; parent_id?: ID | null | undefined }, action: ProjectAction): Place {
    let place: Place;
    if (a.parent_id != null) {
      const parent = this.openTask(a.parent_id, action);
      place = { project_id: parent.project_id, section_id: parent.section_id, parent_id: parent.id };
    } else if (a.section_id != null) {
      const section = this.section(a.section_id, action);
      if (section.is_archived) throw conflict('The section is archived');
      place = { project_id: section.project_id, section_id: section.id, parent_id: null };
    } else {
      const project_id = a.project_id ?? this.store.list('project', { owner_id: this.user, is_inbox: true })[0]?.id;
      if (!project_id) throw notFound('Inbox');
      this.project(project_id, action);
      return { project_id, section_id: null, parent_id: null };
    }
    if (a.project_id !== undefined && a.project_id !== place.project_id) throw invalid('project_id does not fit the target');
    if (a.section_id != null && a.section_id !== place.section_id) throw invalid('section_id does not fit the parent task');
    return place;
  }

  checkDepth(parent_id: ID | null, tasks: Task[]) {
    if (parent_id === null) return;
    const root = this.depth(tasks[0]!);
    const height = Math.max(...tasks.map((t) => this.depth(t))) - root;
    if (this.depth(this.store.get('task', parent_id)!) + 1 + height > LIMITS.max_task_depth)
      throw new CommandError('limit', `Tasks can only be nested ${LIMITS.max_task_depth} levels deep`);
  }

  /** Between projects of two teams, or out of a team, nothing may move. */
  checkTeamBorder(from: Project, to: Project) {
    if (from.workspace_id !== null && from.workspace_id !== to.workspace_id) throw denied('Tasks and sections cannot leave their team');
  }

  /** Moves whole subtrees into a section, together with everything that hangs on the tasks. */
  relocate(tasks: Task[], project_id: ID, section_id: ID | null) {
    for (const task of tasks) {
      const patch: Partial<Task> = { project_id, section_id };
      if (task.project_id !== project_id) {
        if (task.assignee_id !== null && !this.canAssign(project_id, task.assignee_id)) patch.assignee_id = patch.assigned_by_id = null;
        const where = { task_id: task.id };
        for (const row of this.store.list('comment', where))
          this.set('comment', row, { project_id, notify_user_ids: row.notify_user_ids.filter((u) => this.isMember(project_id, u)) });
        for (const row of this.store.list('completion', where)) this.set('completion', row, { project_id });
        for (const row of this.store.list('reminder', where)) {
          if (this.isMember(project_id, row.user_id)) this.set('reminder', row, { project_id });
          else this.store.remove('reminder', row.id);
        }
        for (const row of this.store.list('day_order', where))
          if (!this.isMember(project_id, row.user_id)) this.store.remove('day_order', row.id);
      }
      this.set('task', this.store.get('task', task.id)!, patch);
    }
  }

  deleteTask(task: Task) {
    for (const type of ['comment', 'completion', 'reminder', 'day_order'] as const)
      for (const row of this.store.list(type, { task_id: task.id })) this.store.remove(type, row.id);
    this.store.remove('task', task.id);
  }

  completeTask(task: Task, completed_at: ISODateTime, extra?: Record<string, unknown>) {
    const after = this.set('task', task, {
      checked: true, completed_at, completed_by_id: this.user, completed_count: task.completed_count + 1,
    });
    this.addCompletion(task, completed_at, false);
    this.emit('task.completed', task.id, task.project_id, { before: task, after, ...(extra && { extra }) });
  }

  addCompletion(task: Task, completed_at: ISODateTime, is_occurrence: boolean): Completion {
    return this.create('completion', {
      id: `${this.uuid}:${task.id}`, project_id: task.project_id, task_id: task.id, user_id: this.user, completed_at,
      content: task.content, priority: task.priority, due: task.due, is_occurrence,
    });
  }

  uncompleteTask(task: Task, order_key: string) {
    const after = this.set('task', task, {
      checked: false, completed_at: null, completed_by_id: null, completed_count: Math.max(0, task.completed_count - 1), order_key,
    });
    const completion = this.lastCompletion(task.id);
    if (completion) this.store.remove('completion', completion.id);
    this.emit('task.uncompleted', task.id, task.project_id, { before: task, after });
  }

  lastCompletion(task_id: ID): Completion | undefined {
    return this.store.list('completion', { task_id, is_occurrence: false })
      .sort((a, b) => (a.completed_at + a.id < b.completed_at + b.id ? 1 : -1))[0];
  }

  /** A task that gets a time gets the automatic reminder. Reminders stay when the time goes away, so undo loses nothing. */
  autoReminder(task: Task) {
    const minute_offset = this.settings.auto_reminder;
    if (minute_offset === null || !hasTime(task.due)) return;
    if (this.store.list('reminder', { task_id: task.id, user_id: this.user, is_auto: true }).length) return;
    const fires = dueInstant(task.due!, this.settings.timezone) - minute_offset * 60_000;
    if (!task.due!.is_recurring && fires < Date.parse(this.now)) return;
    this.create('reminder', {
      id: `${this.uuid}:${task.id}`, user_id: this.user, task_id: task.id, project_id: task.project_id, type: 'relative',
      minute_offset, due: null, is_auto: true, is_urgent: false, location: null, fired_at: null,
    });
  }

  /** Id of a copy: chosen by the client; derived for rows the client did not know about. */
  copyId(id: ID, new_ids: Record<ID, ID>): ID {
    return Object.hasOwn(new_ids, id) ? new_ids[id]! : `${this.uuid}:${id}`;
  }

  /** Copies the open part of a subtree. */
  copyTasks(root: Task, place: Place, order_key: string, new_ids: Record<ID, ID>) {
    const copied = new Set<ID>();
    for (const task of this.subtree(root)) {
      if (task.checked || (task !== root && !copied.has(task.parent_id!))) continue;
      copied.add(task.id);
      const assigned = task.assignee_id !== null && this.canAssign(place.project_id, task.assignee_id);
      const copy = this.create('task', {
        ...task, id: this.copyId(task.id, new_ids), project_id: place.project_id, section_id: place.section_id,
        parent_id: task === root ? place.parent_id : this.copyId(task.parent_id!, new_ids),
        order_key: task === root ? order_key : task.order_key,
        assignee_id: assigned ? task.assignee_id : null, assigned_by_id: assigned ? this.user : null, created_by_id: this.user,
        comment_count: 0, postponed_count: 0, completed_count: 0,
      });
      this.autoReminder(copy);
      this.emit('task.added', copy.id, copy.project_id, { after: copy, extra: { duplicate_of: task.id } });
    }
  }

  /** Copies a section with its open tasks. */
  copySection(section: Section, project_id: ID, fields: { name: string; order_key: string }, new_ids: Record<ID, ID>) {
    const copy = this.create('section', { ...section, ...fields, id: this.copyId(section.id, new_ids), project_id });
    this.emit('section.added', copy.id, project_id, { after: copy });
    for (const task of this.siblings({ project_id: section.project_id, section_id: section.id, parent_id: null }))
      this.copyTasks(task, { project_id, section_id: copy.id, parent_id: null }, task.order_key, new_ids);
  }

  copyName(name: string, max: number): string {
    return `${this.settings.lang === 'de' ? 'Kopie von' : 'Copy of'} ${name}`.slice(0, max).trim();
  }

  // ---------- project tree and members ----------
  /** Projects below this one in the personal tree of the acting user, parents first. */
  subprojects(project_id: ID): ID[] {
    const all = [project_id];
    for (const parent_id of all) all.push(...this.store.list('project_pref', { parent_id, user_id: this.user }).map((p) => p.project_id));
    return all.slice(1);
  }

  setPref(project_id: ID, user_id: ID, patch: Partial<ProjectPref>): ProjectPref {
    const id = `${project_id}:${user_id}`;
    const old = this.store.get('project_pref', id);
    if (old) return this.set('project_pref', old, patch);
    return this.create('project_pref', {
      id, project_id, user_id, parent_id: null, order_key: this.endKey(this.prefRoots(user_id)),
      is_favorite: false, is_collapsed: false, is_archived: false, ...patch,
    });
  }

  addMember(project_id: ID, user_id: ID, role: ProjectMember['role'], pref: Partial<ProjectPref> = {}) {
    this.create('project_member', { id: `${project_id}:${user_id}`, project_id, user_id, role });
    this.setPref(project_id, user_id, pref);
  }

  /** Children of a project that left the tree(s) become root projects. */
  detachChildren(project_id: ID, user_id?: ID) {
    for (const pref of this.store.list('project_pref', user_id ? { parent_id: project_id, user_id } : { parent_id: project_id }))
      this.set('project_pref', pref, { parent_id: null, order_key: this.endKey(this.prefRoots(pref.user_id)) });
  }

  removeMember(project: Project, user_id: ID) {
    const project_id = project.id;
    const member = this.store.get('project_member', `${project_id}:${user_id}`)!;
    for (const task of this.store.list('task', { project_id, assignee_id: user_id }))
      this.set('task', task, { assignee_id: null, assigned_by_id: null });
    for (const type of ['reminder', 'view_options'] as const)
      for (const row of this.store.list(type, { project_id, user_id })) this.store.remove(type, row.id);
    for (const row of this.store.list('day_order', { user_id }))
      if (this.store.get('task', row.task_id)?.project_id === project_id) this.store.remove('day_order', row.id);
    this.detachChildren(project_id, user_id);
    this.store.remove('project_pref', member.id);
    this.store.remove('project_member', member.id);
    if (member.role === 'creator') this.appointCreator(project);
    this.dropGuest(project.workspace_id, user_id);
  }

  /** A project always has a creator: the member with the highest role, else an admin of the team. */
  private appointCreator(project: Project) {
    const [heir] = this.store.list('project_member', { project_id: project.id })
      .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || byAge(a, b));
    let owner_id = heir?.user_id;
    if (heir) this.set('project_member', heir, { role: 'creator' });
    else if (project.workspace_id !== null) {
      owner_id = this.store.list('workspace_member', { workspace_id: project.workspace_id, role: 'admin' }).sort(byAge)[0]?.user_id;
      if (owner_id) this.addMember(project.id, owner_id, 'creator');
    }
    if (owner_id) this.set('project', project, { owner_id });
  }

  /** Guests belong to a team only through its projects. */
  dropGuest(workspace_id: ID | null, user_id: ID) {
    if (workspace_id === null) return;
    const guest = this.store.get('workspace_member', `${workspace_id}:${user_id}`);
    if (guest?.role !== 'guest') return;
    if (!this.store.list('project', { workspace_id }).some((p) => this.isMember(p.id, user_id))) this.store.remove('workspace_member', guest.id);
  }

  deleteSection(section: Section) {
    for (const task of this.store.list('task', { project_id: section.project_id, section_id: section.id })) this.deleteTask(task);
    this.store.remove('section', section.id);
  }

  deleteProject(project: Project) {
    const project_id = project.id;
    this.detachChildren(project_id);
    for (const task of this.store.list('task', { project_id })) this.deleteTask(task);
    const members = this.store.list('project_member', { project_id }).map((m) => m.user_id);
    for (const type of ['section', 'comment', 'completion', 'reminder', 'project_member', 'project_pref', 'view_options'] as const)
      for (const row of this.store.list(type, { project_id })) this.store.remove(type, row.id);
    this.store.remove('project', project_id);
    for (const user_id of members) this.dropGuest(project.workspace_id, user_id);
    this.emit('project.deleted', project_id, project_id, { before: project, extra: { member_ids: members } });
  }

  removeFromTeam(workspace_id: ID, user_id: ID) {
    const member = this.store.get('workspace_member', `${workspace_id}:${user_id}`)!;
    this.store.remove('workspace_member', member.id);
    for (const project of this.store.list('project', { workspace_id })) if (this.isMember(project.id, user_id)) this.removeMember(project, user_id);
    const workspace = this.store.get('workspace', workspace_id)!;
    this.set('workspace', workspace, {
      default_collaborator_ids: workspace.default_collaborator_ids.filter((u) => u !== user_id),
      // Otherwise the link would bring them back. Guests never see it.
      ...(member.role !== 'guest' && { invite_token: null }),
    });
    this.emit('workspace.member_removed', workspace_id, null, { before: member, extra: { user_id } });
  }

  deleteFilter(filter_id: ID) {
    for (const row of this.store.list('view_options', { view: `filter:${filter_id}` })) this.store.remove('view_options', row.id);
    this.store.remove('filter', filter_id);
  }
}
