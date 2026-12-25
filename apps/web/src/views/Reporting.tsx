import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { addDays, toInstant, toLocal, type ID } from '@dumpit/shared';
import { t, type MessageKey } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { errorText, useAction, useNow, useSettings, useSyncStatus, useUsers, useVersion } from '../lib/hooks.ts';
import { plainText } from '../lib/native-sync.ts';
import { platform } from '../lib/platform.ts';
import { setQuery, viewPath, type Route } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { localValue } from '../lib/store.ts';
import { viewInfo } from '../lib/views.ts';
import { ViewHeader } from '../shell/ViewHeader.tsx';
import { Avatar, Button, EmptyState, FormError, Icon, IconButton, Input, Select, Spinner } from '../ui/index.ts';
import type { IconName } from '../ui/icons.ts';
import { dateLocale, when } from './settings/parts.tsx';
import '../styles/settings.css';
import '../styles/productivity.css';

interface Entry {
  id: number; at: string; event: string; object_id: ID; project_id: ID | null; task_id: ID | null; user_id: ID; user_name: string | null; client: string;
  name: string; project_name: string | null; task_name?: string; is_occurrence?: boolean; member_id?: ID; changes?: Record<string, [unknown, unknown]>;
}
const EVENTS = {
  task: ['added', 'updated', 'completed', 'uncompleted', 'moved', 'deleted'], comment: ['added', 'updated', 'deleted'],
  section: ['added', 'updated', 'deleted', 'archived', 'unarchived'], project: ['added', 'updated', 'deleted', 'archived', 'unarchived', 'moved', 'left', 'member_removed'],
} as const;
const ICONS: Record<string, IconName> = {
  added: 'plus', updated: 'edit', completed: 'check', uncompleted: 'undo', moved: 'move', deleted: 'trash', archived: 'archive', unarchived: 'undo', left: 'logout', member_removed: 'person',
};
const PRESETS = ['all', 'my_completed', 'my_favorites', 'recently_added', 'recently_completed'] as const;
const lastPreset = localValue<(typeof PRESETS)[number]>('dumpit.reporting.preset', 'my_completed');
const RANGES = ['', 'today', '7', '30', 'custom'] as const;

