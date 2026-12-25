import { useMemo, useState, type ReactNode } from 'react';
import { activeProjects, COLORS, FilterError, LIMITS, runFilter, type Filter, type Label } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { dispatch, useFilterEnv, useList, useVersion } from '../lib/hooks.ts';
import { byOrder } from '../lib/order.ts';
import { openOverlay } from '../lib/overlays.ts';
import { routePath, viewPath } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { countOpen } from '../lib/views.ts';
import { ViewHeader } from '../shell/ViewHeader.tsx';
import { copyLink } from '../shell/projectMenu.tsx';
import { Button, confirm, Dialog, Icon, IconButton, Input, MenuButton, tip, type IconName, type MenuItems } from '../ui/index.ts';
import '../styles/collab.css';
import '../styles/search.css';
import { useSelection } from './collab/Selection.tsx';
import { SortableRows } from './collab/SortableRows.tsx';
import { myTeams } from './collab/teams.ts';

function Group({ title, count, actions, onAdd, addLabel, children }: { title: string; count: number; actions?: ReactNode; onAdd?(): void; addLabel?: string; children: ReactNode }) {
  return (
    <section className="collab-section" aria-label={title}>
      <div className="section-head"><h2>{title} <small className="hint">{count || ''}</small></h2>{actions}{onAdd && <IconButton icon="plus" label={addLabel!} onClick={onAdd} />}</div>
      {children}
    </section>
  );
}

/** `count` null = the query is not valid. */
function Row({ before, icon, color, name, view, note, count, favorite, onFavorite, menu }: {
  before?: ReactNode; icon: IconName; color?: string; name: string; view: string; note?: string; count: number | null; favorite?: boolean; onFavorite?(): void; menu(): MenuItems;
}) {
  return (
    <div className="item-row">
      {before}
      <Icon name={icon} color={color} />
      <div className="item-main"><a href={`#${viewPath(view)}`}>{name}</a>{note && <small className="query-text">{note}</small>}</div>
      {count === null
        ? <span className="icon-btn warn" role="img" aria-label={t('search.broken')} {...tip(t('search.broken'))}><Icon name="warning" size={18} /></span>
        : <span className="item-count" aria-label={t('shell.open_tasks', { n: count })}>{count}</span>}
      {onFavorite && <IconButton icon="star" className={favorite ? 'favorite on' : 'favorite'} label={t(favorite ? 'collab.remove_favorite' : 'collab.add_favorite', { name })} onClick={onFavorite} />}
      <MenuButton items={menu} label={`${t('common.more')}: ${name}`} />
    </div>
  );
}

