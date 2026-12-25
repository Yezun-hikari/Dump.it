import { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, addMonths, isoWeekday, type LocalDate, type Task } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { useFilterEnv, useList, useSettings } from '../lib/hooks.ts';
import { useShortcut } from '../lib/shortcuts.ts';
import { countOpen, tasksOf } from '../lib/views.ts';
import { ViewHeader } from '../shell/ViewHeader.tsx';
import { Button, IconButton, Popover } from '../ui/index.ts';
import type { PageProps } from './index.tsx';
import { useCompleted } from './calendar/data.ts';
import { formatDay, longDay, MonthCalendar } from './task/Calendar.tsx';
import type { Jump } from './tasks/area.ts';
import { DisplayMenu } from './tasks/DisplayMenu.tsx';
import { completedRows } from './tasks/model.ts';
import { useViewOptions } from './tasks/options.ts';
import { ViewBody } from './tasks/ViewBody.tsx';

const NONE: Task[] = [];

/** The day at the top of the list, or at the left of the board. */
function useCurrentDay(today: LocalDate, enabled: boolean, board: boolean): LocalDate {
  const [day, setDay] = useState(today);
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      const line = board ? document.querySelector('.board')?.getBoundingClientRect().left : document.querySelector('.view-header')?.getBoundingClientRect().bottom;
      const heads = [...document.querySelectorAll<HTMLElement>('#main .block-head.head-day')];
      if (line === undefined || !heads.length) return;
      const at = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return board ? r.left : r.top; };
      const passed = heads.findLast((el) => at(el) <= line + 24);
      const date = (el: HTMLElement) => el.dataset.block!.split(':')[1]!;
      // Inside a long day its heading is not rendered any more, only the next one is.
      const now = passed ? date(passed) : addDays(date(heads[0]!), -1);
      setDay(now < today ? today : now);
    };
    const later = () => { frame ||= requestAnimationFrame(read); };
    later();
    document.addEventListener('scroll', later, { capture: true, passive: true });
    // After a jump the headings at the new place are rendered later than the last scroll event.
    const rendered = new MutationObserver(later);
    rendered.observe(document.getElementById('main')!, { childList: true, subtree: true });
    return () => { cancelAnimationFrame(frame); rendered.disconnect(); document.removeEventListener('scroll', later, { capture: true }); };
  }, [today, enabled, board]);
  return day < today ? today : day;
}

function WeekStrip({ day, today, busy, go }: { day: LocalDate; today: LocalDate; busy: Set<LocalDate>; go(day: LocalDate): void }) {
  const { week_start } = useSettings();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const last = addMonths(today, 24);
  const move = (n: number) => { const next = addDays(day, n); go(next < today ? today : next > last ? last : next); };
  useShortcut('calendar_today', () => go(today));
  useShortcut('calendar_next', () => move(7));
  useShortcut('calendar_previous', () => move(-7));
  const first = addDays(day, -((isoWeekday(day) - week_start + 7) % 7));
  return (
    <div className="week-strip">
      <div className="week-bar">
        <Button variant="ghost" aria-haspopup="dialog" aria-label={`${t('tasks.pick_day')}: ${formatDay(day, { month: 'long', year: 'numeric' })}`} onClick={(e) => setAnchor(anchor ? null : e.currentTarget)}>{formatDay(day, { month: 'long', year: 'numeric' })}</Button>
        <IconButton icon="chevron_left" label={t('tasks.week_previous')} shortcut="calendar_previous" disabled={day === today} onClick={() => move(-7)} />
        <Button onClick={() => go(today)}>{t('tasks.today')}</Button>
        <IconButton icon="chevron_right" label={t('tasks.week_next')} shortcut="calendar_next" onClick={() => move(7)} />
      </div>
      <div className="week-days" role="group" aria-label={t('tasks.week_days')}>
        {Array.from({ length: 7 }, (_, i) => addDays(first, i)).map((d) => (
          <button key={d} type="button" disabled={d < today || d > last} aria-label={longDay(d)} aria-current={d === day ? 'date' : undefined} className={`${d === today ? 'is-today' : ''} ${busy.has(d) ? 'busy' : ''}`} onClick={() => go(d)}>
            <span>{formatDay(d, { weekday: 'short' })}</span><b>{Number(d.slice(8))}</b>
          </button>
        ))}
      </div>
      {anchor && <Popover anchor={anchor} label={t('tasks.pick_day')} onClose={() => setAnchor(null)}><MonthCalendar value={day} onChange={(d) => { setAnchor(null); go(d < today ? today : d > last ? last : d); }} /></Popover>}
    </div>
  );
}

/** Today and Upcoming. */
export default function DayView({ route }: PageProps) {
  const view = route.name;
  const single = view === 'today';
  const env = useFilterEnv();
  const today = env.ctx.now.slice(0, 10);
  const all = useList('task', { checked: false });
  const { options, changed } = useViewOptions(view);
  const { layout } = options;
  const calendar = layout === 'calendar';
  const tasks = useMemo(() => tasksOf(view, all, env), [view, all, env]);
  const lists = useMemo(() => [{ title: '', tasks }], [tasks]);
  const context = useMemo(() => ({ view }), [view]);
  const { done, occurrences } = useCompleted(options.show_completed && !calendar, context, today, today, NONE);
  const completed = useMemo(() => completedRows(done, occurrences), [done, occurrences]);
  const strip = !single && !calendar && options.group_by === 'none';
  const day = useCurrentDay(today, strip, layout === 'board');
  const jump = useRef<Jump['current']>(null);
  const busy = useMemo(() => new Set(tasks.flatMap((x) => x.due?.date.slice(0, 10) ?? x.deadline?.date ?? [])), [tasks]);
  const n = countOpen(tasks);
  return (
    <>
      <ViewHeader title={t(single ? 'views.today' : 'views.upcoming')} actions={<DisplayMenu options={options} context={context} changed={changed} />}>
        {single && <p className="view-note">{longDay(today)}{n > 0 && ` · ${t('shell.open_tasks', { n })}`}</p>}
        {strip && <WeekStrip day={day} today={today} busy={busy} go={(d) => jump.current?.(`0:${d}`)} />}
      </ViewHeader>
      <ViewBody key={view} lists={lists} options={options} context={context} completed={completed} jump={jump}
        empty={{ icon: 'today', title: t('tasks.empty_today'), text: t('tasks.empty_today_text') }} />
    </>
  );
}
