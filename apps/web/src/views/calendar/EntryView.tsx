import { useDraggable } from '@dnd-kit/core';
import { useId, type CSSProperties, type PointerEvent } from 'react';
import { Icon } from '../../ui/index.ts';
import { QuickTaskCheckbox } from '../tasks/index.ts';
import { useCalendar, type EntryDragData } from './context.ts';
import type { Entry } from './entries.ts';
import { describe, time, timeRange } from './format.ts';

/** 'block' = in the time grid, 'bar' = one line, 'row' = in lists. `short`: room for one line. `continues`: a further part of an entry that is already on the screen. */
export function EntryView({ entry, look, place = '', style, continues, short, onResize }: {
  entry: Entry; look: 'block' | 'bar' | 'row'; place?: string; style?: CSSProperties; continues?: boolean; short?: boolean; onResize?(e: PointerEvent<HTMLElement>): void;
}) {
  const cal = useCalendar();
  const { task, kind, start } = entry;
  const movable = cal.movable(entry);
  const uid = useId();
  const id = place + entry.key;
  const data: EntryDragData = { kind: 'calendar', id: task?.id ?? entry.key, label: entry.title, entry };
  const { setNodeRef, setActivatorNodeRef, listeners, attributes } = useDraggable({ id: continues ? uid : id, data, disabled: !movable || continues });
  const moving = kind === 'task' && cal.drag?.ids.includes(task!.id);
  const selected = kind === 'task' && cal.selected.has(task!.id);
  return (
    <div ref={setNodeRef} className={`cal-entry cal-${look} is-${kind} ${moving ? 'moving' : ''} ${selected ? 'selected' : ''} ${movable ? 'movable' : ''} ${short ? 'short' : ''}`}
      style={{ ...style, ...(entry.color && { ['--entry' as string]: entry.color }) }} {...listeners}
      onContextMenu={(e) => cal.menu(entry, e)}>
      {kind === 'task' && !continues && <span className="cal-check"><QuickTaskCheckbox task={task!} tabIndex={-1} /></span>}
      {kind === 'done' && <Icon name="check" size={14} />}
      {kind === 'deadline' && <Icon name="deadline" size={14} />}
      {kind === 'future' && <Icon name="recurring" size={14} />}
      <button ref={setActivatorNodeRef} type="button" tabIndex={-1} data-entry={continues ? undefined : id} aria-label={describe(entry)} aria-pressed={selected || undefined}
        aria-describedby={movable ? attributes['aria-describedby'] : undefined} onClick={(e) => cal.activate(entry, e)}>
        {start && look !== 'block' && <span className="cal-time">{look === 'row' ? timeRange(entry) : time(start)}</span>}
        <span className="cal-title">{entry.title}</span>
        {start && look === 'block' && <span className="cal-time">{timeRange(entry)}</span>}
      </button>
      {onResize && <span className="cal-resize" onPointerDown={onResize} onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()} />}
    </div>
  );
}