export default function FiltersLabels() {
  const { user_id } = getClient();
  const env = useFilterEnv();
  const tasks = useList('task', { checked: false });
  const labels = useList('label', { user_id });
  const allFilters = useList('filter');
  useVersion('workspace', 'workspace_member');
  const [renaming, setRenaming] = useState<{ name: string; n: number } | null>(null);

  const counts = useMemo(() => {
    const active = activeProjects(env);
    const byLabel = new Map<string, number>();
    for (const x of tasks) if (active.has(x.project_id)) for (const l of x.labels) byLabel.set(l, (byLabel.get(l) ?? 0) + 1);
    const byFilter = new Map(allFilters.map((f) => {
      try { return [f.id, countOpen([...new Set(runFilter(f.query, f.lang, tasks, env).flatMap((l) => l.tasks))])]; } catch (e) {
        if (e instanceof FilterError) return [f.id, null];
        throw e;
      }
    }));
    return { byLabel, byFilter };
  }, [tasks, env, allFilters]);
  const teams = myTeams();
  const own = new Set(labels.map((l) => l.name));
  const shared = [...counts.byLabel].filter(([name]) => !own.has(name)).sort(([a], [b]) => a.localeCompare(b));

  const own_sorted = [...labels].sort(byOrder);
  const selection = useSelection([...own_sorted.map((l) => l.name), ...shared.map(([name]) => name)]);

  const removeFilter = async (f: Filter) => {
    if (await confirm({ title: t('search.filter_delete_title', { name: f.name }), text: t(f.workspace_id ? 'search.filter_delete_team' : 'search.filter_delete_text'), confirm: t('common.delete'), danger: true })) dispatch({ type: 'filter_delete', args: { id: f.id } });
  };
  const removeLabels = async (names: string[]) => {
    const n = tasks.filter((x) => x.labels.some((l) => names.includes(l))).length;
    if (await confirm({
      title: names.length === 1 ? t('search.label_delete_title', { name: names[0]! }) : t('search.labels_delete_title', { n: names.length }),
      text: <>{names.length > 1 && <p>{names.join(', ')}</p>}<p>{t('search.label_delete_text', { n })}</p></>, confirm: t('common.delete'), danger: true,
    }) && dispatch(names.map((name) => {
      const id = labels.find((l) => l.name === name)?.id;
      return id ? { type: 'label_delete', args: { id, cascade: true } } : { type: 'label_delete_shared', args: { name } };
    }), { toast: t('search.labels_deleted', { n: names.length }) })) selection.stop();
  };
  const filterList = (rows: Filter[]) => (
    <SortableRows kind={`filter-${rows[0]?.workspace_id ?? 'mine'}`} items={[...rows].sort(byOrder)} onMove={(changes) => { dispatch(changes.map((args) => ({ type: 'filter_update', args }))); }}>
      {(f, handle) => {
        const favorite = f.workspace_id ? !!f.favorite_user_ids?.includes(user_id) : f.is_favorite;
        return (
          <Row before={handle} icon="filter" color={COLORS[f.color]} name={f.name} view={`filter:${f.id}`} note={f.query} count={counts.byFilter.get(f.id) ?? null} favorite={favorite}
            onFavorite={() => { dispatch({ type: 'filter_update', args: { id: f.id, is_favorite: !favorite } }); }}
            menu={() => [
              { label: t('common.edit'), icon: 'edit', onSelect: () => openOverlay('filter', { id: f.id }) },
              { label: t('search.filter_duplicate'), icon: 'copy', onSelect: () => {
                dispatch({ type: 'filter_add', args: { id: crypto.randomUUID(), name: t('search.copy_of', { name: f.name }).slice(0, LIMITS.filter_name), query: f.query, lang: f.lang, color: f.color, description: f.description, ...(f.workspace_id && { workspace_id: f.workspace_id }) } });
              } },
              { label: t('shell.project_link'), icon: 'link', onSelect: () => { void copyLink(viewPath(`filter:${f.id}`)); } },
              { separator: true },
              { label: t('search.filter_delete'), icon: 'trash', danger: true, onSelect: () => { void removeFilter(f); } },
            ]} />
        );
      }}
    </SortableRows>
  );
  const labelMenu = (l: Label): MenuItems => [
    { label: t('common.edit'), icon: 'edit', onSelect: () => openOverlay('label', { id: l.id }) },
    { label: t('shell.project_link'), icon: 'link', onSelect: () => { void copyLink(routePath('label', l.name)); } },
    !!counts.byLabel.get(l.name) && { label: t('search.label_to_shared'), icon: 'share', onSelect: () => { dispatch({ type: 'label_delete', args: { id: l.id, cascade: false } }, { toast: t('search.label_to_shared_done', { name: l.name }) }); } },
    { separator: true },
    { label: t('search.label_delete'), icon: 'trash', danger: true, onSelect: () => { void removeLabels([l.name]); } },
  ];
  const mine = allFilters.filter((f) => !f.workspace_id && f.user_id === user_id);
  return (
    <>
      <ViewHeader title={t('views.filters_labels')} />
      <div className="page">
        <Group title={t('search.my_filters')} count={mine.length} addLabel={t('search.filter_add')} onAdd={() => openOverlay('filter')}>
          {mine.length ? filterList(mine) : <p className="hint">{t('search.no_filters')}</p>}
        </Group>
        {teams.map((w) => {
          const rows = allFilters.filter((f) => f.workspace_id === w.id);
          return (
            <Group key={w.id} title={t('search.team_filters', { name: w.name })} count={rows.length} addLabel={`${t('search.filter_add')}: ${w.name}`} onAdd={() => openOverlay('filter', { workspace_id: w.id })}>
              {rows.length ? filterList(rows) : <p className="hint">{t('search.no_team_filters')}</p>}
            </Group>
          );
        })}
        <Group title={t('search.labels')} count={labels.length} actions={labels.length + shared.length > 1 && !selection.on && <Button variant="ghost" onClick={selection.start}>{t('collab.select')}</Button>} addLabel={t('search.label_add')} onAdd={() => openOverlay('label')}>
          {labels.length ? (
            <SortableRows kind="label" items={own_sorted} disabled={() => selection.on} onMove={(changes) => { dispatch(changes.map((args) => ({ type: 'label_update', args }))); }}>
              {(l, handle) => (
                <Row before={selection.on ? selection.box(l.name, l.name) : handle} icon="label" color={COLORS[l.color]} name={l.name} view={`label:${l.name}`} count={counts.byLabel.get(l.name) ?? 0} favorite={l.is_favorite}
                  onFavorite={() => { dispatch({ type: 'label_update', args: { id: l.id, is_favorite: !l.is_favorite } }); }} menu={() => labelMenu(l)} />
              )}
            </SortableRows>
          ) : <p className="hint">{t('search.no_labels')}</p>}
        </Group>
        {shared.length > 0 && (
          <Group title={t('search.shared_labels')} count={shared.length}>
            <p className="hint">{t('search.shared_hint')}</p>
            <ul className="item-list">
              {shared.map(([name, n]) => (
                <li key={name}><Row before={selection.on && selection.box(name, name)} icon="label" name={name} view={`label:${name}`} count={n} menu={() => [
                  { label: t('search.label_to_personal'), icon: 'plus', onSelect: () => { dispatch({ type: 'label_add', args: { id: crypto.randomUUID(), name } }, { toast: t('search.label_to_personal_done', { name }) }); } },
                  { label: t('search.rename'), icon: 'edit', onSelect: () => setRenaming({ name, n }) },
                  { separator: true },
                  { label: t('search.label_delete'), icon: 'trash', danger: true, onSelect: () => { void removeLabels([name]); } },
                ]} /></li>
              ))}
            </ul>
          </Group>
        )}
      </div>
      {selection.bar(<IconButton icon="trash" label={t('common.delete')} disabled={!selection.chosen.length} onClick={() => { void removeLabels(selection.chosen); }} />)}
      {renaming && <RenameShared {...renaming} onClose={() => setRenaming(null)} />}
    </>
  );
}

function RenameShared({ name, n, onClose }: { name: string; n: number; onClose(): void }) {
  const [text, setText] = useState(name);
  const next = text.trim();
  const submit = () => { if (next && next !== name && dispatch({ type: 'label_rename_shared', args: { name, new_name: next } })) onClose(); };
  return (
    <Dialog title={t('search.rename_shared')} size="s" onClose={onClose} onSubmit={submit} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" disabled={!next || next === name}>{t('search.rename')}</Button></>
    }>
      <Input label={t('search.label_name')} hint={t('search.rename_shared_hint', { n })} value={text} maxLength={LIMITS.label_name} autoFocus onChange={(e) => setText(e.target.value)} />
    </Dialog>
  );
}
