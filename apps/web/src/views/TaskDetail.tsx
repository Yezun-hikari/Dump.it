import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ID, Task } from '@dumpit/shared';
import { t, type MessageKey } from '../i18n/index.ts';
import { api, ApiError } from '../lib/api.ts';
import { errorText, useEntity, useList, useUsers, useVersion } from '../lib/hooks.ts';
import { byOrder } from '../lib/order.ts';
import { getRoute, routePath, setQuery } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { useShortcut } from '../lib/shortcuts.ts';
import { viewInfo } from '../lib/views.ts';
import { Button, Dialog, EmptyState, Icon, IconButton, InlineMarkdown, Markdown, Spinner } from '../ui/index.ts';
import { AttributeIcon, useAttributeText, type AttributeId } from './task/Chips.tsx';
import { CommentThread, useMoment } from './task/Comments.tsx';
import { Editor, InlineTaskEditor } from './task/Editor.tsx';
import { assignees, fullDefaults, type TaskFields } from './task/logic.ts';
import { copyLinks, complete, isHeading, remove, removeDate, setDeadline, setPriority, title } from './tasks/actions.ts';
import { mayEdit, TaskPicker, type PickKind } from './tasks/host.tsx';
import { QuickTaskCheckbox, TaskItem, TaskMenu } from './tasks/index.ts';
import '../styles/task.css';

const rowOf = (id: ID) => document.querySelector<HTMLElement>(`#main [data-task="${CSS.escape(id)}"]`);
/** Neighbours in the list behind the dialog, for a sub-task that is not in it among its siblings. */
function neighbours(id: ID): { previous?: ID; next?: ID } {
  const { store } = getClient();
  const task = store.get('task', id);
  const list = rowOf(id)
    ? [...new Set([...document.querySelectorAll<HTMLElement>('#main [data-task]')].map((el) => el.dataset.task!))]
    : task?.parent_id ? store.list('task', { parent_id: task.parent_id, checked: false }).sort(byOrder).map((x) => x.id) : [];
  const at = list.indexOf(id);
  return at < 0 ? {} : { previous: list[at - 1], next: list[at + 1] };
}
const open = (id: ID) => setQuery({ task: id, comment: undefined }, { replace: true });

