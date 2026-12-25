import { useRef, useState } from 'react';
import type { ID } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api } from '../../lib/api.ts';
import { useFeatures } from '../../lib/features.ts';
import { errorText } from '../../lib/hooks.ts';
import { platform } from '../../lib/platform.ts';
import { getRoute, routePath, setQuery } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Menu, shortcutText, type Anchor, type MenuItems } from '../../ui/index.ts';
import { SecretDialog } from '../settings/parts.tsx';
import { assignees } from '../task/logic.ts';
import { complete, copyLinks, copyText, duplicate, isHeading, moveToTomorrow, postpone, remove, removeDate, reopen, showInProject, tasksById, title } from './actions.ts';
import { mayEdit, TaskPicker, type PickKind } from './host.tsx';

/** Actions that only a list can offer. */
export interface MenuExtras { edit?(): void; addAbove?(): void; addBelow?(): void; select?(): void; indent?(): void; outdent?(): void }

/** Context menu for one or several tasks. Pickers opened from it appear at the same place. */
export function TaskMenu({ ids, anchor, onClose, extras = {} }: { ids: ID[]; anchor: Anchor; onClose(): void; extras?: MenuExtras }) {
  const [picker, setPicker] = useState<PickKind | null>(null);
  const [open, setOpen] = useState(true);
  const [address, setAddress] = useState<string | null>(null);
  const features = useFeatures();
  const picking = useRef(false);
  const tasks = tasksById(ids);
  const first = tasks[0];
  if (!first) return null;
  if (picker) return <TaskPicker kind={picker} ids={ids} anchor={anchor} onClose={onClose} />;
  if (address) return <SecretDialog title={t('detail.mail_title')} text={t('detail.mail_text', { name: title(first) })} label={t('detail.mail_address')} value={address} onClose={onClose} />;
  if (!open) return null;

  const { store, user_id, meta } = getClient();
  const single = tasks.length === 1;
  const unfinished = tasks.filter((x) => !x.checked);
  const active = unfinished.length > 0;
  const edit = active && tasks.every((x) => mayEdit(x.project_id));
  const add = tasks.every((x) => mayEdit(x.project_id, 'add_task'));
  const del = tasks.every((x) => mayEdit(x.project_id, 'delete_task'));
  const teams = new Set(tasks.map((x) => store.get('project', x.project_id)?.workspace_id));
  const people = new Set(tasks.map((x) => x.project_id)).size === 1 && assignees(store, first.project_id, meta.users).length > 0;
  const recurring = unfinished.some((x) => x.due?.is_recurring);
  const pick = (kind: PickKind) => () => { picking.current = true; setPicker(kind); };
  const mail = () => {
    picking.current = true;
    api.post<{ address: string }>('/mail-addresses', { task_id: first.id }).then((r) => setAddress(r.address), (e: unknown) => { toast(errorText(e), { kind: 'error' }); onClose(); });
  };
  const shown = getRoute();
  const inProject = shown.id === first.project_id || (shown.name === 'inbox' && store.get('project', first.project_id)?.is_inbox);

  const items: MenuItems = [
    edit && single && extras.edit && { label: t('common.edit'), icon: 'edit', hint: shortcutText('edit_task'), onSelect: extras.edit },
    single && active && extras.addAbove && { label: t('tasks.add_above'), icon: 'arrow_up', onSelect: extras.addAbove },
    single && active && extras.addBelow && { label: t('tasks.add_below'), icon: 'arrow_down', onSelect: extras.addBelow },
    single && !inProject && { label: t('tasks.go_to_project'), icon: 'arrow_right', hint: shortcutText('open_in_project'), onSelect: () => showInProject(first) },
    { separator: true },
    edit && { label: t('tasks.date'), icon: 'calendar', hint: shortcutText('set_date'), onSelect: pick('date') },
    edit && unfinished.some((x) => x.due) && { label: t('tasks.postpone'), icon: 'arrow_right', onSelect: () => postpone(ids) },
    edit && !unfinished.some((x) => x.due) && { label: t('tasks.tomorrow'), icon: 'arrow_right', onSelect: () => { moveToTomorrow(ids); } },
    edit && unfinished.some((x) => x.due) && { label: t('tasks.remove_date'), icon: 'close', hint: shortcutText('remove_date'), onSelect: () => removeDate(ids) },
    edit && { label: t('tasks.deadline'), icon: 'deadline', hint: shortcutText('set_deadline'), onSelect: pick('deadline') },
    edit && { label: t('tasks.priority'), icon: 'flag', hint: shortcutText('priority_menu'), onSelect: pick('priority') },
    edit && { label: t('tasks.labels'), icon: 'label', hint: shortcutText('set_labels'), onSelect: pick('labels') },
    single && active && { label: t('tasks.reminders'), icon: 'alarm', onSelect: pick('reminders') },
    edit && people && { label: t('tasks.assign'), icon: 'person_add', hint: shortcutText('assign'), onSelect: pick('assign') },
    edit && { label: t('tasks.move'), icon: 'move', hint: shortcutText('move_to'), disabled: teams.size > 1, onSelect: pick('move') },
    edit && single && extras.indent && { label: t('tasks.indent'), icon: 'subtasks', hint: shortcutText('indent'), onSelect: extras.indent },
    edit && single && extras.outdent && !!first.parent_id && { label: t('tasks.outdent'), icon: 'arrow_left', hint: shortcutText('outdent'), onSelect: extras.outdent },
    { separator: true },
    unfinished.some((x) => !isHeading(x)) && { label: t('tasks.complete'), icon: 'check', hint: shortcutText('complete'), onSelect: () => complete(ids) },
    recurring && { label: t('tasks.complete_reset'), icon: 'recurring', onSelect: () => complete(ids, { reset_subtasks: true }) },
    recurring && { label: t('tasks.complete_forever'), icon: 'checkmark_line_3', onSelect: () => complete(ids, { forever: true }) },
    !active && { label: t('tasks.reopen'), icon: 'undo', onSelect: () => reopen(ids) },
    active && add && { label: t('tasks.duplicate'), icon: 'copy', onSelect: () => duplicate(ids) },
    extras.select && { label: t('tasks.select'), icon: 'checkmark_line_3', hint: shortcutText('select_task'), onSelect: extras.select },
    { separator: true },
    { label: t(single ? 'tasks.copy_link' : 'tasks.copy_links'), icon: 'link', hint: shortcutText('copy_link'), onSelect: () => copyLinks(ids) },
    { label: t('tasks.copy_text'), icon: 'document', onSelect: () => copyText(ids) },
    single && features?.mail_to_task && { label: t('detail.mail_add'), icon: 'envelope', onSelect: mail },
    single && {
      label: t('shell.print'), icon: 'print', onSelect: () => {
        setQuery({ task: first.id });
        setTimeout(() => window.print(), 600); // the dialog with all details has to be there first
      },
    },
    single && platform.native?.openWindow && { label: t('tasks.open_window'), icon: 'external', onSelect: () => platform.native!.openWindow!(routePath('task', first.id)) },
    del && { separator: true },
    del && { label: t('common.delete'), icon: 'trash', danger: true, hint: shortcutText('delete_task'), onSelect: () => { void remove(ids); } },
  ];
  const shownItems = items.filter((x) => !!x);
  const tidy = shownItems.filter((x, i) => !('separator' in x) || (i > 0 && i < shownItems.length - 1 && !('separator' in shownItems[i - 1]!)));
  return (
    <Menu anchor={anchor} label={single ? title(first) : t('tasks.selected_n', { n: tasks.length })} items={tidy} onClose={() => {
      setOpen(false);
      // The menu closes before it runs the chosen action, which may open a picker here.
      queueMicrotask(() => { if (!picking.current) onClose(); });
    }} />
  );
}
