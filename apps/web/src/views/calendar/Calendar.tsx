import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { arrange, COLORS, type ID, type LocalDate, type Task, type ViewOptions } from '@dumpit/shared';
import { getLang, t } from '../../i18n/index.ts';
import { dispatch, useFilterEnv, useIsMobile, useList, useSettings } from '../../lib/hooks.ts';
import { setQuery } from '../../lib/router.ts';
import { useShortcut, type ShortcutId } from '../../lib/shortcuts.ts';
import { localValue } from '../../lib/store.ts';
import { Button, Icon, IconButton, Popover, type Anchor } from '../../ui/index.ts';
import { safeUrl } from '../../ui/Markdown.tsx';
import { InlineTaskEditor } from '../task/index.ts';
import { mayEdit, TaskPicker, type PickKind } from '../tasks/host.tsx';
import { TaskMenu, useSelection } from '../tasks/index.ts';
import { viewDefaults } from '../tasks/model.ts';
import * as actions from '../tasks/actions.ts';
import '../../styles/tasks.css';
import '../../styles/calendar.css';
import { Agenda } from './Agenda.tsx';
import { CalendarContext, type CalendarState, type Drag, type EntryDragData, type Slot } from './context.ts';
import { useCompleted, useExternalEvents, type EventCalendar } from './data.ts';
import { buildEntries, type Entry, type ExternalEvent } from './entries.ts';
import { heading, longDay, placeName, timeRange } from './format.ts';
import { clock, dueAt, page, visibleDays, type Mode } from './layout.ts';
import { MonthGrid } from './MonthGrid.tsx';
import { NoDatePanel, PlanPanel } from './Panel.tsx';
import { useRoving } from './roving.ts';
import { TimeGrid } from './TimeGrid.tsx';
import { useDrag } from './useDrag.ts';

/**
 * Calendar layout of a view. Render it directly inside `<div className="page">`: it fills the rest of the window. It brings
 * the bar with the period, the four layouts and the side panel; the page keeps its header and the Display menu.
 * `tasks`: open tasks of the view, not filtered by date (undated ones are for the side panel of a project).
 */
export interface CalendarProps {
  tasks: Task[];
  options: ViewOptions;
  context: { view: string; project_id?: ID; readonly?: boolean };
}

const MODES = ['day', 'three_days', 'week', 'month'] as const;
const PHONE_MODES = ['agenda', 'day', 'three_days'] as const;
/** Phones have other layouts, therefore they do not share the setting of the view. */
const phoneMode = localValue<(typeof PHONE_MODES)[number]>('dumpit.calendar.phone', 'agenda');
const panelOpen = localValue('dumpit.calendar.panel', false);

/** Shortcuts for the focused task or the selection; constant, so their hooks can be called in a loop. */
const PICKERS: [ShortcutId, PickKind][] = [
  ['set_date', 'date'], ['set_deadline', 'deadline'], ['priority_menu', 'priority'], ['set_labels', 'labels'], ['assign', 'assign'], ['move_to', 'move'],
];
const EDITS: [ShortcutId, (ids: ID[]) => void][] = [
  ['remove_date', actions.removeDate], ['remove_deadline', (ids) => actions.setDeadline(ids, null)], ['delete_task', (ids) => void actions.remove(ids)],
  ['priority_1', (ids) => actions.setPriority(ids, 1)], ['priority_2', (ids) => actions.setPriority(ids, 2)],
  ['priority_3', (ids) => actions.setPriority(ids, 3)], ['priority_4', (ids) => actions.setPriority(ids, 4)],
];

