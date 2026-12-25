import { useState } from 'react';
import { addDays, LEVELS, OVERDUE_DAYS, POINTS, type KarmaReason, type LocalDate } from '@dumpit/shared';
import { getLang, t } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { useAction, useSettings, useSyncStatus, useUser } from '../lib/hooks.ts';
import { setQuery } from '../lib/router.ts';
import { toast } from '../lib/toast.ts';
import { ViewHeader } from '../shell/ViewHeader.tsx';
import { Avatar, Button, confirm, Icon, IconButton, Tabs } from '../ui/index.ts';
import { GoalBars, KarmaLine, REASON_ICONS } from './productivity/Charts.tsx';
import type { Bar, ProductivityData } from './productivity/data.ts';
import { dateLocale, Loaded, Note, useRemote, when } from './settings/parts.tsx';
import '../styles/settings.css';
import '../styles/productivity.css';

/** For dates without a time zone. */
const day = (date: LocalDate, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(dateLocale(), { ...options, timeZone: 'UTC' }).format(new Date(date));
const dayLabel = (b: Bar) => day(b.from, { weekday: 'short', day: 'numeric' });
const weekLabel = (b: Bar) => new Intl.DateTimeFormat(dateLocale(), { day: 'numeric', month: 'short', timeZone: 'UTC' }).formatRange(new Date(b.from), new Date(b.to));

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return <div className="tile"><dt>{label}</dt><dd>{value}{note && <small>{note}</small>}</dd></div>;
}
function Goal({ kind, data, reload }: { kind: 'daily' | 'weekly'; data: ProductivityData['daily']; reload(): Promise<void> }) {
  const { goal, done, bars, repairable, streaks: { current, last, longest } } = data;
  const [repair, repairing] = useAction(async () => {
    const text = t('productivity.repair_text', { streak: t(unit, { n: last.count }), date: day(kind === 'weekly' ? addDays(last.end!, 6) : last.end!, { dateStyle: 'medium' }) });
    if (!(await confirm({ title: t('productivity.repair_title'), text, confirm: t('productivity.repair') }))) return;
    await api.post('/productivity/repair-streak', { kind: kind === 'daily' ? 'day' : 'week' });
    await reload();
    toast(t('productivity.repair_done'));
  });
  const unit = kind === 'daily' ? 'productivity.n_days' : 'productivity.n_weeks';
  const note = !goal ? t('productivity.goal_off') : done >= goal ? t('productivity.goal_reached') : t('productivity.goal_left', { n: goal - done });
  return (
    <>
      <dl className="tiles">
        <Tile label={t(kind === 'daily' ? 'productivity.today' : 'productivity.this_week')} value={goal ? `${done} / ${goal}` : String(done)} note={note} />
        <Tile label={t('productivity.streak')} value={t(unit, { n: current.count })} note={current.start ? t('productivity.since', { date: day(current.start, { dateStyle: 'medium' }) }) : undefined} />
        <Tile label={t('productivity.longest')} value={t(unit, { n: longest.count })} note={longest.start && longest.end ? `${day(longest.start, { dateStyle: 'medium' })} – ${day(kind === 'weekly' ? addDays(longest.end, 6) : longest.end, { dateStyle: 'medium' })}` : undefined} />
      </dl>
      {repairable && goal > 0 && <Button busy={repairing} onClick={() => { void repair(); }}>{t('productivity.repair')}</Button>}
      <GoalBars title={t(kind === 'daily' ? 'productivity.last_days' : 'productivity.last_weeks')} bars={bars} goal={goal} label={kind === 'daily' ? dayLabel : weekLabel} />
    </>
  );
}

