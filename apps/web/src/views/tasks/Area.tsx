import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ID, SortBy, Task, ViewOptions } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { dispatch } from '../../lib/hooks.ts';
import { useLayer } from '../../lib/layers.ts';
import { createValue } from '../../lib/store.ts';
import { setQuery, useRoute } from '../../lib/router.ts';
import { useShortcut, type ShortcutId } from '../../lib/shortcuts.ts';
import { getClient } from '../../lib/session.ts';
import type { TaskPosition } from '../task/index.ts';
import { assignees } from '../task/logic.ts';
import { complete, copyLinks, indent, leaving, remove, removeDate, reopen, setDeadline, setPriority, showInProject, tasksById } from './actions.ts';
import { AreaContext, flip, flipped, type Area, type DropMark, type Jump, type ListHandle } from './area.ts';
import type { TaskContext } from './context.ts';
import { useTaskDrag } from './drag.tsx';
import { HostProvider, mayEdit, useHost, type PickKind } from './host.tsx';
import { buildBlocks, isManual, isTree, type Block, type Editor, type SectionEditor, type TaskGroup, type TaskRow, type ViewTask } from './model.ts';
import { selection, useSelection } from './selection.ts';
import { SelectionBar } from './SelectionBar.tsx';
import { ItemContext, openTask, useCoarse, useItemInfo } from './TaskItem.tsx';

/** Completed tasks stay for the moment of the animation, in the lists they were in. */
function useLeaving(lists: TaskGroup[]): TaskGroup[] {
  const gone = leaving.use();
  const before = useRef<Set<ID>[]>([]);
  useEffect(() => { if (!gone.size) before.current = lists.map((l) => new Set(l.tasks.map((x) => x.id))); }, [lists, gone]);
  return useMemo(() => (gone.size ? lists.map((l, i) => {
    const here = new Set(l.tasks.map((x) => x.id));
    const extra = [...gone.values()].filter((x) => !here.has(x.id) && before.current[i]?.has(x.id));
    return extra.length ? { ...l, tasks: [...l.tasks, ...extra] } : l;
  }) : lists), [lists, gone]);
}

export interface AreaProps { lists: TaskGroup[]; options: ViewOptions; context: TaskContext; completed?: ViewTask[]; jump?: Jump; children(blocks: Block[]): ReactNode }

