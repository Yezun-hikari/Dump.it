import { useMemo, useState } from 'react';
import { addDays, arrange, dueLocal, upcomingTasks, type FilterEnv, type LocalDate, type Task, type ViewOptions } from '@dumpit/shared';
import { t, type MessageKey } from '../../i18n/index.ts';
import { useList } from '../../lib/hooks.ts';
import { viewInfo } from '../../lib/views.ts';
import { plainText } from '../../lib/native-sync.ts';
import { IconButton, Select } from '../../ui/index.ts';
import { useCalendar } from './context.ts';
import type { Entry } from './entries.ts';
import { EntryView } from './EntryView.tsx';
import { shortDay } from './format.ts';
import { useRoving } from './roving.ts';

const entryOf = (task: Task, color: string | null, tz: string, today: LocalDate): Entry => {
  const due = task.due && dueLocal(task.due, tz);
  const date = due?.date ?? task.deadline?.date ?? today;
  return { key: task.id, kind: 'task', title: plainText(task.content), color, task, from: date, to: date, start: null, end: null };
};

/** Tasks beside the calendar, to be dragged into it. */
function Panel({ title, hint, empty, groups, color, drop, children, onClose }: {
  title: string; hint: string; empty: string; groups: { title?: MessageKey; tasks: Task[] }[]; color(task: Task): string | null; drop?: boolean; children?: React.ReactNode; onClose(): void;
}) {
  const { ctx, target } = useCalendar();
  const list = useRoving();
  const today = ctx.now.slice(0, 10);
  return (
    <aside className={`cal-panel ${target?.zone === 'panel' ? 'target' : ''}`} aria-label={title} data-drop={drop ? 'panel' : undefined}>
      <header><h2>{title}</h2><IconButton icon="close" size={18} label={t('calendar.panel_close')} onClick={onClose} /></header>
      <p className="hint">{hint}</p>
      {children}
      <div className="cal-panel-list" {...list}>
        {groups.every((g) => !g.tasks.length) && <p className="cal-panel-empty">{empty}</p>}
        {groups.map((g, i) => g.tasks.length > 0 && (
          <section key={i} aria-label={g.title && t(g.title)}>
            {g.title && <h3>{t(g.title)}</h3>}
            {g.tasks.map((x) => (
              <div key={x.id} className="cal-panel-row">
                <EntryView entry={entryOf(x, color(x), ctx.tz, today)} look="row" place="panel:" />
                {g.title && <small>{shortDay(entryOf(x, null, ctx.tz, today).from)}</small>}
              </div>
            ))}
          </section>
        ))}
      </div>
    </aside>
  );
}

type Common = { color(task: Task): string | null; onClose(): void };
/** Projects: tasks without a date. Dropping one here removes its date. */
export function NoDatePanel({ tasks, ...rest }: Common & { tasks: Task[] }) {
  return <Panel title={t('calendar.no_date')} hint={t('calendar.no_date_hint')} empty={t('calendar.no_date_empty')} groups={[{ tasks: tasks.filter((x) => !x.due) }]} drop {...rest} />;
}

/** Today and Upcoming: what is overdue, planned on the visible days, or has a deadline within a week but no date. */
export function PlanPanel({ options, env, ...rest }: Common & { options: ViewOptions; env: FilterEnv }) {
  const { days, ctx } = useCalendar();
  const tasks = useList('task', { checked: false });
  const [only, setOnly] = useState('');
  const today = ctx.now.slice(0, 10);
  const all = useMemo(() => arrange(upcomingTasks(tasks, env), { ...options, group_by: 'none', sort_by: 'smart' }, env).flatMap((g) => g.tasks), [tasks, env, options]);
  const choices = [...new Set(all.map((x) => `project:${x.project_id}`)), ...new Set(all.flatMap((x) => x.labels.map((l) => `label:${l}`)))];
  const filter = choices.includes(only) ? only : '';
  const groups = { overdue: [] as Task[], plan_all_day: [] as Task[], plan_timed: [] as Task[], plan_deadline: [] as Task[] };
  for (const x of all) {
    if (filter && filter !== `project:${x.project_id}` && !x.labels.some((l) => filter === `label:${l}`)) continue;
    if (!x.due) { if (x.deadline!.date <= addDays(today, 7)) groups.plan_deadline.push(x); continue; }
    const { date, time } = dueLocal(x.due, ctx.tz);
    if (date < today) groups.overdue.push(x);
    else if (days.includes(date)) groups[time ? 'plan_timed' : 'plan_all_day'].push(x);
  }
  return (
    <Panel title={t('calendar.plan')} hint={t('calendar.plan_hint')} empty={t('calendar.plan_empty')} {...rest}
      groups={(['overdue', 'plan_all_day', 'plan_timed', 'plan_deadline'] as const).map((key) => ({ title: `calendar.${key}` as const, tasks: groups[key] }))}>
      <Select label={t('calendar.plan_filter')} hideLabel value={filter} onChange={setOnly}
        options={[{ value: '', label: t('calendar.plan_all') }, ...choices.map((value) => ({ value, label: `${value.startsWith('label:') ? '@' : '#'}${viewInfo(value).title}` }))]} />
    </Panel>
  );
}
