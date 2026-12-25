import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { addDays, dueInstant, type LocalDate } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { dispatch } from '../../lib/hooks.ts';
import { HOUR, useCalendar } from './context.ts';
import { onDay, type Entry } from './entries.ts';
import { EntryView } from './EntryView.tsx';
import { hour, longDay, time, weekday } from './format.ts';
import { clock, DAY, daysBetween, DEFAULT_LENGTH, durationMinutes, lanes, minuteOf, minutesUntil, part, sideBySide, STEP } from './layout.ts';

const px = (minutes: number) => (minutes / 60) * HOUR;
/** Height of one line of text: shorter blocks are drawn this high and must not cover the next one. */
const MIN_BLOCK = 21;
const LONG_PRESS = 350;

/** Day, three days or week with a time axis. `jump` changes when the view should scroll to the current time again. */
export function TimeGrid({ jump }: { jump: number }) {
  const cal = useCalendar();
  const { days, entries, ctx, target, drag, draft } = cal;
  const today = ctx.now.slice(0, 10);
  const scroller = useRef<HTMLDivElement>(null);
  const has_today = days.includes(today);
  useLayoutEffect(() => {
    const el = scroller.current!;
    const top = el.querySelector<HTMLElement>('.cal-top')!.offsetHeight;
    el.scrollTop = has_today ? px(minuteOf(ctx.now)) - (el.clientHeight - top) / 3 : px(7.5 * 60);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on opening and on request, not every minute
  }, [jump]);

  // ---------- duration with the lower edge ----------
  const [resize, setResize] = useState<{ key: string; end: string } | null>(null);
  const onResize = (entry: Entry) => (e: PointerEvent<HTMLElement>) => {
    if (e.button) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    const { task } = entry;
    const start = dueInstant(task!.due!, ctx.tz);
    let minutes: number | null = null;
    const move = (m: globalThis.PointerEvent) => {
      const column = document.elementsFromPoint(m.clientX, m.clientY).find((x): x is HTMLElement => x instanceof HTMLElement && x.dataset.drop === 'slot');
      if (!column) return;
      const minute = Math.max(0, Math.min(DAY, Math.round(((m.clientY - column.getBoundingClientRect().top) / HOUR) * 60 / STEP) * STEP));
      minutes = minutesUntil(start, column.dataset.date!, minute, ctx.tz);
      const end = `${addDays(column.dataset.date!, minute === DAY ? 1 : 0)}T${clock(minute % DAY)}:00`;
      setResize({ key: entry.key, end: end > entry.start! ? end : `${entry.from}T${clock(minuteOf(entry.start!) + STEP)}:00` });
    };
    const stop = (m: globalThis.PointerEvent) => {
      for (const [type, f] of listeners) el.removeEventListener(type, f);
      setResize(null);
      if (m.type === 'pointerup' && minutes !== null && minutes !== (task!.duration && durationMinutes(task!.duration))) {
        dispatch({ type: 'task_update', args: { id: task!.id, duration: { amount: minutes, unit: 'minute' } } }, { toast: t('calendar.resized') });
      }
    };
    const listeners = [['pointermove', move], ['pointerup', stop], ['pointercancel', stop]] as const;
    el.setPointerCapture(e.pointerId);
    for (const [type, f] of listeners) el.addEventListener(type, f);
  };
  const shown = resize ? entries.map((e) => (e.key === resize.key ? { ...e, end: resize.end, to: resize.end.slice(0, 10) } : e)) : entries;

  const bars = shown.filter((e) => !e.start).map((e) => ({
    entry: e, from: Math.max(0, daysBetween(days[0]!, e.from)), to: Math.min(days.length - 1, daysBetween(days[0]!, e.to)),
  }));
  const rows = lanes(bars);
  const multi = (drag?.ids.length ?? 0) > 1;
  const wide = (d: LocalDate) => target && target.zone !== 'panel' && target.date === d && (target.zone === 'allday' || multi);
  return (
    <div className="cal-scroll" ref={scroller} data-scroll="" style={{ ['--days' as string]: days.length }}>
      <div className="cal-top">
        <div className="cal-days">
          <span />
          {days.map((d) => (
            <div key={d} className={`cal-day-head ${d === today ? 'today' : ''}`} data-drop="allday" data-date={d}>
              {cal.openDay && days.length > 1
                ? <button type="button" aria-label={t('calendar.open_day', { day: longDay(d) })} onClick={() => cal.openDay!(d)}>{weekday(d)} <b>{+d.slice(8)}</b></button>
                : <span aria-label={longDay(d)} role="img">{weekday(d)} <b>{+d.slice(8)}</b></span>}
            </div>
          ))}
        </div>
        <div className="cal-allday" role="group" aria-label={t('calendar.all_day')} style={{ gridTemplateRows: `repeat(${Math.max(0, ...rows.map((r) => r + 1))}, 24px) 12px` }}>
          <span className="cal-axis-label">{t('calendar.all_day')}</span>
          {days.map((d, i) => (
            <div key={d} className={`cal-cell ${wide(d) ? 'target' : ''}`} style={{ gridColumn: i + 2 }} data-drop="allday" data-date={d}
              onClick={(e) => { if (cal.can_add && !cal.dismissing()) cal.create({ date: d, minute: null, length: 0 }, { x: e.clientX, y: e.clientY }); }} />
          ))}
          {bars.map(({ entry, from, to }, i) => (
            <EntryView key={entry.key} entry={entry} look="bar" style={{ gridColumn: `${from + 2} / ${to + 3}`, gridRow: rows[i]! + 1 }} />
          ))}
        </div>
      </div>
      <div className="cal-times" style={{ height: 24 * HOUR }}>
        <div className="cal-axis" aria-hidden="true">
          {Array.from({ length: 23 }, (_, i) => <span key={i} style={{ top: px((i + 1) * 60) }}>{hour(i + 1)}</span>)}
        </div>
        {days.map((d) => <Column key={d} day={d} entries={onDay(shown, d).filter((e) => e.start)} first={days[0]!} onResize={onResize} now={d === today ? minuteOf(ctx.now) : null} highlight={!!wide(d)}>
          {target?.zone === 'slot' && target.date === d && !multi && (
            <div className="cal-ghost" style={{ top: px(target.minute), height: Math.max(MIN_BLOCK, px(Math.min(DAY - target.minute, drag!.entry.start ? durationMinutes(drag!.entry.task!.duration) : drag!.entry.task!.duration?.unit === 'minute' ? drag!.entry.task!.duration.amount : DEFAULT_LENGTH))) }}>
              {time(clock(target.minute))}
            </div>
          )}
          {draft?.date === d && draft.minute !== null && (
            <div className="cal-ghost" style={{ top: px(draft.minute), height: Math.max(MIN_BLOCK, px(draft.length)) }}>{t('calendar.new_task')}, {time(clock(draft.minute))}</div>
          )}
        </Column>)}
      </div>
    </div>
  );
}

