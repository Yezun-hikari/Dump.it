import type { Deadline, Due, Duration, ID, Priority, ReminderDraft } from '@dumpit/shared';
import type { Anchor } from '../../ui/index.ts';

/** `onChange` is called with every choice; the popover calls `onClose` itself when the choice is final. */
export interface PickerProps<T> { anchor: Anchor; value: T; onChange(value: T): void; onClose(): void }

export interface DateValue { due: Due | null; duration: Duration | null }
export interface ProjectValue { project_id: ID; section_id: ID | null }
/** Existing reminders have an `id`; `user_id` is the recipient, missing = me. */
export type ReminderValue = ReminderDraft & { id?: ID; user_id?: ID };

/** Attributes a new task gets from the place where it is added. Without project it goes to the Inbox. */
export interface TaskDefaults {
  project_id?: ID; section_id?: ID | null; parent_id?: ID | null;
  due?: Due | null; duration?: Duration | null; deadline?: Deadline | null; priority?: Priority; labels?: string[]; assignee_id?: ID | null;
}
/** Place among the siblings. Missing = at the end. */
export type TaskPosition = 'top' | { before: ID } | { after: ID };

export interface InlineTaskEditorProps {
  defaults: TaskDefaults;
  task?: { id: ID }; // set = edit this one
  position?: TaskPosition; // of a new task
  /** `next`: the user wants to add another task there (Ctrl+Enter above, Shift+Enter below an edited task). */
  onClose(next?: Exclude<TaskPosition, 'top'>): void;
  /** Enter saves and keeps the editor open for the next task. The list can move the editor below the new one. */
  onAdded?(id: ID): void;
}