/** One side of a change, as text. */
function valueText(field: string, value: unknown, names: Map<ID, string>): string {
  if (value === null || value === undefined || value === '') return t('productivity.act_nothing');
  if (field === 'assignee_id') return names.get(value as ID) ?? t('notifications.somebody');
  const date = typeof value === 'object' ? (value as { date?: string }).date : undefined;
  if (date) {
    // Dates and floating times have no zone: read and show them as UTC.
    const timed = date.length > 10;
    const fixed = date.endsWith('Z');
    return new Intl.DateTimeFormat(dateLocale(), { dateStyle: 'medium', ...(timed && { timeStyle: 'short' }), ...(!fixed && { timeZone: 'UTC' }) }).format(new Date(timed && !fixed ? `${date}Z` : date));
  }
  const text = plainText(typeof value === 'object' ? JSON.stringify(value) : String(value));
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

function EntryRow({ e, names }: { e: Entry; names: Map<ID, string> }) {
  const users = useUsers();
  const [object, verb] = e.event.split('.') as [string, string];
  const path = e.project_id && getClient().store.get('project', e.project_id) ? `#${viewPath(`project:${e.project_id}`)}` : null;
  const project = path ? viewInfo(`project:${e.project_id}`).title : e.project_name;
  const name = plainText(e.name) || t('productivity.act_file');
  const task = e.task_id && e.event !== 'task.deleted' ? `?task=${encodeURIComponent(e.task_id)}` : '';
  const link = path && (task || object === 'project') ? path + task : null;
  return (
    <li className="entry">
      <Avatar user={users.find((u) => u.id === e.user_id)} size={32} status={false} />
      <div>
        <p><Icon name={ICONS[verb] ?? 'info'} size={16} /> {t(`productivity.act_${object}_${verb}` as MessageKey, { who: e.user_name || t('productivity.act_deleted_user') })}{e.member_id && ` (${names.get(e.member_id) ?? t('notifications.somebody')})`}</p>
        <p className="entry-name">{link ? <a href={link}>{name}</a> : name}</p>
        {e.changes && Object.entries(e.changes).map(([field, [before, after]]) => (
          <p key={field} className="entry-change">{t(`productivity.field_${field}` as MessageKey)}: <del>{valueText(field, before, names)}</del> <Icon name="arrow_right" size={12} /><span className="sr-only">{t('productivity.act_to')}</span> <ins>{valueText(field, after, names)}</ins></p>
        ))}
        <small>
          <time dateTime={e.at}>{when(e.at, { timeStyle: 'short' })}</time> · {t(`productivity.client_${e.client}` as MessageKey)}
          {object === 'comment' && e.task_name && ` · ${plainText(e.task_name)}`}
          {object !== 'project' && project && <> · {path ? <a href={path}>{project}</a> : project}</>}
          {e.is_occurrence && ` · ${t('productivity.act_occurrence')}`}
        </small>
      </div>
    </li>
  );
}

/** Activity of everything, of one project (`?project=`) or of one task (`?of_task=`, because `task` opens the task). */
export default function Reporting({ route }: { route: Route }) {
  const { query } = route;
  const { timezone } = useSettings();
  const today = useNow().now.slice(0, 10);
  const users = useUsers();
  const names = useMemo(() => new Map(users.map((u) => [u.id, u.name])), [users]);
  useVersion('project', 'project_member', 'workspace', 'task');
  const { store, user_id } = getClient();
  const narrow = !!(query.project || query.of_task);
  const preset = PRESETS.find((p) => p === query.preset) ?? (narrow ? 'all' : lastPreset.get());
  const range = RANGES.find((r) => r === query.range) ?? '';

  const filters = useMemo(() => {
    const [from, to] = range === 'custom' ? [query.from, query.to] : range === 'today' ? [today, today] : range ? [addDays(today, 1 - Number(range)), today] : [];
    const instant = (day: string) => new Date(toInstant(`${day}T00:00:00`, timezone)).toISOString();
    return {
      preset, event: query.event, project_id: query.project, task_id: query.of_task, user_id: query.person, workspace_id: query.workspace,
      from: from ? instant(from) : undefined, to: to ? instant(addDays(to, 1)) : undefined,
    };
  }, [preset, range, today, timezone, query.event, query.project, query.of_task, query.person, query.workspace, query.from, query.to]);

  const [state, setState] = useState<{ list: Entry[]; next: string | null } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);
  const load = useCallback(async (cursor?: string) => {
    const call = ++latest.current;
    setBusy(true);
    setError('');
    try {
      const { results, next_cursor } = await api.get<{ results: Entry[]; next_cursor: string | null }>('/activity', { ...filters, cursor });
      if (call === latest.current) setState((old) => ({ list: cursor && old ? [...old.list, ...results] : results, next: next_cursor }));
    } catch (e) {
      if (call === latest.current) setError(errorText(e));
    }
    if (call === latest.current) setBusy(false);
  }, [filters]);
  const { online } = useSyncStatus();
  useEffect(() => { void load(); }, [load, online]);
  const [exportAll, exporting] = useAction(async () => platform.saveFile(`${t('views.reporting')}-${today}.md`, await api.blob('/activity/export', filters)));

  const set = (patch: Record<string, string>) => setQuery(Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v || undefined])), { replace: true });
  const projects = store.list('project_member', { user_id }).flatMap((m) => store.get('project', m.project_id) ?? []).map((p) => ({ value: p.id, label: viewInfo(`project:${p.id}`).title })).sort((a, b) => a.label.localeCompare(b.label));
  const teams = store.list('workspace', {}).map((w) => ({ value: w.id, label: w.name }));
  const events = Object.entries(EVENTS).flatMap(([object, verbs]) => [
    { value: object, label: t(`productivity.all_${object}` as MessageKey) }, ...verbs.map((v) => ({ value: `${object}.${v}`, label: `\u2003${t(`productivity.event_${object}_${v}` as MessageKey)}` })),
  ]);
  const taskName = query.of_task && (store.get('task', query.of_task)?.content ?? state?.list.find((e) => e.object_id === query.of_task)?.name);
  const dayOf = (e: Entry) => toLocal(e.at, timezone).slice(0, 10);
  return (
    <>
      <ViewHeader title={t('views.reporting')} actions={<IconButton icon="download" label={t('productivity.act_export')} disabled={exporting || !state?.list.length} onClick={() => { void exportAll(); }} />} />
      <div className="page">
        <div className="activity-filters">
          <Select label={t('productivity.act_show')} value={preset} options={PRESETS.map((p) => ({ value: p, label: t(`productivity.preset_${p}`) }))} onChange={(p) => { if (!narrow) lastPreset.set(p); set({ preset: p }); }} />
          <Select label={t('productivity.act_range')} value={range} options={RANGES.map((r) => ({ value: r, label: t(`productivity.range_${r || 'all'}`) }))} onChange={(r) => set({ range: r, from: r === 'custom' ? addDays(today, -6) : '', to: r === 'custom' ? today : '' })} />
          <Select label={t('views.project')} value={query.project ?? ''} options={[{ value: '', label: t('productivity.act_all_projects') }, ...projects]} onChange={(project) => set({ project, of_task: '' })} />
          <Select label={t('productivity.act_event')} value={query.event ?? ''} options={[{ value: '', label: t('productivity.act_all_events') }, ...events]} onChange={(event) => set({ event })} />
          {users.length > 1 && <Select label={t('productivity.act_person')} value={query.person ?? ''} options={[{ value: '', label: t('productivity.act_everybody') }, ...users.map((u) => ({ value: u.id, label: u.name }))]} onChange={(person) => set({ person })} />}
          {teams.length > 0 && <Select label={t('views.workspace')} value={query.workspace ?? ''} options={[{ value: '', label: t('productivity.act_all_teams') }, ...teams]} onChange={(workspace) => set({ workspace })} />}
          {range === 'custom' && <Input label={t('productivity.act_from')} type="date" value={query.from ?? ''} max={query.to} onChange={(e) => set({ from: e.target.value })} />}
          {range === 'custom' && <Input label={t('productivity.act_until')} type="date" value={query.to ?? ''} min={query.from} onChange={(e) => set({ to: e.target.value })} />}
        </div>
        {query.of_task && <div className="note note-action"><span>{t('productivity.act_of_task', { name: plainText(taskName || '…') })}</span><Button onClick={() => set({ of_task: '' })}>{t('productivity.act_all')}</Button></div>}
        {error && <div className="load-error"><FormError>{error}</FormError><Button onClick={() => { void load(); }}>{t('common.retry')}</Button></div>}
        {!state && !error && <Spinner />}
        {state && (
          <div className={busy ? 'reloading' : undefined} aria-busy={busy}>
            {state.list.length === 0 && <EmptyState icon="activity" title={t('productivity.act_none')} text={t('productivity.act_none_text')} />}
            <ul className="entries">
              {state.list.map((e, i) => {
                const date = dayOf(e);
                return (
                  <Fragment key={e.id}>
                    {(i === 0 || date !== dayOf(state.list[i - 1]!)) && <li className="entry-day"><h2>{date === today && `${t('views.today')} · `}{when(e.at, { dateStyle: 'full' })}</h2></li>}
                    <EntryRow e={e} names={names} />
                  </Fragment>
                );
              })}
            </ul>
            {state.next && <Button busy={busy} onClick={() => { void load(state.next!); }}>{t('productivity.act_more')}</Button>}
          </div>
        )}
      </div>
    </>
  );
}