function Column({ day, entries, first, now, highlight, onResize, children }: {
  day: LocalDate; entries: Entry[]; first: LocalDate; now: number | null; highlight: boolean; onResize(entry: Entry): (e: PointerEvent<HTMLElement>) => void; children: React.ReactNode;
}) {
  const cal = useCalendar();
  const ref = useRef<HTMLDivElement>(null);
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  const selecting = useRef(false);
  useEffect(() => {
    // Once the long press has started a selection, the finger must not scroll any more. React's listeners are passive.
    const el = ref.current!;
    const hold = (e: TouchEvent) => { if (selecting.current) e.preventDefault(); };
    el.addEventListener('touchmove', hold, { passive: false });
    return () => el.removeEventListener('touchmove', hold);
  }, []);

  /** A click makes 30 minutes; dragging, on touch screens after a long press, chooses the length. */
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.button || !cal.can_add || cal.dismissing()) return;
    const el = e.currentTarget;
    const { clientX, clientY, pointerType, pointerId } = e;
    const minuteAt = (y: number) => Math.max(0, Math.min(DAY, ((y - el.getBoundingClientRect().top) / HOUR) * 60));
    const origin = minuteAt(clientY);
    let chosen: { from: number; to: number } | null = null;
    const select = (y: number) => {
      const [a, b] = [Math.min(origin, minuteAt(y)), Math.max(origin, minuteAt(y))];
      const from = Math.min(DAY - STEP, Math.floor(a / STEP) * STEP);
      chosen = { from, to: Math.max(from + STEP, Math.ceil(b / STEP) * STEP) };
      setRange(chosen);
    };
    const timer = pointerType === 'mouse' ? undefined : setTimeout(() => { selecting.current = true; select(clientY); }, LONG_PRESS);
    if (pointerType === 'mouse') { selecting.current = true; el.setPointerCapture(pointerId); }
    const move = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== pointerId || (!chosen && Math.hypot(m.clientX - clientX, m.clientY - clientY) < 6)) return;
      if (selecting.current) select(m.clientY);
      else stop(m);
    };
    const stop = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== pointerId) return;
      clearTimeout(timer);
      for (const [type, f] of listeners) el.removeEventListener(type, f);
      selecting.current = false;
      setRange(null);
      if (m.type !== 'pointerup') return;
      const from = chosen?.from ?? Math.min(DAY - DEFAULT_LENGTH, Math.floor(origin / DEFAULT_LENGTH) * DEFAULT_LENGTH);
      const { right, top } = el.getBoundingClientRect();
      cal.create({ date: day, minute: from, length: chosen ? chosen.to - from : DEFAULT_LENGTH }, { x: right, y: top + px(from) });
    };
    const listeners = [['pointermove', move], ['pointerup', stop], ['pointercancel', stop]] as const;
    for (const [type, f] of listeners) el.addEventListener(type, f);
  };

  const parts = entries.map((e) => {
    const { from, to } = part(e.start!, e.end!, day)!;
    return { from, to: Math.max(to, from + (MIN_BLOCK / HOUR) * 60) };
  });
  const places = sideBySide(parts);
  return (
    <div ref={ref} className={`cal-column ${highlight ? 'target' : ''} ${now !== null ? 'today' : ''}`} role="group" aria-label={t('calendar.tasks_on', { day: longDay(day), n: entries.length })}
      data-drop="slot" data-date={day} onPointerDown={onPointerDown} onContextMenu={(e) => { if (selecting.current) e.preventDefault(); }}>
      {entries.map((e, i) => {
        const { from, to } = parts[i]!;
        const { column, columns, span } = places[i]!;
        return (
          <EntryView key={e.key} entry={e} look="block" short={to - from < 40} continues={e.from < day && day !== first} onResize={cal.movable(e) && e.to === day ? onResize(e) : undefined}
            style={{ top: px(from), height: px(to - from) - 1, left: `${(column / columns) * 100}%`, width: `calc(${(span / columns) * 100}% - 3px)` }} />
        );
      })}
      {children}
      {range && <div className="cal-ghost" style={{ top: px(range.from), height: px(range.to - range.from) }}>{time(clock(range.from))}–{time(clock(range.to % DAY))}</div>}
      {now !== null && <div className="cal-now" style={{ top: px(now) }} aria-hidden="true" />}
    </div>
  );
}
