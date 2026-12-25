import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { projectRole, can, type ID, type Priority } from '@dumpit/shared';
import { dispatch, useVersion } from '../../lib/hooks.ts';
import { getClient } from '../../lib/session.ts';
import type { Anchor } from '../../ui/index.ts';
import {
  AssigneePicker, DatePopover, DeadlinePopover, LabelPopover, PriorityMenu, ProjectPicker, reminderCommands, ReminderPopover, type ReminderValue,
} from '../task/index.ts';
import { assign, moveToProject, setDate, setDeadline, setLabels, setPriority, tasksById } from './actions.ts';
import { TaskMenu, type MenuExtras } from './TaskMenu.tsx';

export type PickKind = 'date' | 'deadline' | 'priority' | 'labels' | 'assign' | 'reminders' | 'move';

/** Same value in all tasks, otherwise the fallback. */
function common<T, F>(values: T[], fallback: F): T | F {
  const first = JSON.stringify(values[0]);
  return values.length && values.every((x) => JSON.stringify(x) === first) ? values[0]! : fallback;
}

/** One of the pickers for one or several tasks; saves every choice. */
export function TaskPicker({ kind, ids, anchor, onClose }: { kind: PickKind; ids: ID[]; anchor: Anchor; onClose(): void }) {
  const { store, user_id } = getClient();
  useVersion('task', 'reminder');
  const tasks = tasksById(ids);
  const first = tasks[0];
  if (!first) return null;
  const props = { anchor, onClose };
  switch (kind) {
    case 'date': return <DatePopover {...props} value={common(tasks.map(({ due, duration }) => ({ due, duration })), { due: null, duration: null })} onChange={(v) => setDate(ids, v)} />;
    case 'deadline': return <DeadlinePopover {...props} value={common(tasks.map((x) => x.deadline), null)} due={common(tasks.map((x) => x.due), null)} onChange={(v) => setDeadline(ids, v)} />;
    case 'priority': return <PriorityMenu {...props} value={common<Priority, null>(tasks.map((x) => x.priority), null)} onChange={(v) => { if (v) setPriority(ids, v); }} />;
    case 'labels': {
      const value = first.labels.filter((l) => tasks.every((x) => x.labels.includes(l)));
      return <LabelPopover {...props} value={value} onChange={(v) => setLabels(ids, value, v)} />;
    }
    case 'assign': return <AssigneePicker {...props} project_id={first.project_id} value={common(tasks.map((x) => x.assignee_id), null)} onChange={(v) => assign(ids, v)} />;
    case 'move': return <ProjectPicker {...props} value={common(tasks.map(({ project_id, section_id }) => ({ project_id, section_id })), null)} onChange={(v) => { if (v) moveToProject(ids, v); }} />;
    case 'reminders': {
      const value: ReminderValue[] = store.list('reminder', { task_id: first.id, user_id });
      return <ReminderPopover {...props} due={first.due} project_id={first.project_id} value={value} onChange={(v) => {
        const commands = reminderCommands(first.id, value, v);
        if (commands.length) dispatch(commands);
      }} />;
    }
  }
}

export const mayEdit = (project_id: ID, action: 'edit_task' | 'add_task' | 'delete_task' | 'manage_sections' | 'edit_project' = 'edit_task'): boolean => {
  const { store, user_id } = getClient();
  const role = projectRole(store, project_id, user_id);
  return !!role && can(role, action);
};

export interface Host { pick(kind: PickKind, ids: ID[], anchor: Anchor): void; menu(ids: ID[], anchor: Anchor): void }
const HostContext = createContext<Host | null>(null);
export const useHost = () => useContext(HostContext);

/** Shows menus and pickers for the rows below it, outside of the rows so that they survive when a row moves. */
export function HostProvider({ children, extras }: { children: ReactNode; extras?: (ids: ID[]) => MenuExtras }) {
  const [open, setOpen] = useState<{ kind: PickKind | 'menu'; ids: ID[]; anchor: Anchor } | null>(null);
  const host = useMemo<Host>(() => ({
    pick: (kind, ids, anchor) => setOpen({ kind, ids, anchor }),
    menu: (ids, anchor) => setOpen({ kind: 'menu', ids, anchor }),
  }), []);
  const close = () => setOpen(null);
  return (
    <HostContext value={host}>
      {children}
      {open && (open.kind === 'menu'
        ? <TaskMenu key={open.ids.join()} ids={open.ids} anchor={open.anchor} extras={extras?.(open.ids)} onClose={close} />
        : <TaskPicker kind={open.kind} ids={open.ids} anchor={open.anchor} onClose={close} />)}
    </HostContext>
  );
}
