import { addDays, dueLocal, type Deadline, type ID, type Priority, type Task } from '@dumpit/shared';
import { getLang, t, type MessageKey } from '../../i18n/index.ts';
import { publicUrl } from '../../lib/api.ts';
import { dispatch, getSettings, type CommandInput } from '../../lib/hooks.ts';
import { byOrder } from '../../lib/order.ts';
import { platform } from '../../lib/platform.ts';
import { navigate, routePath } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { createValue } from '../../lib/store.ts';
import { toast } from '../../lib/toast.ts';
import { confirm } from '../../ui/index.ts';
import { hasTime, newLabels, onDate } from '../task/logic.ts';
import type { DateValue, ProjectValue } from '../task/types.ts';
import { childMap, moveCommands, rootsOf, subtree, type Block } from './model.ts';
import { selection } from './selection.ts';

export const tasksById = (ids: Iterable<ID>): Task[] => [...ids].flatMap((id) => getClient().store.get('task', id) ?? []);
const open = (ids: Iterable<ID>) => tasksById(ids).filter((x) => !x.checked);
export const isHeading = (task: Pick<Task, 'content'>) => task.content.startsWith('* ');
export const title = (task: Pick<Task, 'content'>) => task.content.replace(/^\* /, '');
const today = () => { const { timezone } = getSettings(); return new Date().toLocaleDateString('sv-SE', { timeZone: timezone }); };

/** Completed tasks stay in the list for the length of the animation. */
export const leaving = createValue<ReadonlyMap<ID, Task>>(new Map());
const LEAVE_MS = 350;

let audio: AudioContext | undefined;
function chime() {
  if (!getSettings().sound || typeof AudioContext === 'undefined') return;
  audio ??= new AudioContext();
  void audio.resume();
  [[660, 0], [990, 0.09]].forEach(([hertz, delay]) => {
    const tone = audio!.createOscillator();
    const gain = audio!.createGain();
    const at = audio!.currentTime + delay!;
    tone.frequency.value = hertz!;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.12, at + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
    tone.connect(gain).connect(audio!.destination);
    tone.start(at);
    tone.stop(at + 0.26);
  });
}

export function complete(ids: Iterable<ID>, options: { forever?: boolean; reset_subtasks?: boolean } = {}): void {
  const tasks = rootsOf(ids, getClient().store).filter((x) => !x.checked && !isHeading(x));
  if (!tasks.length) return;
  const { ids: all } = subtree(tasks.map((x) => x.id), childMap(getClient().store.list('task', { project_id: tasks[0]!.project_id, checked: false })));
  const shown = new Map(tasksById(all).map((x) => [x.id, x]));
  if (!dispatch(tasks.map((x) => ({ type: 'task_complete', args: { id: x.id, ...options } })), { toast: t('tasks.completed_n', { n: tasks.length }) })) return;
  chime();
  leaving.set(new Map([...leaving.get(), ...shown]));
  setTimeout(() => leaving.set(new Map([...leaving.get()].filter(([id]) => !shown.has(id)))), LEAVE_MS);
}
export function reopen(ids: Iterable<ID>): void {
  const tasks = tasksById(ids).filter((x) => x.checked);
  if (tasks.length) dispatch(tasks.map((x) => ({ type: 'task_uncomplete', args: { id: x.id } })), { toast: t('tasks.reopened_n', { n: tasks.length }) });
}

function update(ids: Iterable<ID>, patch: (task: Task) => Record<string, unknown> | null, message: MessageKey): boolean {
  const commands = open(ids).flatMap((x) => { const args = patch(x); return args ? [{ type: 'task_update', args: { id: x.id, ...args } }] : []; });
  return commands.length > 0 && dispatch(commands, { toast: t(message, { n: commands.length }) });
}
/** One task gets exactly the chosen date. Several keep their own time and rule when only a day was chosen. */
export function setDate(ids: ID[], { due, duration }: DateValue): void {
  const { timezone } = getSettings();
  const day = due && !hasTime(due) && !due.is_recurring && ids.length > 1 ? due.date : null;
  update(ids, (x) => (day ? { due: onDate(x.due, day, getLang(), timezone) } : { due, duration }), due ? 'tasks.scheduled_n' : 'tasks.date_removed_n');
}
export const moveToDay = (ids: Iterable<ID>, day: string) =>
  update(ids, (x) => ({ due: onDate(x.due, day, getLang(), getSettings().timezone) }), 'tasks.scheduled_n');
