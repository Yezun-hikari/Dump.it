import { useMemo } from 'react';
import type { SwipeAction, UserSettings } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api } from '../../lib/api.ts';
import { deviceTimezone, useAction, useSettings, useVersion } from '../../lib/hooks.ts';
import { getClient } from '../../lib/session.ts';
import { deviceLook, useLook, type Look } from '../../lib/theme.ts';
import { toast } from '../../lib/toast.ts';
import { byOrder } from '../../lib/order.ts';
import { isArchived, viewInfo } from '../../lib/views.ts';
import { SIDEBAR_PAGES } from '../../shell/Sidebar.tsx';
import { Button, Checkbox, confirm, Icon, IconButton, Select, Switch } from '../../ui/index.ts';
import { Group, Note, NumberField, save, Sortable, useInfo, weekday } from './parts.tsx';

const DAYS = [1, 2, 3, 4, 5, 6, 7];

/** All views that can be a start page or a tab. */
function useViews(): { value: string; label: string }[] {
  const version = useVersion('project', 'project_pref', 'project_member', 'filter', 'label', 'workspace');
  return useMemo(() => {
    const { store, user_id } = getClient();
    const projects = store.list('project_member', { user_id }).flatMap((m) => store.get('project', m.project_id) ?? []).filter((p) => !isArchived(p.id));
    const inbox = projects.filter((p) => p.is_inbox && p.owner_id === user_id);
    const rest = projects.filter((p) => !inbox.includes(p)).sort((a, b) => a.name.localeCompare(b.name));
    const prefix = (view: string, area: string) => ({ value: view, label: `${area}: ${viewInfo(view).title}` });
    return [
      ...inbox.map((p) => ({ value: `project:${p.id}`, label: t('views.inbox') })),
      ...['today', 'upcoming', 'assigned'].map((v) => ({ value: v, label: viewInfo(v).title })),
      ...rest.map((p) => prefix(`project:${p.id}`, t('views.project'))),
      ...store.list('workspace', {}).map((w) => prefix(`workspace:${w.id}`, t('views.workspace'))),
      ...store.list('filter', {}).sort(byOrder).map((f) => prefix(`filter:${f.id}`, t('views.filter'))),
      ...store.list('label', { user_id }).sort(byOrder).map((l) => prefix(`label:${l.name}`, t('views.label'))),
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as in useList
  }, [version]);
}
const missing = (view: string) => ({ value: view, label: t('shell.tab_missing') });

function zoneOptions(current: string) {
  const offset = (zone: string) => new Intl.DateTimeFormat('en', { timeZone: zone, timeZoneName: 'longOffset' }).formatToParts().find((p) => p.type === 'timeZoneName')!.value.replace('GMT', 'UTC');
  return [...new Set(['UTC', current, ...Intl.supportedValuesOf('timeZone')])].sort().map((zone) => ({ value: zone, label: `${zone.replaceAll('_', ' ')} (${offset(zone)})` }));
}

export function General() {
  const s = useSettings();
  const views = useViews();
  const ai = useInfo()?.features.ai;
  const zones = useMemo(() => zoneOptions(s.timezone), [s.timezone]);
  const here = deviceTimezone();
  const day = (key: 'week_start' | 'next_week' | 'weekend') => (
    <Select label={t(`settings.${key}`)} value={s[key]} options={DAYS.map((d) => ({ value: d, label: weekday(d) }))} onChange={(v) => save({ [key]: v })} />
  );
  const toggle = (key: 'smart_date' | 'reset_subtasks' | 'sound' | 'auto_accept_invites' | 'ai_enabled') => (
    <Switch label={t(`settings.${key}`)} hint={t(`settings.${key}_hint`)} checked={s[key]} onChange={(v) => save({ [key]: v })} />
  );
  return (
    <>
      <Group title={t('settings.language_region')}>
        <Select label={t('settings.language')} hint={t('settings.language_hint')} value={s.lang} options={[{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }]} onChange={(lang) => save({ lang })} />
        <Select label={t('settings.timezone')} value={s.timezone} options={zones} onChange={(timezone) => save({ timezone })} />
        {here !== s.timezone && <div className="note note-action"><span>{t('settings.timezone_differs', { zone: here.replaceAll('_', ' ') })}</span><Button onClick={() => save({ timezone: here })}>{t('settings.timezone_use')}</Button></div>}
        <div className="set-grid">
          <Select label={t('settings.time_format')} value={s.time_format} options={[{ value: 24 as const, label: '13:00' }, { value: 12 as const, label: '1:00 PM' }]} onChange={(time_format) => save({ time_format })} />
          <Select label={t('settings.date_format')} value={s.date_format} options={[{ value: 'DMY' as const, label: t('settings.date_dmy') }, { value: 'MDY' as const, label: t('settings.date_mdy') }]} onChange={(date_format) => save({ date_format })} />
        </div>
      </Group>
      <Group title={t('settings.week')}>
        <div className="set-grid">{day('week_start')}{day('next_week')}{day('weekend')}</div>
      </Group>
      <Group title={t('settings.behaviour')}>
        <Select label={t('settings.home_view')} value={s.home_view} options={views.some((v) => v.value === s.home_view) ? views : [missing(s.home_view), ...views]} onChange={(home_view) => save({ home_view })} />
        {toggle('smart_date')}
        {toggle('reset_subtasks')}
        {toggle('sound')}
        {toggle('auto_accept_invites')}
        {ai && toggle('ai_enabled')}
      </Group>
    </>
  );
}

const THEMES = ['dumpit', 'moonstone', 'tangerine', 'kale', 'blueberry', 'lavender', 'raspberry', 'gold', 'aquamarine'] as const satisfies UserSettings['theme'][];
export function Theme() {
  const { sync_theme } = useSettings();
  const look = useLook();
  const set = (patch: Partial<Look>) => (sync_theme ? save(patch) : deviceLook.set({ ...look, ...patch }));
  const dark = document.documentElement.dataset.mode === 'dark';
  return (
    <>
      <Group title={t('settings.appearance')}>
        <div role="radiogroup" aria-label={t('settings.appearance')} className="choices">
          {(['light', 'dark', 'system'] as const).map((a) => (
            <label key={a} className="choice"><input type="radio" name="appearance" checked={look.appearance === a} onChange={() => set({ appearance: a })} /><Icon name={({ light: 'sun_max', dark: 'moon', system: 'laptop' } as const)[a]} />{t(`settings.appearance_${a}`)}</label>
          ))}
        </div>
      </Group>
      <Group title={t('settings.color_theme')}>
        <div role="radiogroup" aria-label={t('settings.color_theme')} className="themes">
          {THEMES.map((theme) => (
            <label key={theme} className="theme-card">
              <input type="radio" name="theme" className="sr-only" checked={look.theme === theme} onChange={() => set({ theme })} />
              <span className="theme-preview" data-theme={theme} data-mode={dark ? 'dark' : 'light'} aria-hidden="true">
                <span className="theme-side"><i /><i /><i /></span><span className="theme-main"><b /><i /><i /><em /></span>
              </span>
              <span className="theme-name">{t(`settings.theme_${theme}`)}{look.theme === theme && <Icon name="check" size={18} />}</span>
            </label>
          ))}
        </div>
        <Switch label={t('settings.sync_theme')} hint={t('settings.sync_theme_hint')} checked={sync_theme} onChange={(on) => save({ sync_theme: on, ...(on && look) })} />
      </Group>
    </>
  );
}

export function Sidebar() {
  const { sidebar } = useSettings();
  return (
    <Group text={t('settings.sidebar_text')}>
      {SIDEBAR_PAGES.map((page) => (
        <Switch key={page} label={viewInfo(page).title} checked={!sidebar.hidden.includes(page)}
          onChange={(on) => save({ sidebar: { ...sidebar, hidden: on ? sidebar.hidden.filter((p) => p !== page) : [...sidebar.hidden, page] } })} />
      ))}
      <hr />
      <Switch label={t('settings.show_counts')} checked={sidebar.show_counts} onChange={(show_counts) => save({ sidebar: { ...sidebar, show_counts } })} />
    </Group>
  );
}

const SWIPES: SwipeAction[] = ['complete', 'schedule', 'reminders', 'select', 'delete', 'none'];
export function Navigation() {
  const { nav_bar, swipe } = useSettings();
  const views = useViews();
  useVersion('project', 'filter', 'label');
  const swipes = SWIPES.map((a) => ({ value: a, label: t(`settings.swipe_${a}`) }));
  const free = views.filter((v) => !nav_bar.includes(v.value));
  const name = (v: string) => (viewInfo(v).exists ? viewInfo(v).title : t('shell.tab_missing'));
  return (
    <>
      <Note>{t('settings.navigation_text')}</Note>
      <Group title={t('settings.nav_bar')} text={t('settings.nav_bar_text')}>
        <Sortable items={nav_bar} name={name} onChange={(next) => save({ nav_bar: next })}>{(v) => (
          <span className="nav-item">
            <Icon name={viewInfo(v).icon} /><strong>{name(v)}</strong>
            {v !== 'browse' && nav_bar.length > 3 && <IconButton icon="close" label={t('settings.tab_remove', { name: name(v) })} onClick={() => save({ nav_bar: nav_bar.filter((x) => x !== v) })} />}
          </span>
        )}</Sortable>
        {nav_bar.length < 5 && (
          <Select label={t('settings.tab_add')} value="" options={[{ value: '', label: t('settings.choose') }, ...free]} onChange={(v) => { if (v) save({ nav_bar: nav_bar.toSpliced(nav_bar.at(-1) === 'browse' ? -1 : nav_bar.length, 0, v) }); }} />
        )}
      </Group>
      <Group title={t('settings.swipe')}>
        <div className="set-grid">
          <Select label={t('settings.swipe_right')} value={swipe.right} options={swipes} onChange={(right) => save({ swipe: { ...swipe, right } })} />
          <Select label={t('settings.swipe_left')} value={swipe.left} options={swipes} onChange={(left) => save({ swipe: { ...swipe, left } })} />
        </div>
      </Group>
    </>
  );
}

export function QuickAdd() {
  const { quick_add } = useSettings();
  const set = (patch: Partial<UserSettings['quick_add']>) => save({ quick_add: { ...quick_add, ...patch } });
  return (
    <Group text={t('settings.quick_add_text')}>
      <Sortable items={quick_add.actions} name={(a) => t(`settings.action_${a.id}`)} onChange={(actions) => set({ actions })}>{(a, i) => (
        <Checkbox label={t(`settings.action_${a.id}`)} checked={a.visible} onChange={(visible) => set({ actions: quick_add.actions.with(i, { ...a, visible }) })} />
      )}</Sortable>
      <Switch label={t('settings.quick_add_labels')} checked={quick_add.labels} onChange={(labels) => set({ labels })} />
      <Switch label={t('settings.quick_add_description')} checked={quick_add.description} onChange={(description) => set({ description })} />
    </Group>
  );
}

export function Productivity() {
  const s = useSettings();
  const [reset, busy] = useAction(async () => {
    if (!(await confirm({ title: t('settings.karma_reset_title'), text: t('settings.karma_reset_text'), confirm: t('settings.karma_reset'), danger: true }))) return;
    await api.post('/productivity/reset');
    toast(t('settings.karma_reset_done'));
  });
  return (
    <>
      <Group>
        <Switch label={t('settings.karma')} hint={t('settings.karma_hint')} checked={s.karma_enabled} onChange={(karma_enabled) => save({ karma_enabled })} />
      </Group>
      <Group title={t('settings.goals')} text={t('settings.goals_text')}>
        <div className="set-grid">
          <NumberField label={t('settings.daily_goal')} value={s.daily_goal} max={1000} onSave={(daily_goal) => save({ daily_goal })} />
          <NumberField label={t('settings.weekly_goal')} value={s.weekly_goal} max={10_000} onSave={(weekly_goal) => save({ weekly_goal })} />
        </div>
        <Switch label={t('settings.celebrations')} hint={t('settings.celebrations_hint')} checked={s.celebrations} onChange={(celebrations) => save({ celebrations })} />
      </Group>
      <Group title={t('settings.days_off')} text={t('settings.days_off_text')}>
        <div className="days">
          {DAYS.map((d) => <Checkbox key={d} label={weekday(d)} checked={s.days_off.includes(d)} onChange={(on) => save({ days_off: on ? [...s.days_off, d].sort() : s.days_off.filter((x) => x !== d) })} />)}
        </div>
      </Group>
      <Group title={t('settings.karma_reset')} text={t('settings.karma_reset_text')}>
        <div><Button busy={busy} onClick={() => { void reset(); }}>{t('settings.karma_reset')}</Button></div>
      </Group>
    </>
  );
}
