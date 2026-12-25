import type { CollisionDetection, DragEndEvent, DragMoveEvent, KeyboardCoordinateGetter } from '@dnd-kit/core';
import { useRef, useSyncExternalStore } from 'react';
import { effectiveDate, type FilterEnv, type ID, type Task } from '@dumpit/shared';
import { getLang, t } from '../../i18n/index.ts';
import { dispatch, type CommandInput } from '../../lib/hooks.ts';
import { byOrder, placeKeys } from '../../lib/order.ts';
import { getClient } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { INDENT, dragData, useDragKind, type DragData } from '../../shell/dnd.tsx';
import { Icon } from '../../ui/index.ts';
import { moveToProject, moveToToday, moveToTomorrow, sectionActions, title } from './actions.ts';
import type { Area, RowDrag } from './area.ts';
import { dayOrderCommands, isDayView, land, moveCommands, regroup, rootsOf, subtree, type Block, type Landing, type Row, type TaskRow } from './model.ts';
import { selected, selection } from './selection.ts';
import { useInfo } from './TaskItem.tsx';

const isRow = (x: DragData | undefined): x is RowDrag => !!x && 'row' in x;
/** Kind of the round add button of the phone, which can be dragged into a list. */
export const ADD_KIND = 'add_task';

/** Nearest row, first by column, then by height. Sidebar entries only while the pointer is over them. */
const nearest: CollisionDetection = ({ droppableContainers, droppableRects, pointerCoordinates, collisionRect }) => {
  const p = pointerCoordinates ?? { x: collisionRect.left + 12, y: collisionRect.top + Math.min(collisionRect.height / 2, 20) };
  let best: { id: string | number; dx: number; dy: number } | null = null;
  for (const c of droppableContainers) {
    const r = droppableRects.get(c.id);
    if (!r) continue;
    const dx = Math.max(r.left - p.x, 0, p.x - r.right);
    const dy = Math.max(r.top - p.y, 0, p.y - r.bottom);
    if (!isRow(c.data.current as DragData)) {
      if (!dx && !dy) return [{ id: c.id }];
    } else if (!best || dx < best.dx || (dx === best.dx && dy < best.dy)) best = { id: c.id, dx, dy };
  }
  return best && best.dx < 80 ? [{ id: best.id }] : [];
};

/** Up and down go to the next row or sidebar entry, left and right change the indent or the column, F6 changes to the sidebar and back. */
const keyboard = (columns: boolean): KeyboardCoordinateGetter => (e, { context, currentCoordinates: at }) => {
  const from = context.collisionRect;
  const over = dragData(context.over);
  if (!from) return undefined;
  const own = dragData(context.active)!;
  const rects = context.droppableContainers.getEnabled().flatMap((c) => {
    const data = c.data.current as DragData;
    const rect = context.droppableRects.get(c.id);
    const mine = isRow(data) ? data.kind.split(':')[1] === own.kind.split(':')[1] : data.view !== undefined && acceptsView(data.view);
    return rect && rect.height && mine ? [{ rect, side: !isRow(data) }] : [];
  });
  const inSidebar = !!over && !isRow(over);
  if (e.code === 'F6') {
    const target = rects.find((r) => r.side !== inSidebar);
    return target && { x: target.rect.left, y: target.rect.top };
  }
  const steps: Record<string, [x: number, y: number]> = { ArrowUp: [0, -1], KeyK: [0, -1], ArrowDown: [0, 1], KeyJ: [0, 1], ArrowLeft: [-1, 0], KeyH: [-1, 0], ArrowRight: [1, 0], KeyL: [1, 0] };
  const [dx, dy] = steps[e.code] ?? [0, 0];
  if (dx && !columns) return { ...at, x: at.x + dx * INDENT };
  const px = from.left + 12;
  const here = rects.filter((r) => r.side === inSidebar);
  if (dx) {
    const next = here.filter((r) => (r.rect.left - px) * dx > 1 && (dx > 0 || r.rect.right < px));
    const left = dx > 0 ? Math.min(...next.map((r) => r.rect.left)) : Math.max(...next.map((r) => r.rect.left));
    return next.length ? { ...at, x: left } : undefined;
  }
  const tops = here.filter((r) => r.rect.left <= px && r.rect.right >= px).map((r) => r.rect.top).filter((top) => (top - from.top) * dy > 1);
  return dy && tops.length ? { ...at, y: dy > 0 ? Math.min(...tops) : Math.max(...tops) } : undefined;
};
const acceptsView = (view: string) => view === 'inbox' || view === 'today' || view.startsWith('project:');

