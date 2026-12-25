import { createContext, memo, useContext, useMemo, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { COLORS, dueLocal, formatDue, type Color, type FilterEnv, type ID, type Lang, type NowContext, type Task } from '@dumpit/shared';
import { getLang, t } from '../../i18n/index.ts';
import { useFilterEnv, useList, useMediaQuery, useSettings } from '../../lib/hooks.ts';
import { setQuery } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { Avatar, Icon, IconButton, InlineMarkdown, projectIcon, type IconName } from '../../ui/index.ts';
import '../../styles/tasks.css';
import { complete, dueState, isHeading, remove, reopen, title } from './actions.ts';
import { QuickTaskCheckbox } from './Checkbox.tsx';
import type { TaskContext } from './context.ts';
import { assignees } from '../task/logic.ts';
import { HostProvider, mayEdit, useHost } from './host.tsx';
import { childMap, type ViewTask } from './model.ts';
import { PrintDetails } from './PrintDialog.tsx';
import { selected, selection } from './selection.ts';
import { usePrinting } from './window.ts';

/** What rows need besides their task; collected once per list. */
export interface ItemInfo {
  env: FilterEnv; ctx: NowContext; lang: Lang; time_format: 12 | 24;
  labels: Map<string, Color>;
  reminders: ReadonlySet<ID>; // tasks with reminders of mine
  children: Map<ID, Task[]>;
}
export function useItemInfo(): ItemInfo {
  const { user_id } = getClient();
  const env = useFilterEnv();
  const { time_format } = useSettings();
  const labels = useList('label', { user_id });
  const reminders = useList('reminder', { user_id });
  const open = useList('task', { checked: false });
  return useMemo(() => ({
    env, ctx: env.ctx, lang: getLang(), time_format,
    labels: new Map(labels.map((l) => [l.name, l.color])), reminders: new Set(reminders.map((r) => r.task_id)), children: childMap(open),
  }), [env, time_format, labels, reminders, open]);
}
export const ItemContext = createContext<ItemInfo | null>(null);
export const useInfo = () => useContext(ItemContext)!;

/** `comment`: id of the comment to show, or "new" to write one. */
export const openTask = (task: ViewTask, comment?: string) => setQuery({ task: task.occurrence_of ?? task.id, comment });

/** Date with time span, coloured by how near it is. */
export function DueText({ task }: { task: Task }) {
  const { ctx, lang, time_format } = useInfo();
  if (!task.due) return null;
  const { due, duration } = task;
  const time = dueLocal(due, ctx.tz).time;
  const length = duration && (duration.unit === 'day' ? t('tasks.days_n', { n: duration.amount }) : duration.amount % 60 ? t('tasks.minutes_n', { n: duration.amount }) : t('tasks.hours_n', { n: duration.amount / 60 }));
  const state = dueState(task, ctx.now, ctx.tz);
  return (
    <span className={`chip due-${state}`}>
      <Icon name={due.is_recurring ? 'recurring' : 'calendar'} size={13} />
      {state === 'overdue' && <span className="sr-only">{t('tasks.overdue')}: </span>}
      {formatDue(due, lang, ctx, time_format)}{length && (time || duration.unit === 'day') ? ` · ${length}` : ''}
    </span>
  );
}
export function DeadlineText({ task }: { task: Task }) {
  const { ctx, lang, time_format } = useInfo();
  if (!task.deadline) return null;
  const late = !task.checked && task.deadline.date < ctx.now.slice(0, 10);
  const text = formatDue({ date: task.deadline.date, timezone: null, string: '', lang, is_recurring: false }, lang, ctx, time_format);
  return <span className={`chip ${late ? 'due-overdue' : 'deadline'}`}><Icon name="deadline" size={13} /><span className="sr-only">{t('tasks.deadline')}: </span>{text}</span>;
}
export function LabelChips({ names }: { names: string[] }) {
  const { labels } = useInfo();
  return names.map((name) => <span key={name} className="chip label-chip"><Icon name="label" size={13} color={COLORS[labels.get(name) ?? 'charcoal']} />{name}</span>);
}
export function ProjectName({ task }: { task: Task }) {
  const { store } = useInfo().env;
  const project = store.get('project', task.project_id);
  if (!project) return null;
  const section = task.section_id && store.get('section', task.section_id)?.name;
  return (
    <span className="chip project-chip">
      {project.is_inbox ? t('views.inbox') : project.name}{section && ` / ${section}`}
      <Icon name={project.is_inbox ? 'inbox' : projectIcon(project.icon)} size={14} color={project.is_inbox ? undefined : COLORS[project.color]} />
    </span>
  );
}
const Count = ({ icon, n, label }: { icon: IconName; n: number; label: string }) => (
  <span className="chip" data-tip={label}><Icon name={icon} size={13} /><span aria-hidden="true">{n}</span><span className="sr-only">{label}</span></span>
);

/** Content of a row or card. `tab` = it is the row with the focus, only its buttons can be reached with the Tab key. */
export const TaskBody = memo(function TaskBody({ task, open, count, showProject, tab, readonly, onToggle, onEdit }: {
  task: ViewTask; open: boolean | null; count: number; showProject: boolean; tab: boolean; readonly?: boolean; onToggle?(): void; onEdit?(anchor: HTMLElement): void;
}) {
  const info = useInfo();
  const host = useHost();
  const print = usePrinting();
  const tabIndex = tab ? 0 : -1;
  const person = task.assignee_id ? info.env.users.find((u) => u.id === task.assignee_id) : undefined;
  const editable = !readonly && !task.checked && mayEdit(task.project_id);
  const row = (e: MouseEvent<HTMLElement>) => e.currentTarget.closest<HTMLElement>('[data-row]') ?? e.currentTarget;
  const act = (run: (e: MouseEvent<HTMLElement>) => void) => (e: MouseEvent<HTMLElement>) => { e.stopPropagation(); run(e); };
  const meta = task.due || task.deadline || task.labels.length || task.comment_count || count || info.reminders.has(task.id) || task.occurrence_of;
  return (
    <>
      {open === null ? <span className="fold" /> : (
        <IconButton className="fold" icon={open ? 'chevron_down' : 'chevron_right'} size={16} tabIndex={tabIndex} aria-expanded={open}
          label={t(open ? 'tasks.hide_subtasks' : 'tasks.show_subtasks')} shortcut="toggle_subtasks" onClick={act(() => onToggle?.())} />
      )}
      {readonly ? <span className={`tick tick-p${task.priority} ${isHeading(task) ? 'tick-none' : ''}`} /> : <QuickTaskCheckbox task={task} tabIndex={tabIndex} />}
      <div className="task-main">
        <div className={`task-name ${isHeading(task) ? 'task-heading' : ''}`}>
          {task.priority < 4 && <span className="sr-only">{t(`tasks.priority_${task.priority}`)}: </span>}
          <InlineMarkdown text={title(task)} />
        </div>
        {!print && task.description && <div className="task-note"><InlineMarkdown text={task.description.split('\n', 1)[0]!} /></div>}
        {(meta || showProject) && (
          <div className="task-meta">
            {count > 0 && <Count icon="subtasks" n={count} label={t('tasks.subtasks_n', { n: count })} />}
            <DueText task={task} />
            {info.reminders.has(task.id) && <span className="chip"><Icon name="alarm" size={13} /><span className="sr-only">{t('tasks.reminders')}</span></span>}
            <DeadlineText task={task} />
            {task.comment_count > 0 && <Count icon="comment" n={task.comment_count} label={t('tasks.comments_n', { n: task.comment_count })} />}
            <LabelChips names={task.labels} />
            {showProject && <ProjectName task={task} />}
          </div>
        )}
        {print && <PrintDetails task={task} />}
      </div>
      {person && <Avatar user={person} size={22} status={false} />}
      {!readonly && !task.occurrence_of && (
        <div className="task-actions">
          {editable && onEdit && <IconButton icon="edit" label={t('common.edit')} shortcut="edit_task" tabIndex={tabIndex} onClick={act((e) => onEdit(e.currentTarget))} />}
          {editable && <IconButton icon="calendar" label={t('tasks.date')} shortcut="set_date" tabIndex={tabIndex} onClick={act((e) => host?.pick('date', [task.id], e.currentTarget))} />}
          {editable && assignees(info.env.store, task.project_id, info.env.users).length > 1 && <IconButton icon="person_add" label={t('tasks.assign')} shortcut="assign" tabIndex={tabIndex} onClick={act((e) => host?.pick('assign', [task.id], e.currentTarget))} />}
          <IconButton icon="more" label={t('tasks.more_name', { name: title(task) })} tabIndex={tabIndex} aria-haspopup="menu" onClick={act((e) => host?.menu(selected.get().has(task.id) ? [...selected.get()] : [task.id], e.currentTarget.isConnected ? e.currentTarget : row(e)))} />
        </div>
      )}
    </>
  );
});

// ---------- swiping ----------
const FAR = 88;
const SWIPE_ICONS = { complete: 'check', schedule: 'calendar', delete: 'trash', select: 'checkmark_line_3', reminders: 'alarm', none: 'close' } as const satisfies Record<string, IconName>;

/** Horizontal swipes with a finger. The browser keeps vertical movements for scrolling (`touch-action: pan-y`). */
export function useSwipe(task: ViewTask, enabled: boolean): { handlers: object; offset: number; behind: ReactNode } {
  const { swipe } = useSettings();
  const host = useHost();
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const moved = useRef(false);
  const [offset, setOffset] = useState(0);
  const action = offset > 0 ? swipe.right : swipe.left;
  if (!enabled || (swipe.left === 'none' && swipe.right === 'none')) return { handlers: {}, offset: 0, behind: null };
  const run = (row: HTMLElement) => {
    switch (action) {
      case 'complete': return task.checked ? reopen([task.id]) : complete([task.id]);
      case 'schedule': return host?.pick('date', [task.id], row);
      case 'reminders': return host?.pick('reminders', [task.id], row);
      case 'delete': return void remove([task.id]);
      case 'select': return selection.toggle(task.id);
    }
  };
  const handlers = {
    onPointerDown: (e: PointerEvent) => { moved.current = false; if (e.pointerType === 'touch' && e.isPrimary) start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }; },
    onPointerMove: (e: PointerEvent) => {
      if (start.current?.id !== e.pointerId || document.body.dataset.dragging) return;
      const [x, y] = [e.clientX - start.current.x, e.clientY - start.current.y];
      if (!offset && (Math.abs(x) < 14 || Math.abs(x) < Math.abs(y) * 1.5)) return;
      moved.current = true;
      setOffset(swipe[x > 0 ? 'right' : 'left'] === 'none' ? 0 : Math.max(-160, Math.min(160, x)));
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => { start.current = null; if (Math.abs(offset) >= FAR) run(e.currentTarget); setOffset(0); },
    onPointerCancel: () => { start.current = null; setOffset(0); },
    onClickCapture: (e: MouseEvent) => { if (moved.current) { moved.current = false; e.stopPropagation(); e.preventDefault(); } },
  };
  return {
    handlers, offset,
    behind: offset ? <div className={`swipe swipe-${action} ${offset > 0 ? 'to-right' : 'to-left'} ${Math.abs(offset) >= FAR ? 'far' : ''}`} aria-hidden="true"><Icon name={SWIPE_ICONS[action]} /></div> : null,
  };
}

/** Behaviour of a click on a row: open it, or select it with a modifier key or while others are selected on a phone. */
export function rowClick(e: MouseEvent, task: ViewTask, coarse: boolean, order: () => ID[], edit?: () => void): void {
  if ((e.target as Element).closest('a, button, input')) return;
  if (task.occurrence_of) return openTask(task);
  if (e.altKey && edit) return edit();
  if (e.ctrlKey || e.metaKey || (coarse && selected.get().size)) return selection.toggle(task.id);
  if (e.shiftKey) { getSelection()?.removeAllRanges(); return selection.extendTo(task.id, order()); }
  openTask(task);
}
export const useCoarse = () => useMediaQuery('(pointer: coarse)');

function StandaloneRow({ task, context, depth, showProject }: { task: Task; context?: TaskContext; depth: number; showProject: boolean }) {
  const host = useHost();
  const coarse = useCoarse();
  const { offset, handlers, behind } = useSwipe(task, coarse && !context?.readonly);
  return (
    <div className="task-row" tabIndex={0} data-row={task.id} data-task={task.id} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget && !context?.readonly) { e.preventDefault(); openTask(task); } }} style={{ ['--depth' as string]: depth }} {...handlers} onClick={(e) => { if (!context?.readonly) rowClick(e, task, coarse, () => [task.id]); }}
      onContextMenu={(e) => { if (context?.readonly) return; e.preventDefault(); if (!coarse) host?.menu([task.id], { x: e.clientX, y: e.clientY }); }}>
      {behind}
      <div className="task" style={offset ? { translate: `${offset}px 0` } : undefined}>
        <TaskBody task={task} open={null} count={0} showProject={showProject} tab readonly={context?.readonly} />
      </div>
    </div>
  );
}
/** A single row outside of a task list, for example in search results. */
export function TaskItem({ task, context, depth = 0, showProject = true }: { task: Task; context?: TaskContext; depth?: number; showProject?: boolean }) {
  const outer = useContext(ItemContext);
  const row = <StandaloneRow task={task} context={context} depth={depth} showProject={showProject} />;
  const hosted = useHost() ? row : <HostProvider>{row}</HostProvider>;
  return outer ? hosted : <WithInfo>{hosted}</WithInfo>;
}
/** Shared by many `TaskItem`s: put it around them, otherwise each one watches the store on its own. */
export function WithInfo({ children }: { children: ReactNode }) {
  return <ItemContext value={useItemInfo()}>{children}</ItemContext>;
}
