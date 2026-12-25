import type { Command, DomainEvent, EngineContext, EntityMap, ID, Store, Task } from '../types.ts';
import { can, projectRole } from './access.ts';
import { DEFINITIONS, labelledTasks } from './commands.ts';
import { Overlay } from './store.ts';
import { Tx } from './tx.ts';
import { CommandError, parse, uuid } from './validate.ts';

export { MemoryStore } from './store.ts';
export { defaultSettings } from './defaults.ts';
export { can, projectRole, type ProjectAction } from './access.ts';
export { CommandError };

export const COMMANDS: string[] = Object.keys(DEFINITIONS);

function prepare(store: Store, command: Command, ctx: EngineContext) {
  if (typeof command.type !== 'string' || !Object.hasOwn(DEFINITIONS, command.type))
    throw new CommandError('unknown_command', `Unknown command ${String(command.type).slice(0, 50)}`);
  uuid(command.uuid, 'uuid');
  const { spec, run } = DEFINITIONS[command.type]!;
  const t = new Tx(store, command, ctx);
  return { t, run, args: parse(command.args, typeof spec === 'function' ? spec(t) : spec) };
}

/** Runs one command. When it throws, the store is unchanged. */
export function execute(store: Store, command: Command, ctx: EngineContext): { events: DomainEvent[] } {
  const { t, run, args } = prepare(store, command, ctx);
  run(t, args as never);
  t.store.commit();
  return { events: t.events };
}

/** Commands that undo `command`. Call BEFORE execute; [] = cannot be undone. */
export function inverse(store: Store, command: Command, ctx: EngineContext): Command[] {
  try {
    const { t, args } = prepare(store, command, ctx);
    const commands = undo(t, command.type, args as Values)
      .map(([type, undoArgs], n) => ({ uuid: `${command.uuid}-u${n}`, type, args: undoArgs }));
    // Not everything has a way back (a task cannot leave a team again), so try it before anybody is offered an undo.
    const trial = new Overlay(store);
    if (commands.length) for (const c of [command, ...commands]) execute(trial, c, ctx);
    return commands;
  } catch (error) {
    if (error instanceof CommandError) return []; // an error of the command itself is reported by execute
    throw error;
  }
}

type Values = Record<string, unknown> & { id: ID; items: { id: ID }[] };
type Undo = [type: string, args: Record<string, unknown>][];

const UPDATED = {
  task_update: 'task', section_update: 'section', project_update: 'project', comment_update: 'comment', label_update: 'label',
  filter_update: 'filter', folder_update: 'folder', reminder_update: 'reminder', template_update: 'template', workspace_update: 'workspace',
} as const satisfies Record<string, keyof EntityMap>;

/** The current values of the given fields. */
const pick = (row: object, fields: object) =>
  Object.fromEntries(Object.keys(fields).map((key) => [key, (row as Record<string, unknown>)[key]]));