export default function TaskDetail({ id, onClose }: { id: string; onClose(): void }) {
  const task = useEntity('task', id);
  const [error, setError] = useState<ReactNode>(null);
  const missing = !task;
  // Completed tasks are not part of the sync. A task that was deleted while it was open is not loaded again.
  const seen = useRef<ID | null>(null);
  useEffect(() => { if (!missing) seen.current = id; }, [missing, id]);
  useEffect(() => {
    if (!missing) return;
    if (seen.current === id) return onClose();
    let active = true;
    setError(null);
    api.get<Task>(`/tasks/${encodeURIComponent(id)}`).then((x) => { if (active) getClient().remember('task', [x]); }, (e: unknown) => {
      if (active) setError(e instanceof ApiError && (e.status === 404 || e.status === 403 || e.status === 400) ? t('detail.not_found') : e instanceof ApiError && e.status === 0 ? t('detail.offline') : errorText(e));
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `onClose` is a new function every time
  }, [id, missing]);
  const close = () => { if (getRoute().query.comment) setQuery({ task: undefined, comment: undefined }); else onClose(); };
  return (
    <Dialog title={task ? title(task) : t('detail.title')} size="full" header={false} className="task-detail" onClose={close}>
      {task ? <Detail key={id} task={task} onClose={close} /> : (
        <>
          <header className="detail-bar"><span className="spacer" /><IconButton icon="close" label={t('common.close')} onClick={close} /></header>
          {error ? <EmptyState icon="search" title={t('detail.title')}>{error}</EmptyState> : <Spinner />}
        </>
      )}
    </Dialog>
  );
}

const ROWS: { id: AttributeId; kind: PickKind; none: MessageKey }[] = [
  { id: 'project', kind: 'move', none: 'quickadd.project' }, { id: 'date', kind: 'date', none: 'detail.none_date' }, { id: 'deadline', kind: 'deadline', none: 'detail.none_deadline' },
  { id: 'priority', kind: 'priority', none: 'quickadd.priority' }, { id: 'assignee', kind: 'assign', none: 'detail.none_assignee' }, { id: 'labels', kind: 'labels', none: 'detail.none_labels' },
  { id: 'reminders', kind: 'reminders', none: 'detail.none_reminders' },
];

function Detail({ task, onClose }: { task: Task; onClose(): void }) {
  const { store, user_id } = getClient();
  const users = useUsers();
  const moment = useMoment();
  useVersion('project', 'section', 'project_member');
  const tasks = useList('task', { project_id: task.project_id });
  const reminders = useList('reminder', { task_id: task.id, user_id });
  const [editing, setEditing] = useState(false);
  const [picker, setPicker] = useState<{ kind: PickKind | 'menu'; anchor: HTMLElement } | null>(null);
  const [adding, setAdding] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [near, setNear] = useState<ReturnType<typeof neighbours>>({});
  const box = useRef<HTMLDivElement>(null);

  // The list behind only contains the rows near its visible part, so it has to follow.
  useEffect(() => {
    rowOf(task.id)?.scrollIntoView({ block: 'center' });
    const timer = setTimeout(() => setNear(neighbours(task.id)), 80);
    return () => clearTimeout(timer);
  }, [task.id, tasks]);
  // Offline they are just not listed. shortcut: only the newest 200, upgrade to loading further pages when tasks get that many sub-tasks.
  useEffect(() => {
    api.get<{ tasks: Task[] }>(`/completed?parent_id=${encodeURIComponent(task.id)}&limit=200`).then((r) => getClient().remember('task', r.tasks), () => {});
  }, [task.id]);

  const project = store.get('project', task.project_id);
  const section = task.section_id && store.get('section', task.section_id);
  const parents: Task[] = [];
  for (let up = task.parent_id && store.get('task', task.parent_id); up && parents.length < 6; up = up.parent_id && store.get('task', up.parent_id)) parents.unshift(up);

  const edit = !task.checked && mayEdit(task.project_id);
  const rows: { task: Task; depth: number }[] = [];
  const collect = (parent_id: ID, depth: number) => {
    for (const x of tasks.filter((c) => c.parent_id === parent_id && (showDone || !c.checked)).sort((a, b) => +a.checked - +b.checked || byOrder(a, b))) { rows.push({ task: x, depth }); collect(x.id, depth + 1); }
  };
  collect(task.id, 0);
  const done = tasks.filter((c) => c.parent_id === task.id && c.checked).length;

  const fields: TaskFields = { ...fullDefaults(task, ''), project: { project_id: task.project_id, section_id: task.section_id }, reminders };
  const text = useAttributeText({ ...fields, reminders: [] });
  const reminderText = useAttributeText(fields);
  const shown = ROWS.filter((r) => r.id !== 'assignee' || task.assignee_id || assignees(store, task.project_id, users).length > 0);
  const button = (kind: PickKind | 'menu') => box.current!.querySelector<HTMLElement>(`[data-pick="${kind}"]`)!;
  const pick = (kind: PickKind | 'menu') => () => setPicker({ kind, anchor: button(kind) });
  const ids = [task.id];

  useShortcut('edit_task', () => setEditing(true), edit);
  useShortcut('set_date', pick('date'), edit);
  useShortcut('remove_date', () => removeDate(ids), edit);
  useShortcut('set_deadline', pick('deadline'), edit);
  useShortcut('remove_deadline', () => setDeadline(ids, null), edit);
  useShortcut('priority_1', () => setPriority(ids, 1), edit);
  useShortcut('priority_2', () => setPriority(ids, 2), edit);
  useShortcut('priority_3', () => setPriority(ids, 3), edit);
  useShortcut('priority_4', () => setPriority(ids, 4), edit);
  useShortcut('priority_menu', pick('priority'), edit);
  useShortcut('set_labels', pick('labels'), edit);
  useShortcut('move_to', pick('move'), edit);
  useShortcut('assign', pick('assign'), edit && shown.some((r) => r.id === 'assignee'));
  useShortcut('add_bottom', () => setAdding(true), edit);
  useShortcut('more_actions', pick('menu'));
  useShortcut('comment', () => box.current!.querySelector<HTMLElement>('.comments > .composer textarea')?.focus());
  useShortcut('complete', () => complete(ids), !task.checked && !isHeading(task));
  useShortcut('copy_link', () => copyLinks(ids));
  useShortcut('delete_task', () => { void remove(ids); }, mayEdit(task.project_id, 'delete_task'));
  useShortcut('focus_up', () => (near.previous ? open(near.previous) : false));
  useShortcut('focus_down', () => (near.next ? open(near.next) : false));

  const person = (id: ID | null) => users.find((u) => u.id === id)?.name ?? t('detail.deleted_user');
  const info = viewInfo(`project:${task.project_id}`);
  return (
    <div ref={box} className="detail">
      <header className="detail-bar">
        <nav aria-label={t('detail.path')}>
          <a href={`#${project?.is_inbox ? routePath('inbox') : routePath('project', task.project_id)}`}><AttributeIcon id="project" value={fields} size={16} />{info.title}</a>
          {section && <><Icon name="chevron_right" size={14} /><span>{section.name}</span></>}
          {parents.map((p) => <span key={p.id} className="crumb"><Icon name="chevron_right" size={14} /><button type="button" onClick={() => open(p.id)}><span className="sr-only">{t('detail.subtask_of')} </span>{title(p)}</button></span>)}
        </nav>
        <IconButton icon="arrow_up" label={t('detail.previous')} shortcut="focus_up" disabled={!near.previous} onClick={() => open(near.previous!)} />
        <IconButton icon="arrow_down" label={t('detail.next')} shortcut="focus_down" disabled={!near.next} onClick={() => open(near.next!)} />
        <IconButton icon="more" label={t('detail.actions')} shortcut="more_actions" data-pick="menu" aria-haspopup="menu" aria-expanded={picker?.kind === 'menu'} onClick={pick('menu')} />
        <IconButton icon="close" label={t('common.close')} onClick={onClose} />
      </header>
      <div className="detail-columns">
        <div className="detail-main">
          {task.checked && task.completed_at && (
            <p className="note"><Icon name="check" size={16} /> {t('detail.completed_by', { date: moment(task.completed_at), name: person(task.completed_by_id) })}. {t('detail.completed_hint')}</p>
          )}
          {editing && edit ? <Editor variant="text" defaults={{}} task={task} onClose={() => setEditing(false)} /> : (
            <div className="detail-name">
              <QuickTaskCheckbox task={task} />
              <div onClick={(e) => { if (edit && !(e.target as Element).closest('a, button, input') && !getSelection()?.toString()) setEditing(true); }} className={edit ? 'editable' : ''}>
                <h1 className={task.checked ? 'done' : ''}><InlineMarkdown text={title(task)} /></h1>
                {task.description ? <Markdown text={task.description} /> : edit && <p className="hint">{t('detail.description_add')}</p>}
              </div>
              {edit && <IconButton icon="edit" size={18} label={t('detail.edit')} shortcut="edit_task" onClick={() => setEditing(true)} />}
            </div>
          )}
          {(rows.length > 0 || done > 0 || edit) && (
            <section className="detail-subtasks" aria-label={t('detail.subtasks')}>
              {(rows.length > 0 || done > 0) && <h2>{t('detail.subtasks')} <span className="hint">{done}/{tasks.filter((c) => c.parent_id === task.id).length}</span></h2>}
              {rows.map((r) => <TaskItem key={r.task.id} task={r.task} depth={r.depth} showProject={false} />)}
              {done > 0 && <Button variant="ghost" onClick={() => setShowDone(!showDone)}>{showDone ? t('detail.subtasks_hide') : t('detail.subtasks_completed', { n: done })}</Button>}
              {adding && edit
                ? <InlineTaskEditor defaults={{ project_id: task.project_id, section_id: task.section_id, parent_id: task.id }} onClose={() => setAdding(false)} />
                : edit && <button type="button" className="add-subtask" onClick={() => setAdding(true)}><Icon name="plus" size={18} />{t('detail.subtask_add')}</button>}
            </section>
          )}
          <h2>{t('detail.comments')}</h2>
          <CommentThread project_id={task.project_id} task_id={task.id} />
        </div>
        <aside aria-label={t('detail.attributes')}>
          <dl>
            {shown.map(({ id, kind, none }) => {
              const value = id === 'reminders' ? [reminderText('reminders'), reminderText('location')].filter(Boolean).join(', ') : id === 'priority' ? t('quickadd.p_short', { n: task.priority }) : text(id);
              // Everybody may have reminders of their own.
              const active = id === 'reminders' ? !task.checked : edit;
              const content = <><AttributeIcon id={id} value={fields} /><span>{value || t(none)}</span></>;
              return (
                <div key={id}>
                  <dt>{t(`quickadd.${id}`)}</dt>
                  <dd>{active
                    ? <button type="button" data-pick={kind} className={value ? '' : 'unset'} aria-haspopup="dialog" aria-expanded={picker?.kind === kind} aria-label={`${t(`quickadd.${id}`)}: ${String(value || t(none))}`} onClick={pick(kind)}>{content}</button>
                    : <span className={value ? '' : 'unset'}>{content}</span>}</dd>
                </div>
              );
            })}
          </dl>
          <p className="hint">{t('detail.created_by', { date: moment(task.created_at), name: person(task.created_by_id) })}</p>
          <a className="hint" href={`#${routePath('reporting', '', { of_task: task.id })}`}>{t('detail.activity')}</a>
        </aside>
      </div>
      {picker && (picker.kind === 'menu'
        ? <TaskMenu ids={ids} anchor={picker.anchor} onClose={() => setPicker(null)} />
        : <TaskPicker kind={picker.kind} ids={ids} anchor={picker.anchor} onClose={() => setPicker(null)} />)}
    </div>
  );
}
