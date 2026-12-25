import { useState, type ReactNode } from 'react';
import { COLORS, fold, type Color, type UserPublic, type Workspace, type WorkspaceRole } from '@dumpit/shared';
import { t, type MessageKey } from '../../i18n/index.ts';
import { publicUrl } from '../../lib/api.ts';
import { dispatch, useSettings, useVersion } from '../../lib/hooks.ts';
import { routePath, setQuery, viewPath } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { Avatar, Button, confirm, Dialog, Icon, IconButton, Select } from '../../ui/index.ts';
import { assignedQuery } from '../search/query.ts';
import { CopyField, Loaded, useRemote } from '../settings/parts.tsx';
import { InviteForm, PendingList, usePending } from './Invite.tsx';
import { Progress } from './TeamProjects.tsx';

type Dir = 1 | -1;
interface Column<T> { key: string; label: string; value(row: T): string | number; cell(row: T): ReactNode; numeric?: boolean; first?: Dir }

/** Table whose headings sort. On phones it scrolls sideways in its own box. */
function SortTable<T>({ label, rows, columns, id, actions }: { label: string; rows: T[]; columns: Column<T>[]; id(row: T): string; actions?(row: T): ReactNode }) {
  const [sort, setSort] = useState<{ key: string; dir: Dir }>({ key: columns[0]!.key, dir: 1 });
  const by = columns.find((c) => c.key === sort.key) ?? columns[0]!;
  const sorted = [...rows].sort((a, b) => {
    const [x, y] = [by.value(a), by.value(b)];
    return sort.dir * (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true }));
  });
  return (
    <div className="data-scroll" role="region" aria-label={label} tabIndex={0}>
      <table className="data-table">
        <thead><tr>
          {columns.map((c) => (
            <th key={c.key} scope="col" className={c.numeric ? 'num' : undefined} aria-sort={c.key === by.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
              <button type="button" onClick={() => setSort({ key: c.key, dir: c.key === by.key ? (-sort.dir as Dir) : (c.first ?? 1) })}>{c.label}{c.key === by.key && <Icon name={sort.dir === 1 ? 'arrow_up' : 'arrow_down'} size={14} />}</button>
            </th>
          ))}
          {actions && <th><span className="sr-only">{t('common.more')}</span></th>}
        </tr></thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={id(row)}>
              {columns.map((c, i) => (i ? <td key={c.key} className={c.numeric ? 'num' : undefined}>{c.cell(row)}</td> : <th key={c.key} scope="row">{c.cell(row)}</th>))}
              {actions && <td>{actions(row)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface Person { user: UserPublic; role: WorkspaceRole; assigned: number; overdue: number | null }
const ROLES: WorkspaceRole[] = ['admin', 'member', 'guest'];
export const teamRoles = () => (['member', 'admin'] as const).map((value) => ({ value, label: t(`collab.team_${value}`) }));

export function TeamPeople({ workspace, admin, inviting, onInviteClose }: { workspace: Workspace; admin: boolean; inviting: boolean; onInviteClose(): void }) {
  const { id, name } = workspace;
  const { user_id } = getClient();
  const { lang } = useSettings();
  const [search, setSearch] = useState('');
  const people = useRemote<{ results: Person[] }>(`/workspaces/${id}/people`, useVersion('workspace_member', 'project_member', 'task'));
  const pending = usePending(`/workspaces/${id}`);
  const wanted = fold(search.trim());
  const update = (user_id: string, role: WorkspaceRole) => { dispatch({ type: 'workspace_member_update', args: { id, user_id, role } }); };
  const count = (p: Person, n: number, overdue: boolean) => (n
    ? <a href={`#${routePath('search', '', { q: assignedQuery(p.user.email, name, overdue, lang) })}`} aria-label={t(overdue ? 'collab.show_overdue' : 'collab.show_assigned', { n, name: p.user.name })}>{n}</a>
    : 0);
  return (
    <>
      <div className="toolbar"><input type="search" className="input" value={search} placeholder={t('collab.search_people')} aria-label={t('collab.search_people')} onChange={(e) => setSearch(e.target.value)} /></div>
      <Loaded from={people}>{({ results }) => {
        const admins = results.filter((p) => p.role === 'admin').length;
        return (
          <SortTable label={t('collab.tab_people')} id={(p) => p.user.id} rows={results.filter((p) => fold(`${p.user.name} ${p.user.email}`).includes(wanted))}
            columns={[
              { key: 'name', label: t('collab.col_name'), value: (p) => p.user.name, cell: (p) => (
                <span className="who"><Avatar user={p.user} size={28} /><span>{p.user.id === user_id ? t('collab.you', { name: p.user.name }) : p.user.name}<small>{p.user.email}</small></span></span>
              ) },
              { key: 'role', label: t('collab.col_role'), value: (p) => ROLES.indexOf(p.role), cell: (p) => (admin && !(p.role === 'admin' && admins === 1)
                ? <Select label={t('collab.role_of', { name: p.user.name })} hideLabel value={p.role} options={p.role === 'guest' ? [{ value: 'guest', label: t('collab.team_guest') }, ...teamRoles()] : teamRoles()} onChange={(role) => { if (role !== 'guest') update(p.user.id, role); }} />
                : t(`collab.team_${p.role}`)) },
              { key: 'assigned', label: t('collab.col_assigned'), numeric: true, first: -1, value: (p) => p.assigned, cell: (p) => count(p, p.assigned, false) },
              ...(admin ? [{ key: 'overdue', label: t('collab.col_overdue'), numeric: true, first: -1 as const, value: (p: Person) => p.overdue ?? 0, cell: (p: Person) => count(p, p.overdue ?? 0, true) }] : []),
            ]}
            actions={admin ? (p) => p.user.id !== user_id && <IconButton icon="close" label={t('collab.remove_member', { name: p.user.name })} onClick={() => {
              void confirm({ title: t('collab.remove_title', { name: p.user.name }), text: t('collab.remove_team_text'), confirm: t('collab.remove'), danger: true })
                .then((yes) => { if (yes) dispatch({ type: 'workspace_member_remove', args: { id, user_id: p.user.id } }); });
            }} /> : undefined} />
        );
      }}</Loaded>
      <p className="hint">{t('collab.counts_hint')}</p>
      <PendingList path={`/workspaces/${id}`} from={pending} roles={teamRoles()} />
      {inviting && <InviteTeam workspace={workspace} admin={admin} people={people.data?.results.map((p) => p.user.id) ?? []} onDone={pending.reload} onClose={onInviteClose} />}
    </>
  );
}

function InviteTeam({ workspace, admin, people, onDone, onClose }: { workspace: Workspace; admin: boolean; people: string[]; onDone(): unknown; onClose(): void }) {
  const candidates = getClient().meta.users.filter((u) => !people.includes(u.id));
  return (
    <Dialog title={t('collab.invite_team', { name: workspace.name })} onClose={onClose} footer={<Button variant="primary" onClick={onClose}>{t('templates.done')}</Button>}>
      <InviteForm path={`/workspaces/${workspace.id}`} role="member" roles={teamRoles().filter((r) => admin || r.value === 'member')} candidates={candidates} onDone={onDone} />
      {workspace.invite_token && <TeamLink token={workspace.invite_token} />}
    </Dialog>
  );
}

export const TeamLink = ({ token }: { token: string }) => (
  <div><CopyField label={t('collab.invite_team_link')} value={`${publicUrl()}/join#${token}`} /><p className="hint">{t('collab.invite_team_link_hint')}</p></div>
);

type Status = 'planned' | 'in_progress' | 'paused' | 'completed' | 'canceled';
interface Insight { project_id: string; name: string; color: Color; status: Status | null; open: number; completed: number; progress: number; health: 'pending' | 'excellent' | 'on_track' | 'at_risk' | 'critical'; at_risk_count: number; overdue_count: number }
const STATUS: (Status | null)[] = [null, 'planned', 'in_progress', 'paused', 'completed', 'canceled'];
const HEALTH = ['critical', 'at_risk', 'on_track', 'excellent', 'pending'] as const;

export function TeamInsights({ workspace }: { workspace: Workspace }) {
  const { store } = getClient();
  const insights = useRemote<{ results: Insight[] }>(`/workspaces/${workspace.id}/insights`, useVersion('project', 'task'));
  const status = (s: Status | null) => t(`collab.status_${s ?? 'none'}` as MessageKey);
  return (
    <Loaded from={insights}>{({ results }) => (
      <>
        <SortTable label={t('collab.tab_insights')} id={(p) => p.project_id} rows={results} columns={[
          { key: 'name', label: t('collab.col_project'), value: (p) => p.name, cell: (p) => (
            <span className="who"><Icon name="hash" color={COLORS[p.color]} />{store.get('project', p.project_id)
              ? <a href={`#${viewPath(`project:${p.project_id}`)}`}>{p.name}</a>
              : <button type="button" className="link" onClick={() => setQuery({ tab: undefined, preview: p.project_id })}>{p.name}</button>}</span>
          ) },
          { key: 'status', label: t('collab.col_status'), value: (p) => STATUS.indexOf(p.status), cell: (p) => (store.get('project', p.project_id)
            ? <Select label={t('collab.status_of', { name: p.name })} hideLabel value={store.get('project', p.project_id)!.status ?? ''} options={STATUS.map((s) => ({ value: s ?? '', label: status(s) }))}
              onChange={(s) => { dispatch({ type: 'project_update', args: { id: p.project_id, status: s || null } }); }} />
            : status(p.status)) },
          { key: 'progress', label: t('collab.col_progress'), value: (p) => p.progress, first: -1, cell: (p) => <Progress done={p.completed} all={p.completed + p.open} /> },
          { key: 'health', label: t('collab.col_health'), value: (p) => HEALTH.indexOf(p.health), cell: (p) => <span className={`health ${p.health}`}>{t(`collab.health_${p.health}`)}</span> },
          { key: 'overdue', label: t('collab.col_overdue'), numeric: true, first: -1, value: (p) => p.overdue_count, cell: (p) => p.overdue_count },
          { key: 'risk', label: t('collab.col_risk'), numeric: true, first: -1, value: (p) => p.at_risk_count, cell: (p) => p.at_risk_count },
        ]} />
        <p className="hint">{t('collab.health_hint')}</p>
      </>
    )}</Loaded>
  );
}
