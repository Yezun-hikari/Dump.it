import type { Store, Task, UserPublic } from '@dumpit/shared';
import { openOverlay } from '../../lib/overlays.ts';
import { localValue } from '../../lib/store.ts';

export interface PrintOptions { descriptions: boolean; comments: boolean }
export const printOptions = localValue<PrintOptions>('dumpit.print', { descriptions: true, comments: false });

/** Pages with a task list ask what to print; every other page is printed as it is. */
export function printPage(): void {
  if (document.querySelector('.view-actions .display-button')) openOverlay('print');
  else window.print();
}

/** What a task shows on paper in addition to its row. A comment without a user is by a deleted one. */
export function printDetails(store: Store, users: UserPublic[], task: Task, options: PrintOptions) {
  return {
    description: options.descriptions ? task.description : '',
    comments: options.comments
      ? store.list('comment', { task_id: task.id }).sort((a, b) => a.created_at.localeCompare(b.created_at))
        .map((c) => ({ ...c, author: users.find((u) => u.id === c.author_id && !u.is_deleted)?.name }))
      : [],
  };
}