function Karma({ karma }: { karma: ProductivityData['karma'] }) {
  const { points, level, level_min, level_next, trend, graph } = karma;
  const n = (x: number) => x.toLocaleString(getLang(), { maximumFractionDigits: 0 });
  return (
    <>
      <div className="karma-level">
        <span className="notification-icon"><Icon name="trophy" size={28} /></span>
        <div>
          <h2>{t(`productivity.level_${level}`)}</h2>
          <p>{t('productivity.points', { n: Math.floor(points) })} · {t(`productivity.trend_${trend}`)}</p>
          {level_next !== null && (
            <>
              <progress max={level_next - level_min} value={points - level_min} aria-label={t('productivity.level_progress')} />
              <small>{t('productivity.level_next', { points: n(Math.ceil(level_next - points)), level: t(`productivity.level_${LEVELS.find((l) => l.min === level_next)!.key}`) })}</small>
            </>
          )}
        </div>
      </div>
      <KarmaLine title={t('productivity.karma_trend')} days={graph} label={(d) => day(d, { weekday: 'short' })} />
      <details className="chart-table">
        <summary>{t('productivity.how')}</summary>
        <p>{t('productivity.how_text', { days: OVERDUE_DAYS })}</p>
        <div className="karma-tables">
          <table>
            <thead><tr><th scope="col">{t('productivity.event')}</th><th scope="col">{t('productivity.points_title')}</th><th scope="col">{t('productivity.per_day')}</th></tr></thead>
            <tbody>{(Object.keys(POINTS) as KarmaReason[]).map((r) => <tr key={r}><th scope="row"><Icon name={REASON_ICONS[r]} size={14} /> {t(`productivity.reason_${r}`)}</th><td>{POINTS[r].points > 0 && '+'}{POINTS[r].points}</td><td>{Number.isFinite(POINTS[r].per_day) ? POINTS[r].per_day : t('productivity.unlimited')}</td></tr>)}</tbody>
          </table>
          <table>
            <thead><tr><th scope="col">{t('productivity.level')}</th><th scope="col">{t('productivity.from_points')}</th></tr></thead>
            <tbody>{LEVELS.map((l) => <tr key={l.key} aria-current={l.key === level || undefined}><th scope="row">{t(`productivity.level_${l.key}`)}</th><td>{n(l.min)}</td></tr>)}</tbody>
          </table>
        </div>
      </details>
    </>
  );
}

const TABS = ['daily', 'weekly', 'karma'] as const;
export default function Productivity() {
  const user = useUser();
  const { karma_enabled } = useSettings();
  const data = useRemote<ProductivityData>('/productivity', useSyncStatus().last_sync);
  const [chosen, setTab] = useState<(typeof TABS)[number]>('daily');
  const tab = chosen === 'karma' && !karma_enabled ? 'daily' : chosen;
  const settings = () => setQuery({ settings: 'productivity' });
  return (
    <>
      <ViewHeader title={t('views.productivity')} actions={<IconButton icon="settings" label={t('productivity.settings')} onClick={settings} />} />
      <div className="page">
        <Loaded from={data}>{(d) => (
          <>
            <div className="karma-person">
              <Avatar user={user} size={48} />
              <div>
                <strong>{user.name}</strong>
                <p><a href="#/reporting?preset=my_completed">{t('productivity.completed_total', { n: d.completed_total })}</a> · {t('productivity.joined', { date: when(d.joined_at, { dateStyle: 'medium' }) })}</p>
              </div>
            </div>
            {!karma_enabled && <Note>{t('productivity.karma_off')}</Note>}
            {karma_enabled && d.paused && <Note>{t('productivity.karma_paused')}</Note>}
            <Tabs label={t('views.productivity')} value={tab} onChange={(id) => setTab(id)}
              tabs={TABS.filter((id) => id !== 'karma' || karma_enabled).map((id) => ({ id, label: t(`productivity.${id}`) }))}>
              {tab === 'karma' ? <Karma karma={d.karma} /> : <><Goal key={tab} kind={tab} data={d[tab]} reload={data.reload} /><Button icon="edit" onClick={settings}>{t('productivity.edit_goals')}</Button></>}
            </Tabs>
          </>
        )}</Loaded>
      </div>
    </>
  );
}