/** Tasks with the same date, priority and deadline have a free order among each other in the normal order of a day. */
const sameRank = (a: Task, b: Task | undefined, env: FilterEnv) =>
  !!b && effectiveDate(a, env.ctx.tz) === effectiveDate(b, env.ctx.tz) && a.priority === b.priority && a.deadline?.date === b.deadline?.date;

interface Plan { commands: CommandInput[]; landing: Landing | null; line: boolean; hint?: boolean }
const NOTHING: Plan = { commands: [], landing: null, line: false };

/** Drag and drop of tasks, sections and the add button. Returns the level of the target for screen readers. */
export function useTaskDrag(area: Area, blocks: Block[]): number | null {
  const info = useInfo();
  const { env } = info;
  const { uid, lists, options, tree, manual, mark, moving, dragged } = area;
  const ids = useRef<ID[]>([]);
  const grab = useRef(0); // from the left edge of the row to the pointer, so that the small preview is at the pointer
  const { store } = getClient();

  const side = (e: DragMoveEvent, active: RowDrag, over: RowDrag): 'before' | 'after' => {
    const touch = e.activatorEvent instanceof KeyboardEvent;
    if (!touch && e.over) {
      const start = e.activatorEvent as MouseEvent | TouchEvent;
      const y = ('touches' in start ? start.touches[0]!.clientY : start.clientY) + e.delta.y;
      return y > e.over.rect.top + e.over.rect.height / 2 ? 'after' : 'before';
    }
    // With the keyboard the task takes the place of the row it is moved to.
    const rows = lists.get(over.list)?.rows ?? [];
    const from = rows.findIndex((r) => r.key === active.row);
    return from >= 0 && from < rows.findIndex((r) => r.key === over.row) ? 'after' : 'before';
  };

  const plan = (active: RowDrag, over: RowDrag, where: 'before' | 'after', dx: number): Plan => {
    const rows = lists.get(over.list)?.rows ?? [];
    const index = rows.findIndex((r) => r.key === over.row);
    const target = rows[index];
    const from = area.rowOf(active.list, active.row) as TaskRow | undefined;
    if (!target || !from) return NOTHING;
    const roots = rootsOf(ids.current, store).filter((x) => !x.checked);
    const { ids: below, levels } = subtree(roots.map((x) => x.id), info.children);
    const { block } = target;
    if (target.type === 'tomorrow') return { ...NOTHING, landing: { block, depth: 0, parent_id: null } };
    if (!roots.length || block.section?.is_archived) return NOTHING;
    const landing = land(rows, index, where, below, tree, from.depth + Math.round(dx / INDENT), levels);
    if (!landing) return NOTHING;
    if (tree) {
      const to = { project_id: area.context.project_id!, section_id: block.section?.id ?? null, parent_id: null };
      if (manual) return { commands: moveCommands(roots, { ...to, ...landing }, store), landing, line: true };
      if (roots.every((x) => x.section_id === to.section_id)) return NOTHING;
      return { commands: moveCommands(roots, to, store), landing, line: false };
    }
    const same = from.block === block;
    const by_day = isDayView(options.view) && options.group_by === 'none';
    if (by_day && block.kind === 'day') {
      const order = options.sort_by === 'manual' || options.sort_by === 'smart';
      const near = block.tasks.filter((x) => !below.has(x.id));
      const i = near.findIndex((x) => x.id === (landing.before ?? landing.after)) + (landing.after ? 1 : 0);
      const free = options.sort_by === 'manual' || (same && roots.every((x) => sameRank(x, near[i - 1], env) || sameRank(x, near[i], env)));
      const dates = same ? [] : roots.flatMap((x) => regroup(x, from.block, block, options, env, info.lang) ?? []);
      const orders = order && free ? dayOrderCommands(block.tasks.filter((x) => !x.checked), roots.map((x) => x.id), landing, env) : [];
      return { commands: [...dates, ...orders], landing, line: order && (free || same), hint: same && !free };
    }
    if (same) return NOTHING;
    const parts = roots.map((x) => regroup(x, from.block, block, options, env, info.lang));
    return parts.some((x) => x === null) ? NOTHING : { commands: parts.flatMap((x) => x!), landing, line: false };
  };

  const show = (over: RowDrag, p: Plan, side: 'before' | 'after') => {
    const where = area.rowOf(over.list, over.row)?.type === 'block' ? 'after' : side; // on a heading = first in the block
    const next = p.landing && {
      list: over.list, block: p.landing.block.key, depth: p.landing.depth, line: p.line ? where : null,
      row: p.line || over.row === 'tomorrow' ? over.row : headKey(over.list, p.landing.block),
    };
    const old = mark.get();
    if (next?.row !== old?.row || next?.list !== old?.list || next?.line !== old?.line || next?.depth !== old?.depth) mark.set(next);
  };
  const headKey = (list: string, block: Block) => lists.get(list)?.rows.find((r) => r.type === 'block' && r.block === block)?.key ?? block.key;
  const reset = () => { mark.set(null); moving.set(new Set()); dragged.set(null); };

  useDragKind(`task:${uid}`, {
    accepts: (target) => (isRow(target) ? target.kind === `row:${uid}` : !!target.view && acceptsView(target.view)),
    collision: nearest,
    keyboard: keyboard(options.layout === 'board'),
    overlay: (a) => {
      const task = store.get('task', a.id);
      return task && (
        <div className="drag-task" style={{ marginLeft: grab.current }}><span className={`tick tick-p${task.priority}`} /><span className="nav-title">{title(task)}</span>{ids.current.length > 1 && <span className="drag-count">{ids.current.length}</span>}</div>
      );
    },
    onStart: (e) => {
      const active = dragData(e.active) as RowDrag;
      const start = e.activatorEvent;
      const x = start instanceof KeyboardEvent ? 0 : 'touches' in start ? (start as TouchEvent).touches[0]!.clientX : (start as MouseEvent).clientX;
      grab.current = Math.max(0, x - (e.active.rect.current.initial?.left ?? document.querySelector(`[data-row="${CSS.escape(active.row)}"]`)?.getBoundingClientRect().left ?? 0) - 24);
      // In the order of the screen, which is then the order at the new place.
      ids.current = selected.get().has(active.id) ? [...new Set(area.order())].filter((id) => selected.get().has(id)) : [active.id];
      moving.set(subtree(ids.current, info.children).ids);
      dragged.set({ list: active.list, row: active.row });
    },
    onMove: (e) => {
      const [active, over] = [dragData(e.active), dragData(e.over)];
      if (!isRow(active) || !isRow(over)) return mark.set(null);
      const where = side(e, active, over);
      show(over, plan(active, over, where, e.delta.x), where);
    },
    onEnd: (e: DragEndEvent) => {
      const [active, over] = [dragData(e.active), dragData(e.over)];
      reset();
      if (!isRow(active)) return;
      const { type } = e.activatorEvent;
      // A long press without movement selects, as there is no Ctrl key on a phone.
      if (type === 'touchstart' && Math.abs(e.delta.x) + Math.abs(e.delta.y) < 8) return selection.toggle(active.id);
      if (!over) return;
      if (!isRow(over)) {
        if (over.view === 'today') moveToToday(ids.current);
        else {
          const project_id = over.view === 'inbox' ? store.list('project', { is_inbox: true, owner_id: env.user_id })[0]?.id : over.view!.slice(8);
          if (project_id) moveToProject(ids.current, { project_id, section_id: null });
        }
        return selection.clear();
      }
      if (over.row === 'tomorrow') return void moveToTomorrow(ids.current);
      const { commands, hint } = plan(active, over, side(e, active, over), e.delta.x);
      if (commands.length) dispatch(commands, { toast: t('tasks.moved_here_n', { n: ids.current.length }) });
      else if (hint) toast(t('tasks.manual_hint'), { action: { label: t('tasks.sort_manually'), run: () => { dispatch({ type: 'view_options_set', args: { view: options.view, sort_by: 'manual' } }); } } });
    },
    onCancel: reset,
  });

  const sectionTarget = (active: DragData, over: DragData | undefined) => {
    if (!isRow(active) || !isRow(over)) return null;
    const row = area.rowOf(over.list, over.row);
    const order = blocks.flatMap((b) => (b.section && !b.section.is_archived ? b.section : [])).sort(byOrder);
    const [from, to] = [order.findIndex((s) => s.id === active.id), order.findIndex((s) => s.id === row?.block.section?.id)];
    return row && from >= 0 && to >= 0 && from !== to ? { order, from, to, row } : null;
  };
  useDragKind(`section:${uid}`, {
    accepts: (target) => (isRow(target) ? target.kind === `row:${uid}` && isHead(area.rowOf(target.list, target.row)) : !!target.view?.startsWith('project:')),
    collision: nearest,
    keyboard: keyboard(options.layout === 'board'),
    overlay: (a) => <div className="drag-task"><Icon name="drag" size={16} /><span className="nav-title">{a.label}</span></div>,
    onMove: (e) => {
      const over = dragData(e.over);
      const target = sectionTarget(dragData(e.active)!, over);
      mark.set(target && isRow(over) ? { list: over.list, row: over.row, block: target.row.block.key, line: target.from < target.to ? 'after' : 'before', depth: 0, section: true } : null);
    },
    onEnd: (e) => {
      reset();
      const [active, over] = [dragData(e.active)!, dragData(e.over)];
      if (over && !isRow(over)) return sectionActions.move(active.id, over.view!.slice(8));
      const target = sectionTarget(active, over);
      if (!target) return;
      const order = [...target.order];
      order.splice(target.to, 0, ...order.splice(target.from, 1));
      dispatch({ type: 'section_reorder', args: { items: placeKeys(order, active.id) } }, { toast: t('tasks.section_moved') });
    },
    onCancel: reset,
  });

  /** Place of the add button: the far left edge makes a section, the right half of a row a sub-task. */
  const addPlace = (e: DragMoveEvent) => {
    const over = dragData(e.over);
    if (!isRow(over) || !e.over) return null;
    const rows = lists.get(over.list)?.rows ?? [];
    const index = rows.findIndex((r) => r.key === over.row);
    const row = rows[index];
    if (!row || !row.block.defaults) return null;
    const touch = (e.activatorEvent as TouchEvent).touches?.[0];
    const start = touch ?? (e.activatorEvent as MouseEvent);
    const [x, y] = [start.clientX + e.delta.x - e.over.rect.left, start.clientY + e.delta.y - e.over.rect.top];
    const where = y > e.over.rect.height / 2 ? 'after' as const : 'before' as const;
    const depth = row.type === 'task' ? row.depth + (x > e.over.rect.width / 2 ? 1 : 0) : 0;
    const landing = land(rows, index, where, new Set(), tree, depth);
    return landing && { over, where, landing, section: area.sections && x < 28 };
  };
  useDragKind(ADD_KIND, {
    accepts: (target) => target.kind === `row:${uid}` && area.add,
    collision: nearest,
    overlay: () => <div className="fab floating"><Icon name="plus" size={26} /></div>,
    onMove: (e) => {
      const p = addPlace(e);
      mark.set(p && {
        list: p.over.list, block: p.landing.block.key, depth: p.section ? -1 : p.landing.depth, line: manual || p.section ? p.where : null,
        row: manual || p.section ? p.over.row : headKey(p.over.list, p.landing.block),
      });
    },
    onEnd: (e) => {
      const p = addPlace(e);
      reset();
      if (!p) return;
      const { block, before, after, parent_id } = p.landing;
      if (p.section) return area.setSectionEditor({ after: block.section?.id ?? null });
      area.startAdd(block, !manual ? undefined : before ? { before } : after ? { after } : undefined, manual ? parent_id : null);
    },
    onCancel: reset,
  });
  return useSyncExternalStore(mark.subscribe, () => (tree ? mark.get()?.depth ?? null : null));
}
const isHead = (row: Row | undefined) => row?.type === 'block' && !!row.block.section && !row.block.section.is_archived;
