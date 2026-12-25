import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type { ReactNode } from 'react';
import { t } from '../../i18n/index.ts';
import { placeKeys } from '../../lib/order.ts';
import { dragData, useDragKind } from '../../shell/dnd.tsx';
import { Icon } from '../../ui/index.ts';

interface Item { id: string; name: string; order_key: string }

/** One row that can be dragged at its handle, inside of a `SortableContext`. */
export function SortableRow<T extends Omit<Item, 'order_key'>>({ kind, item, disabled = false, children }: { kind: string; item: T; disabled?: boolean; children(item: T, handle: ReactNode): ReactNode }) {
  const { setNodeRef, setActivatorNodeRef, listeners, attributes, transform, transition, isDragging } =
    useSortable({ id: `${kind}:${item.id}`, data: { kind, id: item.id, label: item.name }, disabled });
  const handle = !disabled && (
    <button type="button" ref={setActivatorNodeRef} className="icon-btn drag-handle" {...attributes} {...listeners} aria-label={t('collab.reorder', { name: item.name })}><Icon name="drag" size={18} /></button>
  );
  return (
    <li ref={setNodeRef} className={isDragging ? 'dragging' : undefined} style={{ transform: transform ? `translate3d(0, ${transform.y}px, 0)` : undefined, transition }}>
      {children(item, handle)}
    </li>
  );
}

/** A list whose rows can be dragged at their handle. `onMove` gets the new keys, normally of one row. */
export function SortableRows<T extends Item>({ kind, items, onMove, disabled = () => false, className = 'item-list', children }: {
  kind: string; items: T[]; onMove(changes: { id: string; order_key: string }[]): void; disabled?(item: T): boolean; className?: string; children(item: T, handle: ReactNode): ReactNode;
}) {
  useDragKind(kind, {
    accepts: (target) => target.kind === kind,
    overlay: (a) => <div className="nav-row floating"><span className="nav-title">{a.label}</span></div>,
    onEnd: (e) => {
      const from = items.findIndex((x) => x.id === dragData(e.active)?.id);
      const to = items.findIndex((x) => x.id === dragData(e.over)?.id);
      if (from >= 0 && to >= 0 && from !== to) onMove(placeKeys(arrayMove(items, from, to), items[from]!.id));
    },
  });
  return (
    <SortableContext items={items.map((x) => `${kind}:${x.id}`)} strategy={verticalListSortingStrategy}>
      <ul className={className}>{items.map((x) => <SortableRow key={x.id} kind={kind} item={x} disabled={disabled(x)}>{children}</SortableRow>)}</ul>
    </SortableContext>
  );
}