export function Calendar({ tasks, options, context }: CalendarProps) {
  const env = useFilterEnv();
  const { store, user_id, ctx } = env;
  const { week_start } = useSettings();
  const mobile = useIsMobile();
  const phone = phoneMode.use();
  const today = ctx.now.slice(0, 10);
  const { view, project_id, readonly } = context;
  const single = view === 'today';
  const day_view = single || view === 'upcoming';
  const mode: Mode = single ? 'day' : mobile ? phone : options.calendar.mode;
  const [chosen, setAnchor] = useState<LocalDate | null>(null); // null follows the current day
  const anchor = single ? today : chosen ?? today;
  const days = useMemo(() => visibleDays(mode, anchor, week_start), [mode, anchor, week_start]);
  const [jump, setJump] = useState(0);
  const panel = panelOpen.use() && !mobile && (day_view || !!project_id);

  // ---------- content ----------
  const [from, to] = [days[0]!, days.at(-1)!];
  const { events, calendars } = useExternalEvents(day_view, from, to, ctx.now.slice(0, 13));
  const { done, occurrences } = useCompleted(options.show_completed, context, from, to, tasks);
  const labels = useList('label', { user_id });
  const { color_by, future_occurrences } = options.calendar;
  const color = useMemo(() => {
    const names = new Map(labels.map((l) => [l.name, COLORS[l.color]]));
    return (task: Task): string | null => {
      if (color_by === 'label') return task.labels[0] === undefined ? null : names.get(task.labels[0]) ?? COLORS.charcoal;
      if (color_by === 'project' && !project_id) return COLORS[store.get('project', task.project_id)?.color ?? 'charcoal'];
      return task.priority < 4 ? `var(--p${task.priority})` : null;
    };
  }, [labels, color_by, project_id, store]);
  // Filters of the Display menu; the order is always that of a day.
  const shown = useMemo(() => {
    const pass = (list: Task[]) => [...new Set(arrange(list, { ...options, show_completed: true, group_by: 'none', sort_by: 'smart' }, env).flatMap((g) => g.tasks))];
    const repeated = new Set(pass(occurrences.map((x) => x.task)));
    return { open: pass(tasks.filter((x) => !x.checked)), done: pass(done), occurrences: occurrences.filter((x) => repeated.has(x.task)) };
  }, [tasks, done, occurrences, options, env]);
  const entries = useMemo(() => buildEntries({
    tasks: shown.open, done: shown.done, occurrences: shown.occurrences, events, from, to, ctx, color, future: future_occurrences,
    event_color: (e) => calendars.get(e.calendar_id)?.color ?? 'blue',
  }), [shown, events, calendars, from, to, ctx, color, future_occurrences]);

  // ---------- actions ----------
  const root = useRef<HTMLDivElement>(null);
  const roving = useRoving();
  const { ids: selected, ...selection } = useSelection();
  const { clear } = selection;
  useEffect(() => clear, [clear]);
  useEffect(() => {
    if (!selected.size) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented && !document.body.dataset.dragging) clear(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected.size, clear]);
  const movable = (id: ID) => { const task = store.get('task', id); return !readonly && !!task && !task.checked && mayEdit(task.project_id); };
  const can_add = !readonly && (!project_id || mayEdit(project_id, 'add_task'));
  const [editor, setEditor] = useState<{ slot: Slot; anchor: { x: number; y: number } } | null>(null);
  const [event, setEvent] = useState<{ event: ExternalEvent; entry: Entry; anchor: Anchor } | null>(null);
  const [menu, setMenu] = useState<{ ids: ID[]; anchor: Anchor; pick?: PickKind } | null>(null);
  const closed_at = useRef(-1);
  const pressed_at = useRef(0);
  const closeEditor = () => { closed_at.current = performance.now(); setEditor(null); };

  const show = (date: LocalDate | null) => setAnchor(date === today ? null : date);
  const turn = (n: number) => show(page(mode, anchor, n));
  const setMode = (next: Mode) => {
    if (mobile) phoneMode.set(next as (typeof PHONE_MODES)[number]);
    else dispatch({ type: 'view_options_set', args: { view: options.view, calendar: { ...options.calendar, mode: next } } });
  };
  const goToday = () => { show(null); setJump((n) => n + 1); };
  const { drag, target } = useDrag({
    root, mode, days, today, single, selected, movable, turn, show,
    overlay: (entry, n) => (
      <div className="cal-entry cal-row is-task cal-floating" style={entry.color ? { ['--entry' as string]: entry.color } : undefined}>
        <button type="button" tabIndex={-1}><span className="cal-title">{entry.title}</span></button>{n > 1 && <span className="cal-count">{n}</span>}
      </div>
    ),
  });

  const state: CalendarState = {
    mode, days, entries, ctx, selected, can_add, drag, target, draft: editor?.slot ?? null,
    movable: (e) => e.kind === 'task' && movable(e.task!.id),
    activate(entry, e) {
      if (entry.event) return setEvent({ event: entry.event, entry, anchor: e.currentTarget });
      const { id } = entry.task!;
      if (entry.kind === 'task' && (e.ctrlKey || e.metaKey)) selection.toggle(id);
      else if (entry.kind === 'task' && e.shiftKey) selection.extendTo(id, entries.filter((x) => x.kind === 'task').map((x) => x.task!.id));
      else setQuery({ task: id });
    },
    menu(entry, e: MouseEvent) {
      if (!entry.task) return;
      e.preventDefault();
      if (document.body.dataset.dragging) return; // long press on a touch screen
      setMenu({ ids: menuIds(entry.task.id), anchor: { x: e.clientX, y: e.clientY } });
    },
    create: (slot, at) => setEditor({ slot, anchor: at }),
    dismissing: () => pressed_at.current <= closed_at.current,
    openDay: single ? undefined : (date) => { show(date); setMode('day'); setJump((n) => n + 1); },
  };
  const menuIds = (id: ID) => (selected.has(id) ? [...selected] : [id]);

  // ---------- keyboard ----------
  /** Runs for the task of the focused entry; otherwise the key stays free for others. */
  const onFocused = (run: (id: ID, el: HTMLElement) => void) => () => {
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || !root.current?.contains(el) || !el.dataset.entry) return false;
    const id = el.dataset.entry.replace(/^(panel|more):/, '');
    if (!store.get('task', id)) return false;
    run(id, el);
  };
  useShortcut('calendar_today', goToday, !single);
  useShortcut('calendar_next', () => turn(1), !single);
  useShortcut('calendar_previous', () => turn(-1), !single);
  useShortcut('complete', onFocused((id) => actions.complete(menuIds(id))), !readonly);
  useShortcut('select_task', onFocused((id) => selection.toggle(id)));
  useShortcut('more_actions', onFocused((id, el) => setMenu({ ids: menuIds(id), anchor: el })), !readonly);
  for (const [key, pick] of PICKERS) useShortcut(key, onFocused((id, el) => setMenu({ ids: menuIds(id), anchor: el, pick })), !readonly);
  for (const [key, run] of EDITS) useShortcut(key, onFocused((id) => { if (menuIds(id).every(movable)) run(menuIds(id)); }), !readonly);
  useShortcut('add_bottom', () => {
    const { x, y } = root.current!.querySelector('.cal-body')!.getBoundingClientRect();
    setEditor({ slot: { date: mode === 'month' && days.includes(today) ? today : mode === 'month' ? `${anchor.slice(0, 7)}-01` : days.includes(today) ? today : days[0]!, minute: null, length: 0 }, anchor: { x: x + 60, y } });
  }, can_add);

  const slot = editor?.slot;
  return (
    <CalendarContext value={state}>
      <div className={`calendar cal-mode-${mode} ${mobile ? 'cal-phone' : ''}`} ref={root} role="region" aria-label={t('calendar.calendar')}
        onPointerDownCapture={(e) => { pressed_at.current = e.timeStamp; }}>
        <div className="cal-toolbar">
          {!single && (
            <>
              <IconButton icon="chevron_left" label={t('calendar.previous')} shortcut="calendar_previous" onClick={() => turn(-1)} />
              <IconButton icon="chevron_right" label={t('calendar.next')} shortcut="calendar_next" onClick={() => turn(1)} />
              <Button onClick={goToday}>{t('calendar.today')}</Button>
            </>
          )}
          {/* The page itself already names the day. */}
          <h2 aria-live="polite">{!single && heading(mode, anchor, week_start)}</h2>
          {!single && (
            <div className="cal-modes" role="group" aria-label={t('calendar.mode')}>
              {(mobile ? PHONE_MODES : MODES).map((m) => <button key={m} type="button" aria-pressed={m === mode} onClick={() => setMode(m)}>{t(`calendar.${m}`)}</button>)}
            </div>
          )}
          {!mobile && (day_view || project_id) && (
            <Button variant="ghost" icon="sidebar" aria-expanded={panel} onClick={() => panelOpen.set(!panel)}>{t(day_view ? 'calendar.plan' : 'calendar.no_date')}</Button>
          )}
        </div>
        <div className="cal-main">
          <div className="cal-body" {...roving}>
            {mode === 'month' ? <MonthGrid month={anchor.slice(0, 7)} /> : mode === 'agenda' ? <Agenda /> : <TimeGrid jump={jump} />}
          </div>
          {panel && (day_view ? <PlanPanel options={options} env={env} color={color} onClose={() => panelOpen.set(false)} /> : <NoDatePanel tasks={shown.open} color={color} onClose={() => panelOpen.set(false)} />)}
        </div>
        <p className="sr-only" role="status" aria-live="assertive">{drag?.keyboard && target ? placeName(target) : ''}</p>
        {drag && <DragSource drag={drag} />}
        {slot && (
          <Popover anchor={editor.anchor} onClose={closeEditor} label={t('calendar.new_task')} className="cal-editor">
            <InlineTaskEditor onClose={closeEditor} onAdded={closeEditor} defaults={{
              ...viewDefaults(context, env, getLang()),
              due: dueAt(null, slot.date, slot.minute === null ? null : clock(slot.minute), ctx.tz, getLang()),
              ...(slot.minute !== null && { duration: { amount: slot.length, unit: 'minute' as const } }),
            }} />
          </Popover>
        )}
        {menu && (menu.pick
          ? menu.ids.every(movable) && <TaskPicker kind={menu.pick} ids={menu.ids} anchor={menu.anchor} onClose={() => setMenu(null)} />
          : <TaskMenu ids={menu.ids} anchor={menu.anchor} onClose={() => setMenu(null)} />)}
        {event && <EventPopover {...event} calendar={calendars.get(event.event.calendar_id)} onClose={() => setEvent(null)} />}
      </div>
    </CalendarContext>
  );
}

