import { lazy, Suspense, useState } from 'react';
import { can, COLORS, formatDue, parseReminder, projectRole, type Due, type ID, type Priority, type Project, type UserPublic } from '@dumpit/shared';
import { getLang, t } from '../../i18n/index.ts';
import { api } from '../../lib/api.ts';
import { useFeatures } from '../../lib/features.ts';
import { dispatch, errorText, useAction, useList, useNow, useSettings, useUsers, useVersion } from '../../lib/hooks.ts';
import { byOrder } from '../../lib/order.ts';
import { platform } from '../../lib/platform.ts';
import { getClient } from '../../lib/session.ts';
import { viewInfo } from '../../lib/views.ts';
import { buildTree, flatten } from '../../shell/tree.ts';
import { Avatar, Button, Icon, IconButton, Input, Menu, Popover, Select, Switch, Tabs } from '../../ui/index.ts';
import { assignees, hasTime, membersOf, openProjects, parseCoordinates, reminderDraft, search, teammates } from './logic.ts';
import { PickList, type Option } from './PickList.tsx';
import type { PickerProps, ProjectValue, ReminderValue } from './types.ts';
import '../../styles/task.css';

export const PRIORITIES: Priority[] = [1, 2, 3, 4];
export const priorityColor = (p: Priority | null | undefined) => (p && p < 4 ? `var(--p${p})` : undefined);

export function PriorityMenu({ anchor, value, onChange, onClose }: PickerProps<Priority | null>) {
  return (
    <Menu anchor={anchor} label={t('quickadd.priority')} onClose={onClose} items={PRIORITIES.map((p) => ({
      label: p === 4 ? t('quickadd.p_none') : t('quickadd.p', { n: p }), icon: 'flag', color: priorityColor(p), hint: String(p), checked: value === p, onSelect: () => onChange(p),
    }))} />
  );
}

export function createLabel(name: string): boolean { return dispatch({ type: 'label_add', args: { id: crypto.randomUUID(), name } }); }

export function LabelPopover({ anchor, value, onChange, onClose }: PickerProps<string[]>) {
  const { user_id } = getClient();
  const labels = useList('label', { user_id });
  const [chosen, setChosen] = useState(value);
  // The chosen ones first, but in a stable order while the popover is open.
  const [first] = useState(value);
  const set = (next: string[]) => { setChosen(next); onChange(next); };
  const toggle = (name: string) => set(chosen.includes(name) ? chosen.filter((x) => x !== name) : [...chosen, name]);
  const options = (query: string): Option[] => {
    const own = [...labels].sort(byOrder);
    const names = [...new Set([...first, ...chosen, ...own.map((l) => l.name)])];
    const name = query.trim().replace(/^[@%]/, '');
    const list: Option[] = search(names, name, (n) => n).map((n) => {
      const color = own.find((l) => l.name === n)?.color;
      return { id: n, label: n, icon: 'label', color: color && COLORS[color], selected: chosen.includes(n), run: () => toggle(n) };
    });
    if (name && !names.includes(name)) list.push({ id: '+', label: t('quickadd.create_label', { name }), icon: 'plus', run: () => { if (createLabel(name)) set([...chosen, name]); } });
    return list;
  };
  return (
    <Popover anchor={anchor} label={t('quickadd.labels')} className="pick-popover" onClose={onClose}>
      <PickList label={t('quickadd.search_label')} options={options} multiple />
      <Button variant="ghost" onClick={onClose}>{t('quickadd.done')}</Button>
    </Popover>
  );
}

/** Projects with their sections in the order of the sidebar. */
export function useProjectRows(): { project: Project; depth: number }[] {
  const { store, user_id } = getClient();
  useVersion('project', 'project_pref', 'project_member', 'section');
  const usable = openProjects(store, user_id);
  const inbox = usable.filter((p) => p.is_inbox).map((project) => ({ project, depth: 0 }));
  const tree = flatten(buildTree(usable, store.list('project_pref', { user_id }).map((p) => ({ ...p, is_collapsed: false }))));
  return [...inbox, ...tree.map(({ item, depth }) => ({ project: item, depth })), ...usable.filter((p) => p.workspace_id).sort(byOrder).map((project) => ({ project, depth: 0 }))];
}
export const projectTitle = (id: ID) => viewInfo(`project:${id}`).title;
export function createProject(name: string): ID | null {
  const id = crypto.randomUUID();
  return dispatch({ type: 'project_add', args: { id, name } }) ? id : null;
}
export function createSection(project_id: ID, name: string): ID | null {
  const id = crypto.randomUUID();
  return dispatch({ type: 'section_add', args: { id, project_id, name } }) ? id : null;
}
export function canManageSections(project_id: ID): boolean {
  const { store, user_id } = getClient();
  const role = projectRole(store, project_id, user_id);
  return !!role && can(role, 'manage_sections');
}

