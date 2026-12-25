import type { ID } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { useVersion } from '../../lib/hooks.ts';
import { getClient } from '../../lib/session.ts';
import { IconButton } from '../../ui/index.ts';
import { complete, remove, reopen, tasksById } from './actions.ts';
import { mayEdit, useHost, type PickKind } from './host.tsx';
import { selection } from './selection.ts';
import type { ShortcutId } from '../../lib/shortcuts.ts';
import type { IconName } from '../../ui/index.ts';

/** Actions for all selected tasks, at the lower edge of the page. */
export function SelectionBar({ ids, order }: { ids: ID[]; order(): ID[] }) {
  useVersion('task');
  const host = useHost()!;
  const tasks = tasksById(ids);
  const open = tasks.some((x) => !x.checked);
  const edit = open && tasks.every((x) => mayEdit(x.project_id));
  const teams = new Set(tasks.map((x) => getClient().store.get('project', x.project_id)?.workspace_id));
  const pick = (kind: PickKind, icon: IconName, label: string, shortcut: ShortcutId, disabled = !edit) =>
    <IconButton icon={icon} label={label} shortcut={shortcut} disabled={disabled} onClick={(e) => host.pick(kind, ids, e.currentTarget)} />;
  return (
    <div className="selection-bar" role="toolbar" aria-label={t('tasks.selected_n', { n: ids.length })}>
      <span className="selection-count" aria-live="polite">{t('tasks.selected_n', { n: ids.length })}</span>
      <IconButton icon="checkmark_line_3" label={t('tasks.select_all')} onClick={() => selection.set(order())} />
      {open
        ? <IconButton icon="check" label={t('tasks.complete')} shortcut="complete" onClick={() => { complete(ids); selection.clear(); }} />
        : <IconButton icon="undo" label={t('tasks.reopen')} shortcut="complete" onClick={() => { reopen(ids); selection.clear(); }} />}
      {pick('date', 'calendar', t('tasks.date'), 'set_date')}
      {pick('move', 'move', t('tasks.move'), 'move_to', !edit || teams.size > 1)}
      {pick('labels', 'label', t('tasks.labels'), 'set_labels')}
      {pick('priority', 'flag', t('tasks.priority'), 'priority_menu')}
      <IconButton icon="trash" label={t('common.delete')} shortcut="delete_task" disabled={!tasks.every((x) => mayEdit(x.project_id, 'delete_task'))} onClick={() => { void remove(ids); }} />
      <IconButton icon="more" label={t('common.more')} shortcut="more_actions" aria-haspopup="menu" onClick={(e) => host.menu(ids, e.currentTarget)} />
      <IconButton icon="close" label={t('tasks.select_none')} onClick={selection.clear} />
    </div>
  );
}
