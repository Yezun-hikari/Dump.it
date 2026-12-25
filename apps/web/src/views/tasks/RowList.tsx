import { useDraggable, useDroppable } from '@dnd-kit/core';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { ID, Task } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { INDENT } from '../../shell/dnd.tsx';
import { Button, Icon } from '../../ui/index.ts';
import { InlineTaskEditor } from '../task/index.ts';
import { title } from './actions.ts';
import { useArea, type RowDrag } from './area.ts';
import { BlockHead, SectionForm } from './BlockHead.tsx';
import { useHost } from './host.tsx';
import { buildRows, type Block, type Row, type TaskRow, type ViewTask } from './model.ts';
import { selected } from './selection.ts';
import { TableCells } from './TableCells.tsx';
import { rowClick, TaskBody, useInfo, useSwipe } from './TaskItem.tsx';
import { useWindow } from './window.ts';

export type Look = 'row' | 'card' | 'table';
const HEIGHTS: Record<Look, number> = { row: 46, card: 84, table: 40 };

/** Line or frame that shows where a dragged task would land. */
function useMark(list: string, key: string) {
  const { mark } = useArea();
  return useSyncExternalStore(mark.subscribe, () => { const m = mark.get(); return m?.list === list && m.row === key ? m : null; });
}
/** Every row can be dropped on, also headings and buttons. */
export function useDropRow(list: string, row: string, label: string) {
  const { uid } = useArea();
  const data: RowDrag = { kind: `row:${uid}`, id: row, label, list, row };
  const { setNodeRef } = useDroppable({ id: `${uid}:${list}:${row}`, data });
  return { setNodeRef, mark: useMark(list, row) };
}
const Line = ({ mark }: { mark: ReturnType<typeof useMark> }) =>
  (mark?.line ? <div className={`drop-line drop-${mark.line}`} style={{ left: mark.depth * INDENT + 28 }} aria-hidden="true" /> : null);

const TaskRowView = memo(function TaskRowView({ list, rowKey, task, depth, open, count, tab, look, index, total }: {
  list: string; rowKey: string; task: ViewTask; depth: number; open: boolean | null; count: number; tab: boolean; look: Look; index: number; total: number;
}) {
  const area = useArea();
  const host = useHost();
  const { uid, coarse, readonly } = area;
  const still = readonly || task.checked;
  const data: RowDrag = { kind: `task:${uid}`, id: task.id, label: title(task), list, row: rowKey };
  const { setNodeRef: dragRef, setActivatorNodeRef, listeners, attributes } = useDraggable({ id: `${uid}:drag:${list}:${rowKey}`, data, disabled: still });
  const { setNodeRef: dropRef, mark } = useDropRow(list, rowKey, title(task));
  const isSelected = useSyncExternalStore(selected.subscribe, () => selected.get().has(task.id));
  const isMoving = useSyncExternalStore(area.moving.subscribe, () => area.moving.get().has(task.id));
  const { handlers, offset, behind } = useSwipe(task, coarse && !readonly && !task.occurrence_of);
  const row = () => area.rowOf(list, rowKey) as TaskRow;
  const latest = useMemo(() => ({
    toggle: () => area.toggle(area.rowOf(list, rowKey) as TaskRow), edit: () => area.edit(area.rowOf(list, rowKey) as TaskRow),
  }), [area, list, rowKey]);
  const ref = useCallback((el: HTMLElement | null) => { dragRef(el); setActivatorNodeRef(el); dropRef(el); }, [dragRef, setActivatorNodeRef, dropRef]);
  const editable = !still && !task.occurrence_of;
  return (
    <div ref={ref} role={look === 'table' ? 'row' : 'listitem'} aria-setsize={look === 'table' ? undefined : total} aria-posinset={look === 'table' ? undefined : index}
      tabIndex={tab ? 0 : -1} data-row={rowKey} data-task={task.id} data-list={list}
      aria-describedby={still ? undefined : attributes['aria-describedby']} aria-selected={look === 'table' ? isSelected : undefined}
      className={`task-row ${isSelected ? 'selected' : ''} ${isMoving ? 'moving' : ''} ${task.checked ? 'done' : ''}`} style={{ ['--depth' as string]: depth }}
      {...listeners} {...handlers}
      onClick={(e) => { if (!readonly) rowClick(e, task, coarse, area.order, editable ? () => area.edit(row()) : undefined); }}
      onContextMenu={(e) => {
        if (readonly || task.occurrence_of || (e.target as Element).closest('a')) return;
        e.preventDefault(); // on touch screens a long press selects or moves
        if (!coarse) host?.menu(selected.get().has(task.id) ? [...selected.get()] : [task.id], { x: e.clientX, y: e.clientY });
      }}>
      {behind}
      <div className="task" style={offset ? { translate: `${offset}px 0` } : undefined}>
        {isSelected && look !== 'table' && <span className="sr-only">{t('tasks.selected')}</span>}
        {depth > 0 && <span className="sr-only">{t('shell.drag_level', { n: depth + 1 })}</span>}
        {look === 'table'
          ? <TableCells task={task} open={open} count={count} tab={tab} onToggle={latest.toggle} onEdit={editable ? latest.edit : undefined} />
          : <TaskBody task={task} open={open} count={count} showProject={area.showProject} tab={tab} readonly={readonly} onToggle={latest.toggle} onEdit={latest.edit} />}
      </div>
      <Line mark={mark} />
    </div>
  );
});

