import { createContext, use, type MouseEvent } from 'react';
import type { ID, LocalDate, NowContext } from '@dumpit/shared';
import type { DragData } from '../../shell/dnd.tsx';
import type { Entry } from './entries.ts';
import type { Mode, Target } from './layout.ts';

export interface Slot { date: LocalDate; minute: number | null; length: number }
/** What the parts of the calendar share. */
export interface CalendarState {
  mode: Mode;
  days: LocalDate[];
  entries: Entry[];
  ctx: NowContext;
  selected: ReadonlySet<ID>;
  can_add: boolean;
  movable(entry: Entry): boolean;
  drag: Drag | null;
  target: Target | null; // where the dragged tasks would land
  draft: Slot | null; // place of the open editor
  activate(entry: Entry, e: MouseEvent<HTMLElement>): void;
  menu(entry: Entry, e: MouseEvent<HTMLElement>): void;
  /** Opens the editor for a new task beside a point. */
  create(slot: Slot, at: { x: number; y: number }): void;
  /** True while a click only closes the editor that was open. */
  dismissing(): boolean;
  openDay?(date: LocalDate): void;
}
/** `source`: id of the dragged element; `grab`: pixels, `shift`: days between the start of the entry and the pointer. */
export interface Drag { source: string; entry: Entry; ids: ID[]; keyboard: boolean; grab: number; shift: number }
export interface EntryDragData extends DragData { entry: Entry }

export const CalendarContext = createContext<CalendarState | null>(null);
export const useCalendar = () => use(CalendarContext)!;

/** Pixels per hour, as --hour in calendar.css. */
export const HOUR = 56;