export function ProjectPicker({ anchor, value, onChange, onClose }: PickerProps<ProjectValue | null>) {
  const { store } = getClient();
  const rows = useProjectRows();
  const pick = (project_id: ID, section_id: ID | null = null) => { onChange({ project_id, section_id }); onClose(); };
  const options = (query: string): Option[] => {
    const all = rows.flatMap(({ project, depth }): (Option & { search: string })[] => {
      const { title, icon } = viewInfo(`project:${project.id}`);
      return [
        { id: project.id, label: title, search: title, icon, color: project.is_inbox ? undefined : COLORS[project.color], level: depth, selected: value?.project_id === project.id && !value.section_id, run: () => pick(project.id) },
        ...store.list('section', { project_id: project.id, is_archived: false }).sort(byOrder).map((s) => ({
          id: s.id, label: s.name, search: `${s.name} ${title}`, icon: 'board' as const, level: depth + 1, hint: query ? title : undefined, selected: value?.section_id === s.id, run: () => pick(project.id, s.id),
        })),
      ];
    });
    const name = query.trim().replace(/^#/, '');
    const hits: Option[] = search(all, name, (o) => o.search).map((o) => (name ? { ...o, level: 0 } : o));
    if (name && !rows.some((r) => r.project.name.toLowerCase() === name.toLowerCase())) {
      hits.push({ id: '+', label: t('quickadd.create_project', { name }), icon: 'plus', run: () => { const id = createProject(name); if (id) pick(id); } });
    }
    return hits;
  };
  return <Popover anchor={anchor} label={t('quickadd.project')} className="pick-popover" onClose={onClose}><PickList label={t('quickadd.search_project')} options={options} /></Popover>;
}

// A dialog of its own above whatever is open, so that a task that is being typed stays.
const ProjectShare = lazy(() => import('../ProjectShare.tsx'));

export function AssigneePicker({ anchor, value, onChange, onClose, project_id }: PickerProps<ID | null> & { project_id: ID }) {
  const { store, user_id } = getClient();
  const users = useUsers();
  useVersion('project', 'project_member', 'workspace_member');
  const [sharing, setSharing] = useState(false);
  const byName = (a: UserPublic, b: UserPublic) => a.name.localeCompare(b.name);
  const people = assignees(store, project_id, users).sort((a, b) => Number(b.id === user_id) - Number(a.id === user_id) || byName(a, b));
  const others = teammates(store, project_id, users).sort(byName);
  const project = store.get('project', project_id);
  const role = projectRole(store, project_id, user_id);
  const manage = !!role && can(role, 'manage_members') && !project?.is_inbox && !project?.is_archived;
  const pick = (id: ID | null) => { onChange(id); onClose(); };
  const addAndPick = (u: UserPublic) => {
    if (dispatch({ type: 'project_member_add', args: { id: project_id, user_id: u.id } }, { toast: t('quickadd.member_added', { name: u.name, project: project!.name }) })) pick(u.id);
  };
  const options = (query: string): Option[] => [
    ...(query ? [] : [{ id: '', label: t('quickadd.unassigned'), icon: 'person' as const, selected: !value, run: () => pick(null) }]),
    ...search(people, query, (u) => `${u.name} ${u.email}`).map((u) => ({
      id: u.id, label: u.id === user_id ? t('quickadd.me', { name: u.name }) : u.name, before: <Avatar user={u} size={22} />, selected: value === u.id, run: () => pick(u.id),
    })),
    ...search(others, query, (u) => `${u.name} ${u.email}`).map((u) => ({
      id: u.id, label: u.name, before: <Avatar user={u} size={22} />, disabled: !manage, note: t(manage ? 'quickadd.member_add' : 'quickadd.member_no_right'), run: () => addAndPick(u),
    })),
    ...(manage ? [{ id: '+', label: t('quickadd.invite'), icon: 'person_add' as const, run: () => setSharing(true) }] : []),
  ];
  if (sharing) return <Suspense><ProjectShare id={project_id} onClose={() => setSharing(false)} /></Suspense>;
  return <Popover anchor={anchor} label={t('quickadd.assignee')} className="pick-popover" onClose={onClose}><PickList label={t('quickadd.search_person')} options={options} /></Popover>;
}

// ---------- reminders ----------
const OFFSETS = [0, 5, 10, 15, 30, 45, 60, 120, 180, 1440, 2880, 10080];
export function offsetText(n: number): string {
  if (n === 0) return t('quickadd.at_time');
  for (const [size, key] of [[10080, 'before_weeks'], [1440, 'before_days'], [60, 'before_hours']] as const) if (n % size === 0) return t(`quickadd.${key}`, { n: n / size });
  return t('quickadd.before_minutes', { n });
}
export function useReminderText(): (r: ReminderValue) => string {
  const ctx = useNow();
  const { time_format } = useSettings();
  return (r) => {
    if (r.type === 'relative') return offsetText(r.minute_offset ?? 0);
    if (r.type === 'location') return t(r.location?.trigger === 'leave' ? 'quickadd.leaving' : 'quickadd.arriving', { place: r.location?.name || `${r.location?.lat}, ${r.location?.lng}` });
    return r.due ? (r.due.is_recurring ? r.due.string : formatDue(r.due, getLang(), ctx, time_format)) : '';
  };
}

interface Place { name: string; lat: number; lng: number }
/** Asks only on request, because the address goes to another service. */
function AddressSearch({ onPick }: { onPick(place: Place): void }) {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Place[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, busy] = useAction(async () => {
    if (!query.trim()) return;
    setError(null);
    setFound(null);
    try { setFound((await api.post<{ results: Place[] }>('/geocode', { query: query.trim() })).results); } catch (e) { setError(errorText(e)); }
  });
  return (
    <div className="address-search" role="search">
      <Input label={t('quickadd.address')} value={query} maxLength={200} hint={t('quickadd.address_hint')} error={error} onChange={(e) => { setQuery(e.target.value); setError(null); }}
        // Inside of the form for the reminder, which Enter would send.
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void run(); } }} />
      <Button icon="search" busy={busy} disabled={!query.trim()} onClick={() => { void run(); }}>{t('quickadd.address_search')}</Button>
      <div role="status">{found && !found.length && <p className="hint">{t('quickadd.nothing_found')}</p>}</div>
      {!!found?.length && (
        <>
          <ul className="reminder-list">{found.map((p, i) => <li key={i}><button type="button" onClick={() => { onPick(p); setFound(null); }}><Icon name="location" size={18} /><span>{p.name}</span></button></li>)}</ul>
          <p className="hint">© OpenStreetMap</p>
        </>
      )}
    </div>
  );
}

