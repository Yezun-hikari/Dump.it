import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { useMemo, useState, type ReactNode } from 'react';
import { can, fold, projectRole, type Project } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { dispatch, useList, useVersion } from '../lib/hooks.ts';
import { openOverlay } from '../lib/overlays.ts';
import { setQuery, viewPath } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { sortTeam } from '../lib/teamSort.ts';
import { isArchived } from '../lib/views.ts';
import { buildTree } from '../shell/tree.ts';
import { usePersonalDrag } from '../shell/useTreeDrag.tsx';
import { ViewHeader } from '../shell/ViewHeader.tsx';
import { Button, confirm, EmptyState, IconButton, MenuButton } from '../ui/index.ts';
import '../styles/collab.css';
import { archiveProjects } from './collab/bulk.ts';
import { BulkMove, names } from './collab/BulkMove.tsx';
import { groupBy } from './collab/group.ts';
import { ProjectRow } from './collab/ProjectRow.tsx';
import { useSelection } from './collab/Selection.tsx';
import { SortableRow } from './collab/SortableRows.tsx';
import { myTeams } from './collab/teams.ts';
import type { PageProps } from './index.tsx';

const KIND = 'my-project';

export default function Projects({ route }: PageProps) {
  const archived = route.query.show === 'archived';
  const { store, user_id } = getClient();
  const [search, setSearch] = useState('');
  const [moving, setMoving] = useState(false);
  const version = useVersion('project', 'project_member', 'project_pref', 'workspace', 'workspace_member', 'folder');
  const prefs = useList('project_pref', { user_id });
  const { personal, teams } = useMemo(() => {
    const mine = store.list('project_member', { user_id }).flatMap((m) => store.get('project', m.project_id) ?? []).filter((p) => !p.is_inbox && isArchived(p.id) === archived);
    return {
      personal: mine.filter((p) => !p.workspace_id),
      teams: [...groupBy(mine.filter((p) => p.workspace_id), (p) => p.workspace_id!)]
        .map(([id, projects]) => ({ id, name: store.get('workspace', id)?.name ?? '', projects: sortTeam(projects, 'az') })).sort((a, b) => a.name.localeCompare(b.name)),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands for the content of the store
  }, [store, user_id, archived, version]);
  const wanted = fold(search.trim());
  const hit = (p: Project) => fold(p.name).includes(wanted);
  const tree = usePersonalDrag(KIND, useMemo(() => expand(buildTree(personal, prefs)), [personal, prefs]));
  const flat = !!wanted || archived;
  const rows = flat ? sortTeam(personal.filter(hit), 'az').map((item) => ({ item, shown: 0 })) : tree;
  const groups = teams.map((g) => ({ ...g, projects: g.projects.filter(hit) })).filter((g) => g.projects.length);

  const selection = useSelection([...rows.map((r) => r.item), ...groups.flatMap((g) => g.projects)].map((p) => p.id));
  const { chosen } = selection;
  const archive = async () => {
    const { commands, done, skipped } = archiveProjects(store, user_id, chosen);
    if (await confirm({
      title: t('collab.bulk_archive', { n: done.length }), confirm: t('shell.project_archive'),
      text: <><p>{names(done)}</p><p>{t('collab.bulk_archive_text')}</p>{skipped.length > 0 && <p>{t('collab.bulk_archive_skipped', { names: names(skipped) })}</p>}</>,
    }) && dispatch(commands, { toast: t('collab.bulk_archived', { n: done.length }) })) selection.stop();
  };

  const row = (p: Project, level = 0, handle?: ReactNode) => {
    const role = projectRole(store, p.id, user_id);
    const restorable = archived && role && (!p.workspace_id || can(role, 'manage_project'));
    return (
      <ProjectRow project={p} level={level} favorite={!archived} before={selection.on ? selection.box(p.id, p.name) : handle}>
        {restorable && <Button icon="undo" onClick={() => { dispatch({ type: 'project_unarchive', args: { id: p.id } }, { toast: t('collab.restored') }); }}>{t('collab.restore')}</Button>}
      </ProjectRow>
    );
  };
  return (
    <>
      <ViewHeader title={t('views.projects')} actions={
        <>
          <IconButton icon="template" label={t('views.templates')} onClick={() => { location.hash = '/templates'; }} />
          <MenuButton icon="plus" label={t('common.add')} items={() => [
            { label: t('shell.project_add'), icon: 'hash', onSelect: () => openOverlay('project') },
            { label: t('shell.workspace_add'), icon: 'person_2', onSelect: () => openOverlay('name', { kind: 'workspace' }) },
          ]} />
        </>
      } />
      <div className="page">
        <div className="toolbar">
          <input type="search" className="input" value={search} placeholder={t('collab.search_projects')} aria-label={t('collab.search_projects')} onChange={(e) => setSearch(e.target.value)} />
          <div className="segments" role="group" aria-label={t('collab.show')}>
            {[false, true].map((a) => <button key={String(a)} type="button" aria-pressed={a === archived} onClick={() => { selection.stop(); setQuery({ show: a ? 'archived' : undefined }, { replace: true }); }}>{t(a ? 'collab.show_archived' : 'collab.show_active')}</button>)}
          </div>
          {!archived && !selection.on && rows.length + groups.length > 0 && <Button onClick={selection.start}>{t('collab.select')}</Button>}
        </div>
        {rows.length > 0 && (
          <section className="collab-section"><h2>{t('shell.my_projects')}</h2>
            <SortableContext items={rows.map((r) => `${KIND}:${r.item.id}`)} strategy={verticalListSortingStrategy}>
              <ul className="item-list">{rows.map((r) => <SortableRow key={r.item.id} kind={KIND} item={r.item} disabled={flat || selection.on}>{(p, handle) => row(p, r.shown, handle)}</SortableRow>)}</ul>
            </SortableContext>
          </section>
        )}
        {groups.map((g) => (
          <section key={g.id} className="collab-section"><h2><a href={`#${viewPath(`workspace:${g.id}`)}`}>{g.name}</a></h2><ul className="item-list">{g.projects.map((p) => <li key={p.id}>{row(p)}</li>)}</ul></section>
        ))}
        {!rows.length && !groups.length && (
          <EmptyState icon={archived ? 'archive' : 'hash'} title={wanted ? t('collab.no_match') : t(archived ? 'collab.no_archived' : 'collab.no_projects')}>
            {!wanted && !archived && <Button variant="primary" icon="plus" onClick={() => openOverlay('project')}>{t('shell.project_add')}</Button>}
          </EmptyState>
        )}
        {archived && rows.length > 0 && <p className="hint">{t('collab.archived_hint')}</p>}
      </div>
      {selection.bar(
        <>
          {myTeams().length > 0 && <IconButton icon="move" label={t('collab.move')} disabled={!chosen.length} onClick={() => setMoving(true)} />}
          <IconButton icon="archive" label={t('shell.project_archive')} disabled={!archiveProjects(store, user_id, chosen).commands.length} onClick={() => { void archive(); }} />
        </>,
      )}
      {moving && <BulkMove ids={chosen} onClose={() => setMoving(false)} onDone={() => { setMoving(false); selection.stop(); }} />}
    </>
  );
}
const expand = (nodes: ReturnType<typeof buildTree>): ReturnType<typeof buildTree> => nodes.map((n) => ({ ...n, is_collapsed: false, children: expand(n.children) }));
