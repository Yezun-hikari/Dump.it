import type { Task } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { Icon } from '../../ui/index.ts';
import { complete, isHeading, leaving, reopen, title } from './actions.ts';
import type { ViewTask } from './model.ts';

/** Tick of a task with the colour of its priority. Shift+click ends a recurring task. Headings ("* ") have none. */
export function QuickTaskCheckbox({ task, tabIndex }: { task: Task; tabIndex?: number }) {
  const gone = leaving.use().has(task.id);
  if (isHeading(task)) return <span className="tick-none" aria-hidden="true" />;
  const done = task.checked || gone;
  return (
    <button type="button" role="checkbox" aria-checked={done} tabIndex={tabIndex} disabled={!!(task as ViewTask).occurrence_of}
      className={`tick tick-p${task.priority} ${gone ? 'tick-now' : ''}`} aria-label={t(task.checked ? 'tasks.reopen_name' : 'tasks.complete_name', { name: title(task) })}
      onClick={(e) => {
        e.stopPropagation();
        if (task.checked) reopen([task.id]);
        else if (!gone) complete([task.id], e.shiftKey ? { forever: true } : {});
      }}>
      <span>{task.due?.is_recurring && !done ? <Icon name="recurring" size={11} className="icon-recurring" /> : <Icon name="check" size={13} />}</span>
    </button>
  );
}