export const moveToToday = (ids: Iterable<ID>) => moveToDay(ids, today());
export const moveToTomorrow = (ids: Iterable<ID>) => moveToDay(ids, addDays(today(), 1));
export function removeDate(ids: Iterable<ID>) { update(ids, (x) => (x.due ? { due: null } : null), 'tasks.date_removed_n'); }
export function setDeadline(ids: Iterable<ID>, deadline: Deadline | null) {
  update(ids, (x) => (deadline || x.deadline ? { deadline } : null), deadline ? 'tasks.deadline_set_n' : 'tasks.deadline_removed_n');
}
export function setPriority(ids: Iterable<ID>, priority: Priority) { update(ids, (x) => (x.priority === priority ? null : { priority }), 'tasks.priority_set_n'); }
export function assign(ids: Iterable<ID>, assignee_id: ID | null) {
  update(ids, (x) => (x.assignee_id === assignee_id ? null : { assignee_id }), assignee_id ? 'tasks.assigned_n' : 'tasks.unassigned_n');
}
/** Adds and removes what changed between the two lists; other labels of the tasks stay. */
export function setLabels(ids: Iterable<ID>, before: string[], after: string[]): void {
  const { store, user_id } = getClient();
  const [added, removed] = [after.filter((l) => !before.includes(l)), before.filter((l) => !after.includes(l))];
  if (!added.length && !removed.length) return;
  dispatch([
    ...newLabels(store, user_id, added),
    ...open(ids).map((x) => ({ type: 'task_update', args: { id: x.id, labels: [...new Set([...x.labels, ...added])].filter((l) => !removed.includes(l)) } })),
  ]);
}
export function moveToProject(ids: Iterable<ID>, { project_id, section_id }: ProjectValue): void {
  const { store } = getClient();
  const roots = rootsOf(ids, store).filter((x) => !x.checked);
  const commands = moveCommands(roots, { project_id, section_id, parent_id: null }, store);
  if (!commands.length) return;
  const name = section_id ? store.get('section', section_id)?.name : undefined;
  const project = store.get('project', project_id);
  const place = [project?.is_inbox ? t('views.inbox') : project?.name, name].filter(Boolean).join(' / ');
  dispatch(commands, { toast: t('tasks.moved_n', { n: roots.length, place }) });
}
export function postpone(ids: Iterable<ID>): void {
  const tasks = open(ids).filter((x) => x.due);
  if (tasks.length) dispatch(tasks.map((x) => ({ type: 'task_postpone', args: { id: x.id } })), { toast: t('tasks.postponed_n', { n: tasks.length }) });
}
export async function remove(ids: Iterable<ID>): Promise<void> {
  const tasks = rootsOf(ids, getClient().store);
  if (!tasks.length) return;
  const yes = await confirm({
    title: tasks.length === 1 ? t('tasks.delete_title', { name: title(tasks[0]!) }) : t('tasks.delete_many', { n: tasks.length }),
    text: t('tasks.delete_text'), confirm: t('common.delete'), danger: true,
  });
  if (yes && dispatch(tasks.map((x) => ({ type: 'task_delete', args: { id: x.id } })), { toast: t('tasks.deleted_n', { n: tasks.length }) })) selection.clear();
}
export function duplicate(ids: Iterable<ID>): void {
  const tasks = rootsOf(ids, getClient().store).filter((x) => !x.checked);
  if (tasks.length) dispatch(tasks.map((x) => ({ type: 'task_duplicate', args: { id: x.id, new_ids: { [x.id]: crypto.randomUUID() } } })), { toast: t('tasks.duplicated_n', { n: tasks.length }) });
}

async function copy(text: string, message: string) {
  try { await platform.copyText(text); toast(message); } catch { toast(t('common.copy_failed'), { kind: 'error' }); }
}
export const copyLinks = (ids: ID[]) => void copy(ids.map((id) => `${publicUrl()}/#${routePath('task', id)}`).join('\n'), t('tasks.link_copied_n', { n: ids.length }));