function undo(t: Tx, type: string, args: Values): Undo {
  const { store, user } = t;
  const { id, ...fields } = args;

  if (Object.hasOwn(UPDATED, type)) {
    const row = store.get(UPDATED[type as keyof typeof UPDATED], id);
    if (!row) return [];
    const old: Record<string, unknown> = { id, ...pick(row, fields) };
    if (type === 'project_update') {
      const { access, public_token } = row as EntityMap['project'];
      if (access !== 'public') delete old.public_token;
      else if ('access' in fields) old.public_token = public_token;
    }
    if (type === 'filter_update' && 'is_favorite' in fields) {
      const filter = row as EntityMap['filter'];
      if (filter.workspace_id !== null) old.is_favorite = (filter.favorite_user_ids ?? []).includes(user);
    }
    // Tasks that already have the new label could not be told apart afterwards.
    if (type === 'label_update' && typeof args.name === 'string' && labelledTasks(t, args.name).length) return [];
    return [[type, old], ...(typeof args.name === 'string' ? restoreReferences(t, type, args) : [])];
  }

  switch (type) {
    case 'task_complete': {
      const task = store.get('task', id);
      if (!task || task.checked) return [];
      const preview = new Tx(store, { uuid: t.uuid, type, args }, { user_id: user, now: t.now, client: 'web' });
      DEFINITIONS[type]!.run(preview, args as never);
      const event = preview.events.find((e) => e.object_id === id);
      if (!event) return []; // the client had an old date
      if (event.extra?.is_occurrence) {
        // A sub-task without a completion row cannot be ticked again, the rest still can.
        const subtask_ids = (event.extra.reset_ids as ID[]).filter((sub) => t.lastCompletion(sub));
        return [['restore_occurrence', { id, completion_id: event.extra.completion_id, subtask_ids }]];
      }
      return t.subtree(task).filter((s) => !s.checked).map((s) => ['task_uncomplete', { id: s.id, order_key: s.order_key }]);
    }

    case 'task_uncomplete': {
      const task = store.get('task', id);
      if (!task?.checked || (task.section_id !== null && store.get('section', task.section_id)?.is_archived)) return [];
      const reopened: Task[] = [task];
      for (let up = task.parent_id; up !== null; ) {
        const parent = store.get('task', up);
        if (!parent) return []; // clients do not have every completed task, so what else will be reopened is unknown
        if (parent.checked) reopened.push(parent);
        up = parent.parent_id;
      }
      if (reopened.some((r) => r.content.startsWith('* '))) return [];
      return [
        ...reopened.map((r): Undo[number] => ['task_complete', { id: r.id, completed_at: r.completed_at ?? t.now, forever: true }]),
        // Who may only complete tasks may not sort them; then the place changes, the rest is undone.
        ...(can(projectRole(store, task.project_id, user)!, 'edit_task')
          ? [['task_reorder', { items: reopened.map((r) => ({ id: r.id, order_key: r.order_key })) }] satisfies Undo[number]] : []),
      ];
    }

    case 'restore_occurrence':
      return [];

    case 'task_postpone': {
      const due = store.get('task', id)?.due;
      return due ? [['restore_occurrence', { id, due }]] : [];
    }

    case 'task_move': {
      const task = store.get('task', id);
      if (!task) return [];
      const { project_id, section_id, parent_id, order_key } = task;
      const back = parent_id !== null ? { parent_id } : section_id !== null ? { section_id } : { project_id };
      return [['task_move', { id, ...back, order_key }], ...reassign(t, type, args, t.subtree(task))];
    }

    case 'section_move': {
      const section = store.get('section', id);
      if (!section) return [];
      const { project_id, order_key } = section;
      return [['section_move', { id, project_id, order_key }], ...reassign(t, type, args, store.list('task', { project_id, section_id: id }))];
    }

    case 'task_reorder':
    case 'section_reorder': {
      const rows = args.items.map((item) => store.get(type === 'task_reorder' ? 'task' : 'section', item.id));
      return rows.some((row) => !row) ? [] : [[type, { items: rows.map((row) => ({ id: row!.id, order_key: row!.order_key })) }]];
    }

    case 'task_day_reorder':
      return [[type, {
        items: args.items.map((item) => ({ id: item.id, order_key: store.get('day_order', `${item.id}:${user}`)?.order_key ?? null })),
      }]];

    case 'project_pref_update': {
      const pref = store.get('project_pref', `${id}:${user}`);
      return pref ? [[type, { id, ...pick(pref, fields), ...('parent_id' in fields && { order_key: pref.order_key }) }]] : [];
    }

    case 'label_delete':
    case 'label_delete_shared': {
      const label = type === 'label_delete' ? store.get('label', id) : null;
      if (label === undefined) return [];
      const name = label?.name ?? String(args.name);
      const view = store.get('view_options', `label:${name}:${user}`);
      return [
        ...(label ? [['label_add', pick(label, { id, name, color: 0, order_key: 0, is_favorite: 0 })] satisfies Undo[number]] : []),
        ...(args.cascade === false ? [] : [
          ...labelledTasks(t, name).map((task): Undo[number] => ['task_update', { id: task.id, labels: task.labels }]),
          ...(view ? [['view_options_set', { view: view.view, ...viewFields(view) }] satisfies Undo[number]] : []),
        ]),
      ];
    }

    case 'settings_update':
      return [[type, pick(t.settings, args)]];

    case 'view_options_set':
    case 'view_options_reset': {
      const { view, everyone } = args;
      const row = store.get('view_options', `${view}:${everyone ? 'default' : user}`);
      const key = { view, ...(everyone !== undefined && { everyone }) };
      if (!row) return type === 'view_options_set' ? [['view_options_reset', key]] : [];
      return [['view_options_set', { ...key, ...viewFields(row) }]];
    }
  }
  return [];
}

const viewFields = ({ layout, group_by, sort_by, sort_dir, show_completed, filter, calendar, table }: EntityMap['view_options']) =>
  ({ layout, group_by, sort_by, sort_dir, show_completed, filter, calendar, table });

/** Renaming back is not enough when a filter already contained the new name. */
function restoreReferences(t: Tx, type: string, args: Values): Undo {
  const { user, store } = t;
  const filters = store.list('filter', { user_id: user, workspace_id: null });
  const { home_view, nav_bar } = t.settings;
  DEFINITIONS[type]!.run(t, args as never);
  const settings = store.get('user_settings', user);
  return [
    ...filters.filter((f) => type !== 'filter_update' && store.get('filter', f.id)!.query !== f.query)
      .map((f): Undo[number] => ['filter_update', { id: f.id, query: f.query }]),
    ...(settings && (settings.home_view !== home_view || settings.nav_bar.join() !== nav_bar.join())
      ? [['settings_update', { home_view, nav_bar }] satisfies Undo[number]] : []),
  ];
}

/** Moving to another project unassigns people who are not there; moving back has to assign them again. */
function reassign(t: Tx, type: string, args: Values, tasks: Task[]): Undo {
  DEFINITIONS[type]!.run(t, args as never);
  return tasks
    .filter((task) => !task.checked && task.assignee_id !== t.store.get('task', task.id)!.assignee_id)
    .map((task) => ['task_update', { id: task.id, assignee_id: task.assignee_id }]);
}
