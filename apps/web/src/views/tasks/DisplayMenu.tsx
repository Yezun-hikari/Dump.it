import { useState } from 'react';
import { COLORS, type GroupBy, type ID, type Priority, type SortBy, type ViewOptions } from '@dumpit/shared';
import { t, type MessageKey } from '../../i18n/index.ts';
import { dispatch, useList, useUsers } from '../../lib/hooks.ts';
import { byOrder } from '../../lib/order.ts';
import { getClient } from '../../lib/session.ts';
import { useShortcut } from '../../lib/shortcuts.ts';
import { Button, Checkbox, Icon, Popover, Select, Switch } from '../../ui/index.ts';
import { membersOf } from '../task/logic.ts';
import type { TaskContext } from './context.ts';
import { mayEdit } from './host.tsx';
import { isDayView } from './model.ts';
import { LAYOUTS, setOptions } from './options.ts';
import { COLUMNS, setTable, tableColumns } from './TableCells.tsx';

const GROUPS: Record<GroupBy, MessageKey> = {
  none: 'tasks.by_none', assignee: 'tasks.assignee', due_date: 'tasks.date', deadline: 'tasks.deadline', added_date: 'tasks.created',
  priority: 'tasks.priority', label: 'tasks.labels', project: 'views.project', workspace: 'tasks.by_team',
};
const SORTS: Record<SortBy, MessageKey> = {
  manual: 'tasks.by_manual', smart: 'tasks.by_smart', alphabetically: 'tasks.by_name', assignee: 'tasks.assignee', due_date: 'tasks.date', deadline: 'tasks.deadline',
  added_date: 'tasks.created', priority: 'tasks.priority', label: 'tasks.labels', project: 'views.project', workspace: 'tasks.by_team',
};
// The queries of the filter language, stored in English.
const DATES: [query: string, label: MessageKey][] = [
  ['', 'tasks.any'], ['overdue', 'tasks.overdue'], ['today', 'tasks.today'], ['tomorrow', 'tasks.tomorrow'], ['next 7 days', 'tasks.next_7'], ['next 30 days', 'tasks.next_30'],
];