function PlaceForm({ onAdd }: { onAdd(location: NonNullable<ReminderValue['location']>): void }) {
  const { user_id } = getClient();
  const features = useFeatures();
  const known = [...new Map(useList('reminder', { user_id, type: 'location' }).map((r) => [`${r.location!.lat},${r.location!.lng}`, r.location!])).values()].slice(0, 8);
  const [name, setName] = useState('');
  const [position, setPosition] = useState('');
  const [trigger, setTrigger] = useState<'enter' | 'leave'>('enter');
  const [radius, setRadius] = useState(200);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const locate = () => {
    if (!window.isSecureContext || !navigator.geolocation) return setError(t('quickadd.place_insecure'));
    setBusy(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { setBusy(false); setPosition(`${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`); },
      () => { setBusy(false); setError(t('quickadd.place_failed')); }, { enableHighAccuracy: true, timeout: 20_000 },
    );
  };
  const add = () => {
    const place = parseCoordinates(position);
    if (!place) return setError(t('quickadd.place_invalid'));
    void platform.native?.requestLocationPermission?.();
    onAdd({ ...place, name: name.trim(), radius_m: Math.min(100_000, Math.max(50, radius || 200)), trigger });
  };
  return (
    <form className="reminder-form" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); add(); }}>
      {known.length > 0 && (
        <div className="pills" role="group" aria-label={t('quickadd.place_known')}>
          {known.map((p) => <button key={`${p.lat},${p.lng}`} type="button" className="pill" onClick={() => { setName(p.name); setPosition(`${p.lat}, ${p.lng}`); setRadius(p.radius_m); }}><Icon name="location" size={16} />{p.name || `${p.lat}, ${p.lng}`}</button>)}
        </div>
      )}
      {features?.geocoder && <AddressSearch onPick={(p) => { setName(p.name.split(',').slice(0, 2).join(',')); setPosition(`${p.lat}, ${p.lng}`); setError(null); }} />}
      <Input label={t('quickadd.place_name')} value={name} maxLength={500} onChange={(e) => setName(e.target.value)} />
      <Input label={t('quickadd.place_position')} value={position} placeholder="52.52, 13.405" hint={`${t('quickadd.place_hint')}${features?.geocoder === false ? ` ${t('quickadd.place_no_search')}` : ''}`} error={error} onChange={(e) => { setPosition(e.target.value); setError(null); }} />
      <Button icon="location" busy={busy} onClick={locate}>{t('quickadd.place_current')}</Button>
      <div className="field-row">
        <Select label={t('quickadd.place_trigger')} value={trigger} onChange={setTrigger} options={[{ value: 'enter', label: t('quickadd.place_enter') }, { value: 'leave', label: t('quickadd.place_leave') }]} />
        <Input label={t('quickadd.place_radius')} type="number" min={50} max={100000} step={50} value={radius || ''} onChange={(e) => setRadius(e.target.valueAsNumber || 0)} />
      </div>
      <p className="hint">{t('quickadd.place_android')}</p>
      <Button type="submit" variant="primary">{t('quickadd.reminder_add')}</Button>
    </form>
  );
}

