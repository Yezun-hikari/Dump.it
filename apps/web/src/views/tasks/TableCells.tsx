import { Fragment, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { formatDue, toLocal, type ID, type SortBy, type ViewOptions } from '@dumpit/shared';
import { t, type MessageKey } from '../../i18n/index.ts';
import { dispatch } from '../../lib/hooks.ts';
import { getClient } from '../../lib/session.ts';
import { Avatar, Icon, IconButton, InlineMarkdown, MenuButton, type MenuItems } from '../../ui/index.ts';
import { assignees } from '../task/logic.ts';
import { isHeading, title } from './actions.ts';
import { useArea } from './area.ts';
import { QuickTaskCheckbox } from './Checkbox.tsx';
import { mayEdit, useHost, type PickKind } from './host.tsx';
import type { ViewTask } from './model.ts';
import { DeadlineText, DueText, LabelChips, ProjectName, useInfo } from './TaskItem.tsx';

interface Column { label: MessageKey; width: number; sort?: SortBy; pick?: PickKind; hidden?: true /* off by default */ }
export const COLUMNS: Record<string, Column> = {
  task: { label: 'tasks.col_task', width: 360, sort: 'alphabetically' },
  assignee: { label: 'tasks.assignee', width: 140, sort: 'assignee', pick: 'assign' },
  due_date: { label: 'tasks.date', width: 170, sort: 'due_date', pick: 'date' },
  deadline: { label: 'tasks.deadline', width: 130, sort: 'deadline', pick: 'deadline' },
  priority: { label: 'tasks.priority', width: 130, sort: 'priority', pick: 'priority' },
  labels: { label: 'tasks.labels', width: 180, sort: 'label', pick: 'labels' },
  project: { label: 'views.project', width: 170, sort: 'project', pick: 'move' },
  created_by: { label: 'tasks.created_by', width: 140, hidden: true },
  added_date: { label: 'tasks.created', width: 130, sort: 'added_date', hidden: true },
  comments: { label: 'tasks.comments', width: 110, hidden: true },
  description: { label: 'tasks.description', width: 240, hidden: true },
  reminders: { label: 'tasks.reminders', width: 120, pick: 'reminders', hidden: true },
  subtasks: { label: 'tasks.subtasks', width: 120, hidden: true },
};
const WIDTH = { min: 80, max: 900 };

/** Columns that can be shown in this view, and those that are shown, in their order. */
export function tableColumns(options: ViewOptions, project_id: ID | undefined): { possible: string[]; shown: string[] } {
  const { store, meta } = getClient();
  const people = project_id === undefined || assignees(store, project_id, meta.users).length > 0;
  const possible = Object.keys(COLUMNS).filter((c) => (c !== 'project' || !project_id) && (c !== 'assignee' || people));
  const chosen = options.table.columns.length ? options.table.columns : possible.filter((c) => !COLUMNS[c]!.hidden);
  return { possible, shown: ['task', ...chosen.filter((c) => c !== 'task' && possible.includes(c))] };
}
export const setTable = (options: ViewOptions, table: Partial<ViewOptions['table']>) => {
  dispatch({ type: 'view_options_set', args: { view: options.view, table: { ...options.table, ...table } } });
};
export function gridStyle(options: ViewOptions, columns: string[]): CSSProperties {
  // On a phone the task column leaves room to see that there are more.
  const widths = columns.map((c) => (options.table.widths[c] ? `${options.table.widths[c]}px` : `min(${COLUMNS[c]!.width}px, 60vw)`));
  return { ['--columns' as string]: widths.join(' '), ['--table-width' as string]: `calc(${widths.join(' + ')})` };
}

export function TableCells({ task, open, count, tab, onToggle, onEdit }: { task: ViewTask; open: boolean | null; count: number; tab: boolean; onToggle(): void; onEdit?(): void }) {
  const { options, context, readonly } = useArea();
  const { env, ctx, lang, time_format, reminders } = useInfo();
  const host = useHost();
  const { shown } = tableColumns(options, context.project_id);
  const tabIndex = tab ? 0 : -1;
  const editable = !readonly && !task.checked && mayEdit(task.project_id);
  const person = (id: ID | null) => {
    const user = id ? env.users.find((u) => u.id === id) : undefined;
    return user && <span className="chip"><Avatar user={user} size={18} status={false} />{user.name}</span>;
  };
  const cells: Record<string, () => ReactNode> = {
    task: () => (
      <>
        {open === null ? <span className="fold" /> : (
          <IconButton className="fold" icon={open ? 'chevron_down' : 'chevron_right'} size={16} tabIndex={tabIndex} aria-expanded={open}
            label={t(open ? 'tasks.hide_subtasks' : 'tasks.show_subtasks')} onClick={(e) => { e.stopPropagation(); onToggle(); }} />
        )}
        <QuickTaskCheckbox task={task} tabIndex={tabIndex} />
        <span className={`task-name ${isHeading(task) ? 'task-heading' : ''}`}><InlineMarkdown text={title(task)} /></span>
        {onEdit && <IconButton className="cell-edit" icon="edit" size={16} label={t('common.edit')} tabIndex={tabIndex} onClick={(e) => { e.stopPropagation(); onEdit(); }} />}
      </>
    ),
    assignee: () => person(task.assignee_id),
    due_date: () => <DueText task={task} />,
    deadline: () => <DeadlineText task={task} />,
    priority: () => task.priority < 4 && <span className="chip" style={{ color: `var(--p${task.priority})` }}><Icon name="flag" size={14} />{t(`tasks.priority_${task.priority}`)}</span>,
    labels: () => <LabelChips names={task.labels} />,
    project: () => <ProjectName task={task} />,
    created_by: () => person(task.created_by_id),
    added_date: () => formatDue({ date: toLocal(task.created_at, ctx.tz).slice(0, 10), timezone: null, string: '', lang, is_recurring: false }, lang, ctx, time_format),
    comments: () => task.comment_count || '',
    description: () => <InlineMarkdown text={task.description.split('\n', 1)[0]!} />,
    reminders: () => reminders.has(task.id) && <Icon name="alarm" size={14} />,
    subtasks: () => count || '',
  };
  return shown.map((c) => {
    const { pick, label } = COLUMNS[c]!;
    const people = pick !== 'assign' || assignees(env.store, task.project_id, env.users).length > 0;
    const edit = editable && pick && people ? (e: MouseEvent<HTMLElement>) => { e.stopPropagation(); host?.pick(pick, [task.id], e.currentTarget); } : undefined;
    return (
      <div key={c} role="cell" className={`cell cell-${c}`}>
        {edit ? <button type="button" className="cell-button" tabIndex={tabIndex} aria-label={`${t('common.edit')}: ${t(label)}`} onClick={edit}>{cells[c]!()}</button> : cells[c]!()}
      </div>
    );
  });
}

function Resize({ name, label, options }: { name: string; label: string; options: ViewOptions }) {
  const width = options.table.widths[name] ?? COLUMNS[name]!.width;
  const save = (w: number) => setTable(options, { widths: { ...options.table.widths, [name]: Math.max(WIDTH.min, Math.min(WIDTH.max, Math.round(w))) } });
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const handle = e.currentTarget;
    const grid = handle.closest<HTMLElement>('.table')!;
    const columns = grid.style.getPropertyValue('--columns').split(' ');
    const i = [...handle.parentElement!.parentElement!.children].indexOf(handle.parentElement!);
    let next = width;
    const move = (m: globalThis.PointerEvent) => {
      next = Math.max(WIDTH.min, Math.min(WIDTH.max, width + m.clientX - e.clientX));
      grid.style.setProperty('--columns', columns.with(i, `${next}px`).join(' ')); // saved at the end
    };
    handle.setPointerCapture(e.pointerId);
    handle.addEventListener('pointermove', move);
    handle.addEventListener('lostpointercapture', () => { handle.removeEventListener('pointermove', move); if (next !== width) save(next); }, { once: true });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
    if (step) { e.preventDefault(); save(width + step); }
  };
  return (
    <div role="separator" aria-orientation="vertical" tabIndex={0} aria-label={t('tasks.col_width', { name: label })} aria-valuenow={width} aria-valuemin={WIDTH.min} aria-valuemax={WIDTH.max}
      className="col-resize" onPointerDown={onPointerDown} onKeyDown={onKeyDown} />
  );
}