function Panel({ options, context, changed }: { options: ViewOptions; context: TaskContext; changed: boolean }) {
  const { store, user_id } = getClient();
  const { view, layout, group_by, sort_by, filter, calendar } = options;
  const { project_id } = context;
  const labels = useList('label', { user_id }).sort(byOrder);
  const teams = useList('workspace');
  const users = useUsers();
  const members = project_id ? membersOf(store, project_id, users) : users;
  const shared = members.length > 1;
  const set = (patch: Partial<ViewOptions>) => setOptions(view, patch);
  const filterBy = (patch: ViewOptions['filter']) => set({ filter: { ...filter, ...patch } });
  const toggle = <T,>(list: T[] | undefined, x: T) => (list?.includes(x) ? list.filter((y) => y !== x) : [...(list ?? []), x]);

  const choices = <K extends string>(all: Record<K, MessageKey>, now: K, hide: (k: K) => boolean) =>
    (Object.keys(all) as K[]).filter((k) => k === now || !hide(k)).map((value) => ({ value, label: t(all[value]) }));
  const pointless = (k: GroupBy | SortBy) => (k === 'project' && !!project_id) || (k === 'workspace' && (!!project_id || !teams.length)) || (k === 'assignee' && !shared)
    || (k === 'manual' && !project_id && !isDayView(view));

  const { assignee } = filter;
  const person = assignee === undefined || assignee?.length === 0 ? 'any' : assignee === null ? 'nobody' : assignee.join();
  const people: { value: string; label: string; ids?: ID[] | null }[] = [
    { value: 'any', label: t('tasks.any'), ids: undefined }, { value: user_id, label: t('tasks.me'), ids: [user_id] },
    { value: `${user_id},`, label: t('tasks.me_or_nobody'), ids: [user_id, ''] }, { value: 'nobody', label: t('tasks.unassigned'), ids: null },
    ...members.filter((u) => u.id !== user_id).map((u) => ({ value: u.id, label: u.name, ids: [u.id] })),
  ];
  const dates = (none: string, none_label: MessageKey) => [...DATES, [none, none_label] as const, [`!${none}`, 'tasks.with_date'] as const].map(([value, label]) => ({ value: value as string, label: t(label) }));
  const { possible, shown } = tableColumns(options, project_id);
  const everyone = !!project_id && mayEdit(project_id, 'edit_project') && shared;

  return (
    <>
      <div className="layouts" role="radiogroup" aria-label={t('tasks.layout')}>
        {LAYOUTS.map((l) => (
          <label key={l}><input type="radio" className="sr-only" name="layout" checked={layout === l} onChange={() => set({ layout: l })} /><span><Icon name={l} />{t(`shell.layout_${l}`)}</span></label>
        ))}
      </div>
      {(project_id || isDayView(view)) && <Switch label={t('tasks.show_completed')} checked={options.show_completed} onChange={(show_completed) => set({ show_completed })} />}
      {layout === 'calendar' && (
        <>
          <Select label={t('tasks.color_by')} value={project_id && calendar.color_by === 'project' ? 'priority' : calendar.color_by} onChange={(color_by) => set({ calendar: { ...calendar, color_by } })}
            options={(['priority', 'label', ...(project_id ? [] : ['project' as const])] as const).map((value) => ({ value, label: t(value === 'project' ? 'views.project' : value === 'label' ? 'tasks.labels' : 'tasks.priority') }))} />
          <Switch label={t('tasks.future')} checked={calendar.future_occurrences} onChange={(future_occurrences) => set({ calendar: { ...calendar, future_occurrences } })} />
        </>
      )}
      {layout !== 'calendar' && (
        <>
          <Select label={t('tasks.group')} value={group_by} options={choices(GROUPS, group_by, pointless)} onChange={(v) => set({ group_by: v })} />
          <Select label={t('tasks.sort')} value={sort_by} options={choices(SORTS, sort_by, pointless)} onChange={(v) => set({ sort_by: v })} />
          {sort_by !== 'manual' && sort_by !== 'smart' && (
            <Select label={t('tasks.direction')} value={options.sort_dir} options={[{ value: 'asc', label: t('tasks.asc') }, { value: 'desc', label: t('tasks.desc') }]} onChange={(sort_dir) => set({ sort_dir })} />
          )}
        </>
      )}
      <h3>{t('tasks.filters')}</h3>
      {shared && <Select label={t('tasks.assignee')} value={person} options={people} onChange={(v) => filterBy({ assignee: people.find((p) => p.value === v)!.ids })} />}
      {!isDayView(view) && <Select label={t('tasks.date')} value={filter.due ?? ''} options={dates('no date', 'tasks.no_date')} onChange={(v) => filterBy({ due: v || undefined })} />}
      <Select label={t('tasks.deadline')} value={filter.deadline ?? ''} options={dates('no deadline', 'tasks.no_deadline')} onChange={(v) => filterBy({ deadline: v || undefined })} />
      <fieldset className="checks"><legend>{t('tasks.priority')}</legend>
        {([1, 2, 3, 4] as Priority[]).map((p) => (
          <Checkbox key={p} label={<span className="chip"><Icon name="flag" size={15} color={`var(--p${p})`} />{p}</span>} aria-label={t(`tasks.priority_${p}`)} checked={!!filter.priority?.includes(p)}
            onChange={() => filterBy({ priority: toggle(filter.priority, p) })} />
        ))}
      </fieldset>
      {labels.length > 0 && (
        <fieldset className="checks"><legend>{t('tasks.labels')}</legend>
          {labels.map((l) => <Checkbox key={l.id} label={<span className="chip"><Icon name="label" size={14} color={COLORS[l.color]} />{l.name}</span>} checked={!!filter.label?.includes(l.name)} onChange={() => filterBy({ label: toggle(filter.label, l.name) })} />)}
        </fieldset>
      )}
      {!project_id && teams.length > 0 && (
        <fieldset className="checks"><legend>{t('tasks.by_team')}</legend>
          {[{ id: '', name: t('shell.my_projects') }, ...teams].map((w) => <Checkbox key={w.id} label={w.name} checked={!!filter.workspace?.includes(w.id)} onChange={() => filterBy({ workspace: toggle(filter.workspace, w.id) })} />)}
        </fieldset>
      )}
      {layout === 'table' && (
        <fieldset className="checks"><legend>{t('tasks.columns')}</legend>
          {possible.filter((c) => c !== 'task').map((c) => (
            <Checkbox key={c} label={t(COLUMNS[c]!.label)} checked={shown.includes(c)} disabled={shown.length === 2 && shown.includes(c)}
              onChange={() => setTable(options, { columns: toggle(shown.filter((x) => x !== 'task'), c) })} />
          ))}
        </fieldset>
      )}
      {(changed || everyone) && (
        <div className="form-actions">
          {everyone && (
            <Button onClick={() => {
              const { layout: l, group_by: g, sort_by: s, sort_dir, show_completed, table } = options;
              dispatch([
                { type: 'view_options_set', args: { view, everyone: true, layout: l, group_by: g, sort_by: s, sort_dir, show_completed, filter, calendar, table } },
                ...(store.get('view_options', `${view}:${user_id}`) ? [{ type: 'view_options_reset', args: { view } }] : []),
              ], { toast: t('tasks.saved_everyone') });
            }}>{t('tasks.save_everyone')}</Button>
          )}
          {changed && <Button variant="ghost" onClick={() => { dispatch({ type: 'view_options_reset', args: { view } }); }}>{t('tasks.reset')}</Button>}
        </div>
      )}
    </>
  );
}

/** Button in the header of a view for its layout, grouping, sorting and filters. */
export function DisplayMenu({ options, context, changed }: { options: ViewOptions; context: TaskContext; changed: boolean }) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useShortcut('cycle_layout', () => setOptions(options.view, { layout: LAYOUTS[(LAYOUTS.indexOf(options.layout) + 1) % LAYOUTS.length] }));
  return (
    <>
      <button type="button" className="icon-btn display-button" aria-haspopup="dialog" aria-expanded={!!anchor} aria-label={t(changed ? 'tasks.display_changed' : 'tasks.display')} data-tip={t('tasks.display')}
        onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}><Icon name="sliders" />{changed && <span className="dot" />}</button>
      {anchor && <Popover anchor={anchor} align="end" label={t('tasks.display')} className="display-menu" onClose={() => setAnchor(null)}><Panel options={options} context={context} changed={changed} /></Popover>}
    </>
  );
}
