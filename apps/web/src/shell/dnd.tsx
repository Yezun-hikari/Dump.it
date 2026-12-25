import {
  closestCenter, DndContext, DragOverlay, KeyboardSensor, MeasuringStrategy, MouseSensor, pointerWithin, TouchSensor, useSensor, useSensors,
  type Activators, type Active, type Announcements, type CollisionDetection, type DragEndEvent, type DragMoveEvent, type DragStartEvent, type KeyboardCoordinateGetter, type KeyboardSensorOptions, type Over,
} from '@dnd-kit/core';
import { createContext, useContext, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { t } from '../i18n/index.ts';

/**
 * One drag context for the whole app, so that tasks can be dropped on the sidebar. Draggables and droppables carry this
 * data; `useDragKind` registers what happens with a kind.
 */
export interface DragData {
  kind: string; // draggable kind or place: 'project', 'nav', 'task', 'section', ...
  id: string;
  label: string; // read out by screen readers
  view?: string; // sidebar entries: the view key they stand for
}
export const dragData = (x: Active | Over | null | undefined) => x?.data.current as DragData | undefined;

export interface DragKind {
  accepts(target: DragData, active: DragData): boolean;
  overlay(active: DragData): ReactNode;
  onStart?(e: DragStartEvent): void;
  onMove?(e: DragMoveEvent): void;
  onEnd(e: DragEndEvent): void;
  onCancel?(): void;
  /** Default: nearest centre among accepted targets; sidebar entries win while the pointer is over them. */
  collision?: CollisionDetection;
  /** Default: up and down jump to the next accepted target, left and right move by 24 px. */
  keyboard?: KeyboardCoordinateGetter;
}

const Registry = createContext(new Map<string, DragKind>());
export function useDragKind(kind: string, handlers: DragKind): void {
  const registry = useContext(Registry);
  useEffect(() => { registry.set(kind, handlers); });
  useEffect(() => () => { registry.delete(kind); }, [registry, kind]);
}

/** Space alone scrolls or selects, so picking up needs Shift. */
class ShiftSpaceSensor extends KeyboardSensor {
  static activators: Activators<KeyboardSensorOptions> = [{
    eventName: 'onKeyDown',
    handler: (e: KeyboardEvent, options, context) => e.shiftKey && KeyboardSensor.activators[0]!.handler(e, options, context),
  }];
}
const DIRECTIONS: Record<string, [x: number, y: number]> = {
  ArrowUp: [0, -1], KeyK: [0, -1], ArrowDown: [0, 1], KeyJ: [0, 1], ArrowLeft: [-1, 0], KeyH: [-1, 0], ArrowRight: [1, 0], KeyL: [1, 0],
};
export const INDENT = 24;

export function DragProvider({ children }: { children: ReactNode }) {
  const registry = useRef(new Map<string, DragKind>()).current;
  const [active, setActive] = useState<DragData | null>(null);
  const kindOf = (a: Active | null | undefined) => registry.get(dragData(a)?.kind ?? '');

  const accepted: CollisionDetection = (args) => {
    const data = dragData(args.active); // missing once the dragged element has been removed
    const kind = data && registry.get(data.kind);
    if (!kind) return [];
    const droppableContainers = args.droppableContainers.filter((c) => !!c.data.current && kind.accepts(c.data.current as DragData, data));
    const filtered = { ...args, droppableContainers };
    if (kind.collision) return kind.collision(filtered);
    const places = pointerWithin({ ...filtered, droppableContainers: droppableContainers.filter((c) => (c.data.current as DragData).kind !== data.kind) });
    return places.length ? places : closestCenter(filtered);
  };
  const coordinates: KeyboardCoordinateGetter = (e, args) => {
    const direction = DIRECTIONS[e.code];
    const { context, currentCoordinates } = args;
    const kind = kindOf(context.active);
    if (!direction && !(e.code === 'F6' && kind?.keyboard)) return undefined;
    e.preventDefault();
    if (kind?.keyboard) return kind.keyboard(e, args);
    if (!direction) return undefined;
    const [dx, dy] = direction;
    if (dx) return { ...currentCoordinates, x: currentCoordinates.x + dx * INDENT };
    const from = context.collisionRect;
    if (!from) return undefined;
    const data = dragData(context.active)!;
    const tops = context.droppableContainers.getEnabled()
      .filter((c) => c.data.current && kind?.accepts(c.data.current as DragData, data))
      .flatMap((c) => context.droppableRects.get(c.id)?.top ?? [])
      .filter((top) => (top - from.top) * dy > 1);
    if (!tops.length) return undefined;
    const top = dy > 0 ? Math.min(...tops) : Math.max(...tops);
    return { ...currentCoordinates, y: currentCoordinates.y + top - from.top };
  };

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(ShiftSpaceSensor, { coordinateGetter: coordinates, keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] } }),
  );
  const name = (x: Active | Over | null) => dragData(x)?.label ?? '';
  const announcements: Announcements = {
    onDragStart: ({ active: a }) => t('shell.drag_start', { item: name(a) }),
    onDragOver: ({ active: a, over }) => (over ? t('shell.drag_over', { item: name(a), target: name(over) }) : t('shell.drag_none', { item: name(a) })),
    onDragEnd: ({ active: a }) => t('shell.drag_end', { item: name(a) }),
    onDragCancel: ({ active: a }) => t('shell.drag_cancel', { item: name(a) }),
  };
  const stop = () => {
    setActive(null);
    // After the key event that ended the drag, so that Escape does not also close a dialog.
    setTimeout(() => { delete document.body.dataset.dragging; });
  };

  return (
    <Registry value={registry}>
      <DndContext sensors={sensors} collisionDetection={accepted} measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
        accessibility={{ announcements, screenReaderInstructions: { draggable: t('shell.drag_instructions') } }}
        onDragStart={(e) => { document.body.dataset.dragging = 'true'; setActive(dragData(e.active) ?? null); kindOf(e.active)?.onStart?.(e); }}
        onDragMove={(e) => kindOf(e.active)?.onMove?.(e)}
        onDragOver={(e) => kindOf(e.active)?.onMove?.(e)} // the last move event still has the target before
        onDragEnd={(e) => { const kind = kindOf(e.active); stop(); kind?.onEnd(e); }}
        onDragCancel={(e) => { const kind = kindOf(e.active); stop(); kind?.onCancel?.(); }}>
        {children}
        {createPortal(
          <DragOverlay dropAnimation={null} className="drag-overlay">{active && registry.get(active.kind)?.overlay(active)}</DragOverlay>, document.body,
        )}
      </DndContext>
    </Registry>
  );
}