function PlainRow({ list, row, label, children, className = '' }: { list: string; row: Row; label: string; children: ReactNode; className?: string }) {
  const { setNodeRef, mark } = useDropRow(list, row.key, label);
  return <div ref={setNodeRef} role="presentation" className={`plain-row ${className} ${mark && !mark.line ? 'drop' : ''}`}>{children}<Line mark={mark} /></div>;
}

function EditorRow({ row }: { row: Extract<Row, { type: 'editor' }> }) {
  const area = useArea();
  const { editor, depth, block } = row;
  const done = () => {
    area.setEditor(null);
    const key = area.focused.get();
    requestAnimationFrame(() => { if (key && document.activeElement === document.body) for (const l of area.lists.values()) l.focus(key); });
  };
  const add = (position: { before: ID } | { after: ID }) => area.startAdd(block, position);
  return (
    <div className="editor-row" style={{ ['--depth' as string]: depth }}>
      {'task_id' in editor
        ? <InlineTaskEditor key={editor.task_id} task={{ id: editor.task_id }} defaults={block.defaults ?? {}} onClose={(next) => (next ? add(next) : done())} />
        : (
          <InlineTaskEditor defaults={{ ...editor.defaults, ...(editor.parent_id && { parent_id: editor.parent_id }) }} position={editor.position} onClose={(next) => (next ? add(next) : done())}
            // The next task goes below the new one; with "before" and at the end the place is right already.
            onAdded={(id) => { if (editor.position === 'top' || (typeof editor.position === 'object' && 'after' in editor.position)) area.setEditor({ ...editor, position: { after: id } }); }} />
        )}
    </div>
  );
}