/** Everything the layouts share: blocks, open and closed parts, editors, focus, shortcuts, menus, drag and drop, selection. */
export function TaskArea({ lists: given, options, context, completed, jump, children }: AreaProps) {
  const info = useItemInfo();
  const { env, lang } = info;
  const lists = useLeaving(given);

  const blocks = useMemo(() => buildBlocks(lists, options, context, env, lang, completed), [lists, options, context, env, lang, completed]);
  const coarse = useCoarse();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [sectionEditor, setSectionEditor] = useState<SectionEditor | null>(null);
  const flips = flipped.use();
  const [fixed] = useState(() => ({
    uid: crypto.randomUUID().slice(0, 8), lists: new Map<string, ListHandle>(), focused: createValue<string | null>(null),
    mark: createValue<DropMark | null>(null), moving: createValue<ReadonlySet<ID>>(new Set()), dragged: createValue<{ list: string; row: string } | null>(null),
    jump: jump ?? { current: null }, last: { current: null as { list: string; key: string; id: ID; index: number } | null },
  }));

  const project = context.project_id;
  const readonly = !!context.readonly;
  const tree = isTree(options, context);
  const manual = isManual(options, context);
  const add = !readonly && (!project || mayEdit(project, 'add_task'));
  const sections = !readonly && tree && !!project && mayEdit(project, 'manage_sections');
  const { view } = options;

  const area = useMemo<Area>(() => {
    const flags = new Set(flips);
    const treeKey = (id: ID) => (tree ? `tree:${id}` : id);
    const blockKey = (b: Block) => (b.section ? `section:${b.section.id}` : `${view}|${b.key}`);
    const saves = (task: Task) => tree && !readonly && !task.checked && mayEdit(task.project_id);
    return {
      ...fixed, context, options, tree, manual, add, sections, readonly, coarse, showProject: !project, editor, sectionEditor, setEditor,
      isOpen: (task) => (tree && !task.is_collapsed) !== flags.has(treeKey(task.id)),
      isBlockOpen: (b) => !b.section?.is_collapsed !== flags.has(blockKey(b)),
      rowOf: (list, key) => fixed.lists.get(list)?.rows.find((r) => r.key === key),
      order: () => [...fixed.lists.values()].flatMap((l) => l.rows.flatMap((r) => (r.type === 'task' ? r.task.id : []))),
      toggle(row) {
        if (saves(row.task) && !flags.has(treeKey(row.task.id))) dispatch({ type: 'task_update', args: { id: row.task.id, is_collapsed: !row.task.is_collapsed } });
        else flip([treeKey(row.task.id)]);
      },
      toggleBlock(b) {
        if (b.section && !readonly && !flags.has(blockKey(b)) && mayEdit(b.section.project_id)) dispatch({ type: 'section_update', args: { id: b.section.id, is_collapsed: !b.section.is_collapsed } });
        else flip([blockKey(b)]);
      },
      setSectionEditor(e) { setEditor(null); setSectionEditor(e); },
      edit(row) { if (!row.task.checked && mayEdit(row.task.project_id)) { setSectionEditor(null); setEditor({ task_id: row.task.id, key: row.key }); } },
      startAdd(block, position, parent_id) {
        if (!block.defaults || !add) return;
        setSectionEditor(null);
        setEditor({ block: block.key, position, parent_id, defaults: block.defaults });
      },
    };
  }, [fixed, flips, context, options, tree, manual, add, sections, readonly, coarse, project, editor, sectionEditor, view]);

  // A focused row that goes away (completed, moved, indented) hands the focus on. React sends no blur event for removed elements.
  useEffect(() => {
    const { last, lists: shown } = fixed;
    if (!last.current || editor || document.activeElement !== document.body) return;
    const { list, key, id, index } = last.current;
    if (shown.get(list)?.rows.some((r) => r.key === key)) return; // only scrolled away
    for (const l of shown.values()) {
      const row = l.rows.find((r) => r.type === 'task' && r.task.id === id);
      if (row) return l.focus(row.key);
    }
    const rows = shown.get(list)?.rows.filter((r) => r.type === 'task') ?? [];
    if (rows.length) shown.get(list)!.focus(rows[Math.min(index, rows.length - 1)]!.key);
  });

  useEffect(() => { setEditor(null); setSectionEditor(null); fixed.focused.set(null); return selection.clear; }, [view, fixed]);

  const rowFor = useCallback((ids: ID[]): { row: TaskRow; list: string } | null => {
    if (ids.length !== 1) return null;
    const key = fixed.focused.get();
    for (const [list, l] of fixed.lists) {
      const mine = l.rows.filter((r): r is TaskRow => r.type === 'task' && r.task.id === ids[0]);
      const row = mine.find((r) => r.key === key) ?? mine[0];
      if (row) return { row, list };
    }
    return null;
  }, [fixed]);
  const insert = (row: TaskRow, position: TaskPosition) => () => area.startAdd(row.block, position);

  return (
    <ItemContext value={info}>
      <AreaContext value={area}>
        <HostProvider extras={(ids) => {
          const hit = rowFor(ids);
          return {
            ...(hit && !hit.row.task.checked && {
              edit: () => area.edit(hit.row),
              ...(manual && add && { addAbove: insert(hit.row, { before: hit.row.task.id }), addBelow: insert(hit.row, { after: hit.row.task.id }) }),
              ...(manual && { indent: () => indent(ids[0]!, 1), outdent: () => indent(ids[0]!, -1) }),
            }),
            ...(ids.length === 1 && { select: () => selection.toggle(ids[0]!) }),
          };
        }}>
          <div className="task-area" onFocus={(e) => {
            const row = (e.target as Element).closest<HTMLElement>('[data-row][data-list]');
            if (!row) return;
            const { list = '', row: key = '', task = '' } = row.dataset;
            fixed.focused.set(key);
            fixed.last.current = { list, key, id: task, index: fixed.lists.get(list)?.rows.filter((r) => r.type === 'task').findIndex((r) => r.key === key) ?? 0 };
          }} onBlur={(e) => { if (!e.relatedTarget?.closest('.dialog, .popover')) fixed.last.current = null; }}>
            {children(blocks)}
          </div>
          <Arrive area={area} blocks={blocks} />
          {!readonly && <AreaTools area={area} blocks={blocks} />}
        </HostProvider>
      </AreaContext>
    </ItemContext>
  );
}

/** `?focus=<task>` and `?section=<section>`: opens what hides the target, one step per render, and moves there. */
function Arrive({ area, blocks }: { area: Area; blocks: Block[] }) {
  const { focus, section } = useRoute().query;
  useEffect(() => {
    if (!focus && !section) return;
    const done = () => setQuery({ focus: undefined, section: undefined }, { replace: true });
    const block = blocks.find((b) => (focus ? b.tasks.some((x) => x.id === focus) : b.section?.id === section));
    if (!block) return done();
    if (!area.isBlockOpen(block)) return area.toggleBlock(block);
    if (!focus) { area.jump.current?.(block.key); return done(); }
    const { store } = getClient();
    for (let up = store.get('task', focus)?.parent_id; up; up = store.get('task', up)?.parent_id) {
      const parent = store.get('task', up);
      if (parent && area.tree && !area.isOpen(parent)) return area.toggle({ task: parent } as TaskRow);
    }
    for (const list of area.lists.values()) {
      const row = list.rows.find((r) => r.type === 'task' && r.task.id === focus);
      if (row) { list.focus(row.key); break; }
    }
    done();
  }, [focus, section, area, blocks]);
  return null;
}

