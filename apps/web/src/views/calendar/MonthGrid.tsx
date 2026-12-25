import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { LocalDate } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { Popover } from '../../ui/index.ts';
import { useCalendar } from './context.ts';
import { onDay } from './entries.ts';
import { EntryView } from './EntryView.tsx';
import { longDay, weekdays } from './format.ts';
import { daysBetween, lanes } from './layout.ts';
import { useRoving } from './roving.ts';

const HEAD = 28;
const LINE = 24;

export function MonthGrid({ month }: { month: string }) {
  const cal = useCalendar();
  const { days, entries } = cal;
  const ref = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState(0);
  const [more, setMore] = useState<{ day: LocalDate; anchor: HTMLElement } | null>(null);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) => setHeight(e!.contentRect.height));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  const dragging = !!cal.drag;
  useEffect(() => { if (dragging) setMore(null); }, [dragging]); // out of the list
  const weeks = Array.from({ length: days.length / 7 }, (_, i) => days.slice(i * 7, i * 7 + 7));
  const room = Math.max(2, Math.floor((height / weeks.length - HEAD) / LINE));
  return (
    <>
      <div className="cal-weekdays" aria-hidden="true">{weekdays(days[0]!).map((d) => <span key={d}>{d}</span>)}</div>
      <div className="cal-month" ref={ref}>
        {weeks.map((week) => <Week key={week[0]} week={week} month={month} room={room} onMore={(day, anchor) => setMore({ day, anchor })} />)}
      </div>
      {more && <MoreList day={more.day} anchor={more.anchor} entries={onDay(entries, more.day)} onClose={() => setMore(null)} />}
    </>
  );
}

function MoreList({ day, anchor, entries, onClose }: { day: LocalDate; anchor: HTMLElement; entries: ReturnType<typeof onDay>; onClose(): void }) {
  const list = useRoving();
  return (
    <Popover anchor={anchor} onClose={onClose} label={longDay(day)} className="cal-more-list">
      <h3>{longDay(day)}</h3>
      <div {...list}>{entries.map((e) => <EntryView key={e.key} entry={e} look="row" place="more:" />)}</div>
    </Popover>
  );
}

function Week({ week, month, room, onMore }: { week: LocalDate[]; month: string; room: number; onMore(day: LocalDate, anchor: HTMLElement): void }) {
  const cal = useCalendar();
  const { target, ctx, entries, draft } = cal;
  const first = week[0]!;
  // A task that starts late in the evening stays on the day where it starts.
  const bars = entries.map((entry) => ({ entry, from: daysBetween(first, entry.from), to: daysBetween(first, entry.start ? entry.from : entry.to) }))
    .filter((b) => b.from <= 6 && b.to >= 0)
    .map((b) => ({ ...b, from: Math.max(0, b.from), to: Math.min(6, b.to) }))
    .sort((a, b) => b.to - b.from - (a.to - a.from) || 0);
  const rows = lanes(bars);
  const lines = Math.max(...rows, -1) + 1 > room ? room - 1 : room;
  return (
    <div className="cal-week" style={{ gridTemplateRows: `${HEAD}px repeat(${room}, ${LINE}px) 1fr` }}>
      {week.map((d, i) => {
        const n = bars.filter((b) => b.from <= i && b.to >= i).length;
        const hidden = bars.filter((b, k) => b.from <= i && b.to >= i && rows[k]! >= lines).length;
        const number = <b>{+d.slice(8)}</b>;
        return (
          <div key={d} role="group" aria-label={t('calendar.tasks_on', { day: longDay(d), n })} data-drop="day" data-date={d} style={{ gridColumn: i + 1 }}
            className={`cal-cell ${d === ctx.now.slice(0, 10) ? 'today' : ''} ${d.startsWith(month) ? '' : 'outside'} ${(target?.zone === 'day' && target.date === d) || draft?.date === d ? 'target' : ''}`}
            onClick={(e) => { if (e.target === e.currentTarget && cal.can_add && !cal.dismissing()) cal.create({ date: d, minute: null, length: 0 }, { x: e.clientX, y: e.clientY }); }}>
            {cal.openDay ? <button type="button" className="cal-number" aria-label={t('calendar.open_day', { day: longDay(d) })} onClick={() => cal.openDay!(d)}>{number}</button> : <span className="cal-number">{number}</span>}
            {hidden > 0 && <button type="button" className="cal-more" style={{ top: HEAD + lines * LINE }} aria-haspopup="dialog" aria-label={`${t('calendar.more', { n: hidden })}, ${longDay(d)}`} onClick={(e) => onMore(d, e.currentTarget)}>+{hidden}</button>}
          </div>
        );
      })}
      {bars.map(({ entry, from, to }, i) => rows[i]! < lines && (
        <EntryView key={entry.key} entry={entry} look="bar" continues={entry.from < first && first !== cal.days[0]} style={{ gridColumn: `${from + 1} / ${to + 2}`, gridRow: rows[i]! + 2 }} />
      ))}
    </div>
  );
}