export function RowList({ id, blocks, look, headers, children, tomorrow = false, more, onMore, label }: {
  id: string; blocks: Block[]; look: Look; headers: boolean | 'all'; children?: Map<ID, Task[]>; tomorrow?: boolean; more?: boolean; onMore?(): void; label: string;
}) {
  const area = useArea();
  const { tree, add, sections, editor, sectionEditor, isOpen, isBlockOpen, lists } = area;
  const info = useInfo();
  const below = children ?? info.children;
  const all = useMemo(
    () => buildRows(blocks, { tree, children: below, isOpen, isBlockOpen, editor, sectionEditor, headers, add, sections: sections && headers === true, tomorrow, more }),
    [blocks, tree, below, isOpen, isBlockOpen, editor, sectionEditor, headers, add, sections, tomorrow, more],
  );
  // The head of a column stays outside of the scrolling part.
  const rows = useMemo(() => (headers === 'all' ? all.filter((r) => r.type !== 'block' && r.type !== 'list' && r.type !== 'section_editor') : all), [all, headers]);
  const keys = useMemo(() => rows.map((r) => r.key), [rows]);
  const win = useWindow(keys, (i) => (rows[i]!.type === 'task' ? HEIGHTS[look] : rows[i]!.type === 'section_add' ? 14 : 44));

  const { scrollTo } = win;
  useLayoutEffect(() => {
    const element = (key: string) => win.root.current?.querySelector<HTMLElement>(`[data-row="${CSS.escape(key)}"]`);
    lists.set(id, {
      rows: all,
      focus(key) {
        if (!keys.includes(key)) return;
        const el = element(key);
        if (el) return el.focus();
        scrollTo(key, 200);
        let tries = 10;
        const wait = () => { const later = element(key); if (later) later.focus({ preventScroll: true }); else if (--tries) requestAnimationFrame(wait); };
        requestAnimationFrame(wait);
      },
      scrollTo: (key) => scrollTo(key, look === 'row' ? document.querySelector('.view-header')?.clientHeight ?? 0 : 0),
    });
    if (id === 'main') area.jump.current = lists.get(id)!.scrollTo;
  });
  useEffect(() => () => { lists.delete(id); }, [lists, id]);

  const focused = area.focused.use();
  const tasks = useMemo(() => rows.filter((r) => r.type === 'task'), [rows]);
  const place = useMemo(() => new Map(tasks.map((r, i) => [r.key, i + 1])), [tasks]);
  const tab = focused !== null && place.has(focused) ? focused : tasks[0]?.key;

  const render = (row: Row) => {
    switch (row.type) {
      case 'task': return <TaskRowView list={id} rowKey={row.key} task={row.task} depth={row.depth} open={row.open} count={row.count} tab={row.key === tab} look={look} index={place.get(row.key)!} total={tasks.length} />;
      case 'list': return <h2 className="list-title">{row.block.list}</h2>;
      case 'block': return <BlockHead list={id} block={row.block} />;
      case 'editor': return <EditorRow row={row} />;
      case 'section_editor': return <SectionForm section={sectionEditor && 'id' in sectionEditor ? row.block.section : undefined} after={row.block.section?.id ?? null} />;
      case 'section_add': return (
        <button type="button" className={`section-add ${row === rows.at(-1) ? 'last' : ''}`} onClick={() => area.setSectionEditor({ after: row.block.section?.id ?? null })}><span>{t('tasks.section_add')}</span></button>
      );
      case 'add': return (
        <PlainRow list={id} row={row} label={t('tasks.end_of', { name: row.block.title })}>
          <button type="button" className="add-row" onClick={() => area.startAdd(row.block)}><Icon name="plus" size={18} />{t('shell.add_task')}</button>
        </PlainRow>
      );
      case 'tomorrow': return <PlainRow list={id} row={row} label={t('tasks.tomorrow')} className="tomorrow"><Icon name="arrow_right" size={18} />{t('tasks.drop_tomorrow')}</PlainRow>;
      case 'more': return <div className="more-row"><Button variant="ghost" onClick={onMore}>{t('tasks.more_completed')}</Button></div>;
    }
  };
  // The dragged row has to stay when the list scrolls away from it.
  const held = area.dragged.use();
  const at = held?.list === id ? keys.indexOf(held.row) : -1;
  const shown = Array.from({ length: win.to - win.from }, (_, i) => win.from + i);
  if (at >= 0 && at < win.from) shown.unshift(at);
  else if (at >= win.to) shown.push(at);
  return (
    <div ref={win.root} className={`rows rows-${look}`} role={look === 'table' ? 'rowgroup' : 'list'} aria-label={label}>
      <div style={{ height: win.before }} aria-hidden="true" />
      {shown.map((i) => {
        const inside = i >= win.from && i < win.to;
        return <div key={keys[i]} ref={inside ? win.measure(keys[i]!) : undefined} role="presentation" className={inside ? undefined : 'held'}>{render(rows[i]!)}</div>;
      })}
      <div style={{ height: win.after }} aria-hidden="true" />
    </div>
  );
}
