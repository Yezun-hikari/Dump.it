import { createContext, useContext } from 'react';
import type { ID, ViewOptions } from '@dumpit/shared';
import type { DragData } from '../../shell/dnd.tsx';
import { localValue, type Value } from '../../lib/store.ts';
import type { TaskDefaults, TaskPosition } from '../task/types.ts';
import type { TaskContext } from './context.ts';
import type { Block, Editor, Row, SectionEditor, TaskRow, ViewTask } from './model.ts';

/** Open sub-tasks and closed groups that are not stored with the data, on this device. "tree:" = differs from the stored state. */
export const flipped = localValue<string[]>('dumpit.tasks.open', []);
export function flip(keys: string[]): void {
  const now = new Set(flipped.get());
  for (const k of keys) if (!now.delete(k)) now.add(k);
  flipped.set([...now].slice(-2000));
}

/** Where a drop would land: a line at a row, or a whole block. */
export interface DropMark { list: string; row: string; block: string; line: 'before' | 'after' | null; depth: number; section?: true }
export interface RowDrag extends DragData { list: string; row: string }
/** One scrolling list of rows: the whole list or table, or a column of the board. */
export interface ListHandle { rows: Row[]; focus(key: string): void; scrollTo(key: string): void }

/** Scrolls to a block; set by the layout that is shown. */
export interface Jump { current: ((block: string) => void) | null }

export interface Area {
  uid: string; // prefix of the drag kinds
  context: TaskContext; options: ViewOptions;
  tree: boolean; manual: boolean; add: boolean; sections: boolean; readonly: boolean; coarse: boolean; showProject: boolean;
  lists: Map<string, ListHandle>;
  jump: Jump;
  focused: Value<string | null>; // key of the row with the focus
  mark: Value<DropMark | null>;
  moving: Value<ReadonlySet<ID>>;
  dragged: Value<{ list: string; row: string } | null>;
  editor: Editor | null; sectionEditor: SectionEditor | null;
  isOpen(task: ViewTask): boolean; isBlockOpen(block: Block): boolean;
  rowOf(list: string, key: string): Row | undefined;
  order(): ID[]; // visible tasks from top to bottom
  toggle(row: TaskRow): void; toggleBlock(block: Block): void;
  edit(row: TaskRow): void; startAdd(block: Block, position?: TaskPosition, parent_id?: ID | null, defaults?: TaskDefaults): void;
  setEditor(e: Editor | null): void; setSectionEditor(e: SectionEditor | null): void;
}
export const AreaContext = createContext<Area | null>(null);
export const useArea = () => useContext(AreaContext)!;
