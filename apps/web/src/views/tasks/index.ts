/**
 * Reusable parts of the task views. Signatures are fixed:
 * - TaskList({ tasks, options, context }): rows of any set of tasks with grouping, sorting, selection, menu and drag and drop.
 *   `context`: { view, project_id?, readonly? }. `project_id` = the project view with sections, indents and manual order.
 * - TaskItem({ task, context?, depth?, showProject? }): one row.
 * - useSelection(): { ids, toggle(id), extendTo(id, order), set(ids), clear() }.
 * - TaskMenu({ ids, anchor, onClose }): context menu for one or several tasks.
 * - QuickTaskCheckbox({ task }): the tick of a task, with all rules of completing and reopening.
 */
export { TaskList } from './TaskList.tsx';
export { TaskItem } from './TaskItem.tsx';
export { useSelection } from './selection.ts';
export { TaskMenu } from './TaskMenu.tsx';
export { QuickTaskCheckbox } from './Checkbox.tsx';
export type { TaskContext, TaskViewProps } from './context.ts';
