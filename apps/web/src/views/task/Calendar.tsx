import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { addDays, addMonths, dueLocal, isoWeekday } from '@dumpit/shared';
import { getLang, t } from '../../i18n/index.ts';
import { useList, useNow, useSettings } from '../../lib/hooks.ts';
import { getClient } from '../../lib/session.ts';
import { IconButton } from '../../ui/index.ts';

export const formatDay = (date: string, options: Intl.DateTimeFormatOptions) => {
  const { date_format } = getClient().store.get('user_settings', getClient().user_id) ?? {};
  const locale = getLang() === 'de' ? 'de-DE' : date_format === 'MDY' ? 'en-US' : 'en-GB';
  return new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }).format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
};
export const longDay = (date: string) => formatDay(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

/** One month as a grid. The bar below a day shows how much is planned, measured by the daily goal. */
export function MonthCalendar({ value, onChange }: { value: string | null; onChange(date: string): void }) {
  const ctx = useNow();
  const { week_start, daily_goal } = useSettings();
  const { user_id } = getClient();
  const today = ctx.now.slice(0, 10);
  const [cursor, setCursor] = useState(value ?? today);
  useEffect(() => { if (value) setCursor(value); }, [value]);
  const grid = useRef<HTMLDivElement>(null);
  const focus = useRef(false);
  useEffect(() => {
    if (focus.current) grid.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
    focus.current = false;
  }, [cursor]);

  const tasks = useList('task', { checked: false });
  const load = useMemo(() => {
    const days = new Map<string, number>();
    for (const x of tasks) {
      if (!x.due || (x.assignee_id && x.assignee_id !== user_id)) continue;
      const { date } = dueLocal(x.due, ctx.tz);
      days.set(date, (days.get(date) ?? 0) + 1);
    }
    return days;
  }, [tasks, ctx.tz, user_id]);

  const month = cursor.slice(0, 7);
  const first = addDays(`${month}-01`, -((isoWeekday(`${month}-01`) - week_start + 7) % 7));
  const weeks = Array.from({ length: 6 }, (_, w) => Array.from({ length: 7 }, (_, d) => addDays(first, w * 7 + d))).filter((w) => w.some((d) => d.startsWith(month)));
  const onKeyDown = (e: KeyboardEvent) => {
    const next = {
      ArrowLeft: () => addDays(cursor, -1), ArrowRight: () => addDays(cursor, 1), ArrowUp: () => addDays(cursor, -7), ArrowDown: () => addDays(cursor, 7),
      PageUp: () => addMonths(cursor, -1), PageDown: () => addMonths(cursor, 1),
      Home: () => addDays(cursor, -((isoWeekday(cursor) - week_start + 7) % 7)), End: () => addDays(cursor, 6 - ((isoWeekday(cursor) - week_start + 7) % 7)),
    }[e.key];
    if (!next) return;
    e.preventDefault();
    focus.current = true;
    setCursor(next());
  };
  return (
    <div className="month">
      <div className="month-head">
        <strong aria-live="polite">{formatDay(cursor, { month: 'long', year: 'numeric' })}</strong>
        <IconButton icon="chevron_left" size={18} label={t('quickadd.month_previous')} onClick={() => setCursor(addMonths(`${month}-01`, -1))} />
        <IconButton icon="today" size={18} label={t('quickadd.month_today')} onClick={() => setCursor(today)} />
        <IconButton icon="chevron_right" size={18} label={t('quickadd.month_next')} onClick={() => setCursor(addMonths(`${month}-01`, 1))} />
      </div>
      <div ref={grid} role="grid" aria-label={t('quickadd.calendar')} className="month-grid" onKeyDown={onKeyDown}>
        <div role="row">{weeks[0]!.map((d) => <span key={d} role="columnheader" aria-label={formatDay(d, { weekday: 'long' })}>{formatDay(d, { weekday: 'short' }).slice(0, 2)}</span>)}</div>
        {weeks.map((w) => (
          <div key={w[0]} role="row">
            {w.map((d) => {
              const n = load.get(d) ?? 0;
              return (
                <span key={d} role="gridcell" aria-selected={d === value}>
                  <button type="button" tabIndex={d === cursor ? 0 : -1} aria-label={n ? t('quickadd.day_load', { n, day: longDay(d) }) : longDay(d)} aria-current={d === today ? 'date' : undefined}
                    className={d.startsWith(month) ? '' : 'outside'} onClick={() => onChange(d)}>
                    {+d.slice(8)}
                    {n > 0 && <i style={{ width: `${Math.min(1, n / (daily_goal || 5)) * 60}%` }} />}
                  </button>
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