/** Markdown. One task: heading and description. Several: nested check list. */
export function asText(ids: ID[]): string {
  const tasks = tasksById(ids);
  if (tasks.length === 1) return `# ${title(tasks[0]!)}${tasks[0]!.description ? `\n\n${tasks[0]!.description}` : ''}`;
  const chosen = new Set(ids);
  const line = (x: Task) => {
    let depth = 0;
    for (let up = x.parent_id; up; up = getClient().store.get('task', up)?.parent_id ?? null) if (chosen.has(up)) depth++;
    return `${'  '.repeat(depth)}- ${isHeading(x) ? '' : x.checked ? '[x] ' : '[ ] '}${title(x)}`;
  };
  return tasks.map(line).join('\n');
}
export const copyText = (ids: ID[]) => void copy(asText(ids), t('common.copied'));

/** One level deeper: below the task above. Or one level up: directly after the former parent. */
export function indent(id: ID, direction: 1 | -1): void {
  const { store } = getClient();
  const task = store.get('task', id);
  if (!task || task.checked) return;
  const { project_id, section_id, parent_id } = task;
  let commands: CommandInput[] = [];
  if (direction > 0) {
    const siblings = store.list('task', { project_id, section_id, parent_id, checked: false }).sort(byOrder);
    const above = siblings[siblings.findIndex((s) => s.id === id) - 1];
    if (!above) return;
    commands = moveCommands([task], { project_id, section_id, parent_id: above.id }, store);
    if (above.is_collapsed) commands.push({ type: 'task_update', args: { id: above.id, is_collapsed: false } });
  } else {
    const parent = parent_id ? store.get('task', parent_id) : undefined;
    if (!parent) return;
    commands = moveCommands([task], { project_id, section_id, parent_id: parent.parent_id, after: parent.id }, store);
  }
  dispatch(commands);
}

/** Opens the project of the task and moves to it. */
export function showInProject(task: Task): void {
  const inbox = getClient().store.get('project', task.project_id)?.is_inbox;
  navigate(inbox ? routePath('inbox', '', { focus: task.id }) : routePath('project', task.project_id, { focus: task.id }));
}

export function dueState(task: Task, now: string, tz: string): 'overdue' | 'today' | 'tomorrow' | 'week' | 'later' | null {
  if (!task.due) return null;
  const { date, time } = dueLocal(task.due, tz);
  const day = now.slice(0, 10);
  if (date < day || (date === day && time && `${date}T${time}` < now.slice(0, 16))) return task.checked ? 'later' : 'overdue';
  return date === day ? 'today' : date === addDays(day, 1) ? 'tomorrow' : date < addDays(day, 7) ? 'week' : 'later';
}

// ---------- sections ----------
export const sectionActions = {
  duplicate: (id: ID) => { dispatch({ type: 'section_duplicate', args: { id, new_ids: { [id]: crypto.randomUUID() } } }, { toast: t('tasks.section_duplicated') }); },
  move: (id: ID, project_id: ID) => { dispatch({ type: 'section_move', args: { id, project_id } }, { toast: t('tasks.section_moved') }); },
  async archive({ section, tasks }: Block) {
    const n = tasks.filter((x) => !x.checked).length;
    if (n && !(await confirm({ title: t('tasks.section_archive_title', { name: section!.name }), text: t('tasks.section_archive_text', { n }), confirm: t('tasks.section_archive') }))) return;
    dispatch({ type: 'section_archive', args: { id: section!.id } }, { toast: t('tasks.section_archived') });
  },
  unarchive: (id: ID) => { dispatch({ type: 'section_unarchive', args: { id } }, { toast: t('tasks.section_restored') }); },
  async remove(section: { id: ID; name: string }) {
    if (await confirm({ title: t('tasks.section_delete_title', { name: section.name }), text: t('tasks.section_delete_text'), confirm: t('common.delete'), danger: true })) {
      dispatch({ type: 'section_delete', args: { id: section.id } }, { toast: t('tasks.section_deleted') });
    }
  },
};