export function TableHeader() {
  const { options, context, readonly } = useArea();
  const { shown } = tableColumns(options, context.project_id);
  const sortBy = (sort_by: SortBy, sort_dir: 'asc' | 'desc') => { dispatch({ type: 'view_options_set', args: { view: options.view, sort_by, sort_dir } }); };
  const menu = (c: string): MenuItems => {
    const { sort } = COLUMNS[c]!;
    const i = shown.indexOf(c);
    const swap = (to: number) => () => setTable(options, { columns: shown.with(i, shown[to]!).with(to, c).slice(1) });
    return [
      sort && { label: t('tasks.asc'), icon: 'arrow_up', checked: options.sort_by === sort && options.sort_dir === 'asc', onSelect: () => sortBy(sort, 'asc') },
      sort && { label: t('tasks.desc'), icon: 'arrow_down', checked: options.sort_by === sort && options.sort_dir === 'desc', onSelect: () => sortBy(sort, 'desc') },
      c !== 'task' && i > 1 && { label: t('tasks.col_left'), icon: 'arrow_left', onSelect: swap(i - 1) },
      c !== 'task' && i < shown.length - 1 && { label: t('tasks.col_right'), icon: 'arrow_right', onSelect: swap(i + 1) },
      // An empty list means the default columns, so the last one cannot be hidden.
      c !== 'task' && shown.length > 2 && { label: t('tasks.col_hide'), icon: 'eye_off', onSelect: () => setTable(options, { columns: shown.filter((x) => x !== c && x !== 'task') }) },
    ];
  };
  return (
    <div role="rowgroup" className="table-head">
      <div role="row" className="task-row"><div className="task">
        {shown.map((c) => {
          const { label, sort } = COLUMNS[c]!;
          const sorted = !!sort && options.sort_by === sort;
          const name = t(label);
          return (
            <div key={c} role="columnheader" className="cell" aria-sort={sorted ? (options.sort_dir === 'asc' ? 'ascending' : 'descending') : undefined}>
              {readonly ? name : (
                <Fragment>
                  <MenuButton items={() => menu(c)} label={name} align="start" className="col-name"><span>{name}</span>{sorted && <Icon name={options.sort_dir === 'asc' ? 'arrow_up' : 'arrow_down'} size={13} />}</MenuButton>
                  <Resize name={c} label={name} options={options} />
                </Fragment>
              )}
            </div>
          );
        })}
      </div></div>
    </div>
  );
}
