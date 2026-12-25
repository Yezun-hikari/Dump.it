import { useState } from 'react';
import { COLORS, fold, projectRole, type Folder, type Project, type ProjectRole, type Workspace } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { dispatch, useAction, useList, useVersion } from '../../lib/hooks.ts';
import { openOverlay } from '../../lib/overlays.ts';
import { getRoute, setQuery } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { sortTeam, teamSortItems, useTeamSort } from '../../lib/teamSort.ts';
import { folderMenuItems } from '../../shell/projectMenu.tsx';
import { Button, EmptyState, Icon, IconButton, MenuButton, projectIcon } from '../../ui/index.ts';
import { Loaded, useRemote, type Remote } from '../settings/parts.tsx';
import { joinProject, PreviewDialog } from './PreviewDialog.tsx';
import { AccessMark, ProjectRow } from './ProjectRow.tsx';
import { SortableRows } from './SortableRows.tsx';

type TeamProject = Project & { role: ProjectRole | null; member_count: number; open: number; completed: number | null };
const SHOW = ['all', 'joined', 'unjoined', 'archived'] as const;

export function Progress({ done, all }: { done: number; all: number }) {
  return (
    <span className="progress">
      <progress value={done} max={all || 1} aria-label={t('collab.progress', { done, all })} />
      <small aria-hidden="true">{done}/{all}</small>
    </span>
  );
}

function Unjoined({ p }: { p: TeamProject }) {
  const [join, busy] = useAction(() => joinProject(p.id, p.name));
  return (
    <div className="item-row">
      <Icon name={projectIcon(p.icon)} color={COLORS[p.color]} />
      <div className="item-main">
        <span><button type="button" className="link" onClick={() => setQuery({ preview: p.id })}>{p.name}</button> <AccessMark project={p} /></span>
        <small><span>{t('collab.members', { n: p.member_count })}</span></small>
      </div>
      <Progress done={p.completed ?? 0} all={(p.completed ?? 0) + p.open} />
      <Button busy={busy} onClick={() => { void join(); }}>{t('collab.join')}</Button>
    </div>
  );
}

interface Props { workspace: Workspace; admin: boolean; guest: boolean }
type Rows = Remote<{ results: TeamProject[] }>;
export const TeamProjects = (props: Props) => (props.guest ? <GuestProjects {...props} /> : <AllProjects {...props} />);
function AllProjects(props: Props) {
  return <ProjectList {...props} from={useRemote(`/workspaces/${props.workspace.id}/projects`, useVersion('project', 'project_member', 'task'))} />;
}
/** The server lists the projects of a team only for its members; guests see what they have been invited to. */
function GuestProjects(props: Props) {
  const { store, user_id } = getClient();
  useVersion('project_member');
  const results = useList('project', { workspace_id: props.workspace.id }).map((p): TeamProject => ({ ...p, role: projectRole(store, p.id, user_id), member_count: 0, open: 0, completed: null }));
  return <ProjectList {...props} from={{ data: { results }, reload: async () => {} }} />;
}

function ProjectList({ workspace, admin, guest, from }: Props & { from: Rows }) {
  const { id } = workspace;
  const { store } = getClient();
  const [search, setSearch] = useState('');
  const show = SHOW.find((x) => x === getRoute().query.show) ?? 'all';
  const preview = getRoute().query.preview;
  const sort = useTeamSort(id);
  const folders = useList('folder', { workspace_id: id });

  const move = (type: 'project_update' | 'folder_update') => (changes: { id: string; order_key: string }[]) => { dispatch(changes.map((args) => ({ type, args }))); };
  // Own changes show at once; the answer of the server follows.
  const merge = (rows: TeamProject[]): TeamProject[] => rows.map((p) => ({ ...p, ...(p.role && store.get('project', p.id)) }));
  const list = (rows: TeamProject[]) => (
    <SortableRows kind={`team-project-${rows[0]?.folder_id ?? ''}`} items={rows} disabled={(p) => !admin || !p.role || sort !== 'manual' || show !== 'all' || !!search} onMove={move('project_update')}>
      {(p, handle) => (p.role && store.get('project', p.id)
        ? <ProjectRow project={p} before={handle} note={p.status && <span>{t(`collab.status_${p.status}`)}</span>}>{p.completed !== null && <Progress done={p.completed} all={p.completed + p.open} />}</ProjectRow>
        : <Unjoined p={p} />)}
    </SortableRows>
  );
  return (
    <>
      <div className="toolbar">
        <input type="search" className="input" value={search} placeholder={t('collab.search_projects')} aria-label={t('collab.search_projects')} onChange={(e) => setSearch(e.target.value)} />
        <div className="segments" role="group" aria-label={t('collab.show')}>
          {SHOW.filter((x) => !guest || x === 'all' || x === 'archived').map((x) => <button key={x} type="button" aria-pressed={x === show} onClick={() => setQuery({ show: x === 'all' ? undefined : x }, { replace: true })}>{t(`collab.show_${x}`)}</button>)}
        </div>
        <MenuButton items={() => teamSortItems(id)} label={t('collab.sort')} icon="sliders" />
        {!guest && <IconButton icon="folder" label={t('shell.folder_add')} onClick={() => openOverlay('name', { kind: 'folder', workspace_id: id })} />}
        {!guest && <Button variant="primary" icon="plus" onClick={() => openOverlay('project', { workspace_id: id })}>{t('shell.project_add')}</Button>}
      </div>
      <Loaded from={from}>{({ results }) => {
        const wanted = fold(search.trim());
        const rows = sortTeam(merge(results).filter((p) => p.is_archived === (show === 'archived') && (show !== 'joined' || p.role) && (show !== 'unjoined' || !p.role) && fold(p.name).includes(wanted)), sort);
        const known = new Set(folders.map((f) => f.id));
        const loose = rows.filter((p) => !p.folder_id || !known.has(p.folder_id));
        const narrowed = guest || show !== 'all' || !!wanted;
        const shown = sortTeam(folders as Folder[], sort).filter((f) => !narrowed || rows.some((p) => p.folder_id === f.id));
        if (!rows.length && !shown.length) return <EmptyState icon="hash" title={t(wanted || show !== 'all' ? 'collab.no_match' : 'collab.no_projects')} />;
        return (
          <>
            {loose.length > 0 && list(loose)}
            <SortableRows kind="team-folder" items={shown} className="folder-list" disabled={() => !admin || sort !== 'manual' || narrowed} onMove={move('folder_update')}>
              {(f, handle) => {
                const inside = rows.filter((p) => p.folder_id === f.id);
                return (
                  <section className="collab-section" aria-label={t('collab.folder', { name: f.name })}>
                    <div className="folder-head">{handle}<Icon name="folder" /><h3>{f.name}</h3>{!guest && <MenuButton items={() => folderMenuItems(f)} label={`${t('common.more')}: ${f.name}`} />}</div>
                    {inside.length > 0 ? list(inside) : <p className="hint">{t('collab.no_projects')}</p>}
                  </section>
                );
              }}
            </SortableRows>
          </>
        );
      }}</Loaded>
      {preview && !store.get('project', preview) && <PreviewDialog id={preview} onClose={() => setQuery({ preview: undefined }, { replace: true })} />}
    </>
  );
}