/** Views whose options can be saved. */
const STORED = /^(today|upcoming|assigned|(project|filter|label):)/;

/** The parts that need the menus of the host: drag and drop, shortcuts, toolbar of the selection. */
function AreaTools({ area, blocks }: { area: Area; blocks: Block[] }) {
  const level = useTaskDrag(area, blocks);
  const host = useHost()!;
  const { ids: selected } = useSelection();
  useLayer(selected.size > 0, false, selection.clear);
  // Selected tasks that have disappeared, for example completed ones, must not be changed unseen.
  useEffect(() => {
    if (!selected.size || leaving.get().size) return;
    const left = [...selected].filter((id) => getClient().store.get('task', id));
    if (left.length !== selected.size) selection.set(left);
  }, [selected, blocks]);
  const { options, tree, lists, focused } = area;
  const { view } = options;

  const current = (): { row: TaskRow; list: string; el: HTMLElement } | null => {
    const el = document.activeElement?.closest<HTMLElement>('[data-row][data-list]');
    const row = el && area.rowOf(el.dataset.list!, el.dataset.row!);
    return row?.type === 'task' ? { row, list: el!.dataset.list!, el: el! } : null;
  };
  /** The selection, otherwise the focused task. */
  const targets = (): ID[] => {
    if (selected.size) return [...selected];
    const c = current();
    return c && !c.row.task.occurrence_of ? [c.row.task.id] : [];
  };
  const on = (id: ShortcutId, run: (ids: ID[]) => void | boolean) => ({ id, run: () => { const ids = targets(); return ids.length ? run(ids) : false; } });
  const picker = (id: ShortcutId, kind: PickKind) => on(id, (ids) => {
    if (kind === 'assign' && !tasksById(ids).every((x) => assignees(getClient().store, x.project_id, getClient().meta.users).length)) return;
    host.pick(kind, ids, current()?.el ?? document.querySelector<HTMLElement>('.selection-bar') ?? { x: innerWidth / 2, y: innerHeight / 2 });
  });
  const single = (id: ShortcutId, run: (row: TaskRow) => void) => ({ id, run: () => { const c = current(); if (!c) return false; run(c.row); return true; } });

  /** Moves the focus; in the board left and right go to the next column. */
  const move = (dx: number, dy: number): boolean => {
    const names = [...lists.keys()].filter((l) => lists.get(l)!.rows.some((r) => r.type === 'task'));
    const order = names.length > 1 ? blocks.map((b) => b.key).filter((k) => names.includes(k)) : names;
    const c = current();
    const keysOf = (l: string) => lists.get(l)!.rows.flatMap((r) => (r.type === 'task' ? r.key : []));
    if (!c) {
      const key = focused.get();
      const list = order.find((l) => key !== null && keysOf(l).includes(key)) ?? order[0];
      if (!list || dx) return false;
      const keys = keysOf(list);
      lists.get(list)!.focus(key !== null && keys.includes(key) ? key : keys[0]!);
      return true;
    }
    const keys = keysOf(c.list);
    const i = keys.indexOf(c.row.key);
    if (dx) {
      const next = order[order.indexOf(c.list) + dx];
      if (order.length > 1) { if (next) { const other = keysOf(next); lists.get(next)!.focus(other[Math.min(i, other.length - 1)]!); } return true; }
      if (c.row.open !== null && c.row.open === dx < 0) area.toggle(c.row);
      return true;
    }
    const target = keys[i + dy];
    if (target) lists.get(c.list)!.focus(target);
    return true;
  };

  const startAdd = (top: boolean) => {
    const c = current();
    const block = c?.row.block.defaults ? c.row.block : blocks.find((b) => b.defaults);
    if (!block || !area.add) return false;
    if (!area.isBlockOpen(block)) area.toggleBlock(block);
    area.startAdd(block, top ? 'top' : undefined);
    const list = lists.size > 1 ? lists.get(block.key) : [...lists.values()][0];
    // Far away rows are not rendered yet; a visible editor scrolls into view by itself.
    setTimeout(() => { if (!document.querySelector('.editor-row')) list?.scrollTo(`${block.key}|new|${top ? 'top' : 'end'}`); });
    return true;
  };
  const sort = (id: ShortcutId, sort_by: SortBy) => ({ id, run: () => (STORED.test(view) ? dispatch({ type: 'view_options_set', args: { view, sort_by, sort_dir: 'asc' } }) : false) });
  /** Closes all sections, groups and sub-tasks, or opens them when nothing is left to close. */
  const collapseAll = () => {
    const parents = tree ? parentsOf(blocks) : [];
    const foldable = blocks.filter((b) => (options.layout === 'board' ? b.section : b.kind !== 'plain'));
    const rows = tree ? [] : [...lists.values()].flatMap((l) => l.rows).filter((r) => r.type === 'task' && r.open !== null);
    const close = foldable.some(area.isBlockOpen) || parents.some((x) => area.isOpen(x)) || rows.some((r) => r.type === 'task' && r.open);
    const wrong = foldable.filter((b) => area.isBlockOpen(b) === close);
    const commands = [
      ...wrong.filter((b) => b.section && mayEdit(b.section.project_id) && b.section.is_collapsed !== close).map((b) => ({ type: 'section_update', args: { id: b.section!.id, is_collapsed: close } })),
      ...parents.filter((x) => mayEdit(x.project_id) && x.is_collapsed !== close).map((x) => ({ type: 'task_update', args: { id: x.id, is_collapsed: close } })),
    ];
    if (commands.length) dispatch(commands);
    flip([
      ...wrong.filter((b) => !b.section).map((b) => `${view}|${b.key}`),
      ...rows.flatMap((r) => (r.type === 'task' && r.open === close ? r.task.id : [])),
    ]);
  };

  const handlers: { id: ShortcutId; run(): void | boolean }[] = [
    sort('sort_date', 'due_date'), sort('sort_priority', 'priority'), sort('sort_name', 'alphabetically'), sort('sort_assignee', 'assignee'),
    { id: 'focus_up', run: () => move(0, -1) }, { id: 'focus_down', run: () => move(0, 1) },
    { id: 'focus_left', run: () => move(-1, 0) }, { id: 'focus_right', run: () => move(1, 0) },
    { id: 'add_bottom', run: () => startAdd(false) }, { id: 'add_top', run: () => startAdd(true) },
    { id: 'add_section', run: () => { if (!area.sections) return false; area.setSectionEditor({ after: current()?.row.block.section?.id ?? blocks.findLast((b) => !b.section?.is_archived)?.section?.id ?? null }); return true; } },
    { id: 'collapse_all', run: collapseAll }, { id: 'collapse_view', run: collapseAll },
    on('complete', (ids) => { if (tasksById(ids).every((x) => x.checked)) reopen(ids); else complete(ids); }),
    single('open_task', (row) => openTask(row.task)), single('edit_task', area.edit), single('open_in_project', (row) => showInProject(row.task)),
    single('comment', (row) => openTask(row.task, 'new')),
    picker('set_date', 'date'), on('remove_date', removeDate), picker('set_deadline', 'deadline'), on('remove_deadline', (ids) => setDeadline(ids, null)),
    on('priority_1', (ids) => setPriority(ids, 1)), on('priority_2', (ids) => setPriority(ids, 2)), on('priority_3', (ids) => setPriority(ids, 3)), on('priority_4', (ids) => setPriority(ids, 4)),
    picker('priority_menu', 'priority'), picker('set_labels', 'labels'), picker('assign', 'assign'), picker('move_to', 'move'),
    on('more_actions', (ids) => host.menu(ids, current()?.el ?? document.querySelector<HTMLElement>('.selection-bar')!)),
    { id: 'select_task', run: () => { const c = current(); if (!c || c.row.task.occurrence_of) return false; selection.toggle(c.row.task.id); return true; } },
    { id: 'focus_selection_bar', run: () => { const bar = document.querySelector<HTMLElement>('.selection-bar button'); bar?.focus(); return !!bar; } },
    on('delete_task', (ids) => { void remove(ids); }), on('copy_link', copyLinks),
    on('indent', (ids) => { if (area.manual && ids.length === 1) indent(ids[0]!, 1); }), on('outdent', (ids) => { if (area.manual && ids.length === 1) indent(ids[0]!, -1); }),
    single('toggle_subtasks', (row) => { if (row.open !== null) area.toggle(row); }),
  ];
  return (
    <>
      {handlers.map((h) => <Shortcut key={h.id} {...h} />)}
      <div className="sr-only" aria-live="polite">{level !== null && t('shell.drag_level', { n: level + 1 })}</div>
      {selected.size > 0 && <SelectionBar ids={[...selected]} order={area.order} />}
    </>
  );
}
/** Tasks of the blocks that have sub-tasks. */
function parentsOf(blocks: Block[]): Task[] {
  return blocks.flatMap((b) => { const parents = new Set(b.tasks.map((x) => x.parent_id)); return b.tasks.filter((x) => parents.has(x.id) && !x.checked); });
}
function Shortcut({ id, run }: { id: ShortcutId; run(): void | boolean }) {
  useShortcut(id, run);
  return null;
}