type Kind = 'before' | 'at' | 'place';
/** `due`: the date of the task. Every change is reported at once; `reminderCommands` turns old and new list into commands. */
export function ReminderPopover({ anchor, value, onChange, onClose, due, project_id, kind }: PickerProps<ReminderValue[]> & { due: Due | null; project_id: ID; kind?: Kind }) {
  const { store, user_id } = getClient();
  const users = useUsers();
  const ctx = useNow();
  const lang = getLang();
  const { time_format } = useSettings();
  const describe = useReminderText();
  const [list, setList] = useState(value);
  const [tab, setTab] = useState<Kind>(kind ?? (hasTime(due) ? 'before' : 'at'));
  const [offset, setOffset] = useState(30);
  const [text, setText] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [recipient, setRecipient] = useState(user_id);
  const people = membersOf(store, project_id, users);
  const set = (next: ReminderValue[]) => { setList(next); onChange(next); };
  const add = (r: Partial<ReminderValue>) => { set([...list, { ...reminderDraft(r), ...(recipient !== user_id && { user_id: recipient }) }]); setText(''); };
  const parsed = text.trim() ? parseReminder(text, lang, ctx) : null;
  const usable = parsed && (parsed.type === 'absolute' || hasTime(due)) ? parsed : null;
  const name = (id: ID) => users.find((u) => u.id === id)?.name ?? '';
  return (
    <Popover anchor={anchor} label={t('quickadd.reminders')} className="reminder-popover" onClose={onClose}>
      {list.length ? (
        <ul className="reminder-list">
          {list.map((r, i) => {
            const label = [describe(r), r.user_id && r.user_id !== user_id && t('quickadd.reminder_for', { name: name(r.user_id) })].filter(Boolean).join(' ');
            return (
              <li key={r.id ?? `new${i}`}>
                <Icon name={r.type === 'location' ? 'location' : 'alarm'} size={18} /><span>{label}{r.is_urgent && <em>{t('quickadd.urgent')}</em>}</span>
                <IconButton icon="close" size={16} label={t('quickadd.reminder_remove', { name: label })} onClick={() => set(list.filter((x) => x !== r))} />
              </li>
            );
          })}
        </ul>
      ) : <p className="hint">{t('quickadd.reminder_none')}</p>}
      <Tabs<Kind> label={t('quickadd.reminder_kind')} value={tab} onChange={setTab} tabs={[{ id: 'before', label: t('quickadd.kind_before') }, { id: 'at', label: t('quickadd.kind_at') }, { id: 'place', label: t('quickadd.kind_place') }]}>
        {tab === 'place' ? <PlaceForm onAdd={(location) => add({ type: 'location', location })} />
          : tab === 'before' && !hasTime(due) ? <p className="hint">{t('quickadd.reminder_needs_time')}</p> : (
            <form className="reminder-form" onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (tab === 'before') add({ type: 'relative', minute_offset: offset, is_urgent: urgent });
              else if (usable) add({ ...usable, is_urgent: urgent });
            }}>
              {tab === 'before'
                ? <Select label={t('quickadd.reminder_before')} value={offset} onChange={setOffset} options={OFFSETS.map((o) => ({ value: o, label: offsetText(o) }))} />
                : (
                  <Input label={t('quickadd.reminder_text')} placeholder={t('quickadd.reminder_placeholder')} value={text} maxLength={150} autoComplete="off" onChange={(e) => setText(e.target.value)}
                    hint={text.trim() ? (usable ? [describe(usable), usable.due?.is_recurring && formatDue(usable.due, lang, ctx, time_format)].filter(Boolean).join(' · ') : t(parsed ? 'quickadd.reminder_needs_time' : 'quickadd.reminder_unknown')) : undefined} />
                )}
              {people.length > 1 && (
                <Select label={t('quickadd.recipient')} value={recipient} onChange={setRecipient} hint={recipient !== user_id && t('quickadd.recipient_hint')}
                  options={people.sort((a, b) => Number(b.id === user_id) - Number(a.id === user_id)).map((u) => ({ value: u.id, label: u.id === user_id ? t('quickadd.me', { name: u.name }) : u.name }))} />
              )}
              <Switch label={t('quickadd.urgent')} hint={t('quickadd.urgent_hint')} checked={urgent} onChange={setUrgent} />
              <Button type="submit" variant="primary" disabled={tab === 'at' && !usable}>{t('quickadd.reminder_add')}</Button>
            </form>
          )}
      </Tabs>
    </Popover>
  );
}