/**
 * Stands in for the dragged entry when turning the page or closing a list has removed it: drag and drop needs its data
 * until the end. An entry that comes back takes its place again.
 */
function DragSource({ drag }: { drag: Drag }) {
  const [missing, setMissing] = useState(false);
  useLayoutEffect(() => {
    if (!missing && !document.querySelector(`[data-entry="${CSS.escape(drag.source)}"]`)) setMissing(true);
  });
  return missing ? <Source drag={drag} /> : null;
}
function Source({ drag: { source, entry } }: { drag: Drag }) {
  const data: EntryDragData = { kind: 'calendar', id: entry.task!.id, label: entry.title, entry };
  useDraggable({ id: source, data });
  return null;
}

function EventPopover({ event, entry, anchor, calendar, onClose }: { event: ExternalEvent; entry: Entry; anchor: Anchor; calendar?: EventCalendar; onClose(): void }) {
  const url = event.url && safeUrl(event.url);
  return (
    <Popover anchor={anchor} onClose={onClose} label={`${t('calendar.event')}: ${entry.title}`} className="cal-event">
      <h3>{entry.title}</h3>
      <p>{entry.from === entry.to ? longDay(entry.from) : `${longDay(entry.from)} – ${longDay(entry.to)}`}{entry.start && `, ${timeRange(entry)}`}</p>
      {event.location && <p><Icon name="location" size={16} />{event.location}</p>}
      {event.description && <p className="cal-event-text">{event.description}</p>}
      {url && <p><a href={url} target="_blank" rel="noopener noreferrer">{t('calendar.event_link')}<Icon name="external" size={14} /></a></p>}
      {calendar && <p className="hint">{t('calendar.event_calendar', { name: calendar.name })}</p>}
    </Popover>
  );
}
