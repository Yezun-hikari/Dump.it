import { useRef, useState } from 'react';
import { addDays, addMonths, dueLocal, findDates, formatDue, isoWeekday, nextOccurrence, parseDate, toLocal, type Deadline, type Due, type NowContext } from '@dumpit/shared';
import { getLang, t } from '../../i18n/index.ts';
import { useNow, useSettings } from '../../lib/hooks.ts';
import { Button, Dialog, Field, Icon, IconButton, Input, Popover, Select, type IconName } from '../../ui/index.ts';
import { formatDay, MonthCalendar } from './Calendar.tsx';
import { dateShortcuts, localTime, makeDue, onDate, repeatText, startRule, type Repeat, type RepeatUnit } from './logic.ts';
import type { DateValue, PickerProps } from './types.ts';
import '../../styles/task.css';

export function durationText({ amount, unit }: { amount: number; unit: 'minute' | 'day' }): string {
  if (unit === 'day') return t('quickadd.days', { n: amount });
  const [h, m] = [Math.floor(amount / 60), amount % 60];
  return [h && t('quickadd.hours', { n: h }), (m || !h) && t('quickadd.minutes', { n: m })].filter(Boolean).join(' ');
}
const isNoDate = (text: string, ctx: NowContext) => findDates(text, getLang(), ctx).some((d) => !d.due && !d.duration && d.start === 0 && d.end === text.length);

function Shortcuts({ items, onPick }: { items: { label: string; icon: IconName; date: string | null }[]; onPick(date: string | null): void }) {
  return (
    <div className="date-shortcuts">
      {items.map((x) => (
        <button key={x.label} type="button" className="menu-item" onClick={() => onPick(x.date)}>
          <Icon name={x.icon} size={18} /><span>{x.label}</span>
          {x.date && <small>{formatDay(x.date, { weekday: 'short', day: 'numeric', month: 'short' })}</small>}
        </button>
      ))}
    </div>
  );
}

const DURATIONS = [15, 30, 45, 60, 75, 90, 120, 150, 180, 240, 300, 360, 480, 720, 1440];

/**
 * Date, time, duration, time zone and repetition. Picking a day keeps time and rule; time, duration and repetition can be
 * changed one after the other, so the popover stays open for them.
 */
export function DatePopover({ anchor, value, onChange, onClose }: PickerProps<DateValue>) {
  const lang = getLang();
  const ctx = useNow();
  const { time_format, timezone } = useSettings();
  const [current, setCurrent] = useState(value);
  const [text, setText] = useState(value.due?.is_recurring ? value.due.string : '');
  const [custom, setCustom] = useState(false);
  const { due, duration } = current;
  const time = localTime(due, ctx.tz);
  const timeField = useRef<HTMLInputElement>(null);
  const change = (next: Partial<DateValue>) => { const all = { ...current, ...next }; setCurrent(all); onChange(all); return all; };
  const pick = (next: Partial<DateValue>) => { change(next); onClose(); };

  const today = ctx.now.slice(0, 10);
  const setTime = (next: string | null) => {
    if (next === time) return;
    const base = due ? dueLocal(due, due.timezone ?? ctx.tz).date : next && next <= ctx.now.slice(11, 16) ? addDays(today, 1) : today;
    if (due || next) change({ due: makeDue(base, next, due?.timezone ?? null, lang, due) });
  };
  // Only a finished time counts; while typing the field already has valid values in between.
  const commitTime = () => { const v = timeField.current?.value; if (v) setTime(v); };
  const close = () => {
    commitTime();
    onClose();
    // The dialog for custom rules has replaced the element that would get the focus back.
    setTimeout(() => { if (document.activeElement === document.body && anchor instanceof HTMLElement) anchor.focus(); });
  };

  const typed = text.trim();
  // "fri 3pm for 2h" are two finds; together they have to cover everything.
  const finds = typed ? findDates(typed, lang, ctx) : [];
  const covered = finds.reduceRight((rest, d) => rest.slice(0, d.start) + rest.slice(d.end), typed).trim() === '';
  const found = covered && finds.length ? { due: finds.find((d) => d.due)?.due, duration: finds.find((d) => d.duration)?.duration } : undefined;
  const parsed = typed ? found?.due ?? parseDate(typed, lang, ctx) : null;
  const none = !!typed && !parsed && isNoDate(typed, ctx);
  const onlyDuration = !parsed && found?.duration;
  const preview = parsed ? describe(parsed, found?.duration ?? null) : none ? t('quickadd.no_date') : onlyDuration ? durationText(onlyDuration) : null;
  const apply = () => {
    if (parsed) pick({ due: parsed, ...(found?.duration && { duration: found.duration }) });
    else if (none) pick({ due: null });
    else if (onlyDuration) pick({ duration: onlyDuration });
  };
  function describe(d: Due, dur: DateValue['duration']) {
    return [formatDue(d, lang, ctx, time_format), dur && durationText(dur), d.is_recurring && d.string].filter(Boolean).join(' · ');
  }

  const s = dateShortcuts(ctx);
  const start = due ? dueLocal(due, due.timezone ?? ctx.tz).date : today;
  const from = start < today ? today : start;
  const plain = (r: Partial<Repeat>) => repeatText({ n: 1, unit: 'day', weekdays: [], from_completion: false, until: null, ...r }, lang, time);
  const presets = [
    plain({}), plain({ unit: 'week', weekdays: [isoWeekday(from)] }), plain({ unit: 'workday' }), plain({ unit: 'month' }), plain({ unit: 'year' }),
  ];
  const setRule = (rule: string) => { const next = startRule(rule, from, due?.timezone ?? null, lang, ctx); if (next) change({ due: next }); };
  const rule = due?.is_recurring ? due.string : '';

  // Instead of the popover, which would lie above the dialog and close with a click into it.
  if (custom) return <RepeatDialog from={from} time={time} onClose={() => setCustom(false)} onSave={(r) => { setRule(r); setCustom(false); }} />;
  return (
    <Popover anchor={anchor} label={t('quickadd.date')} className="date-popover" onClose={close}>
      <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); apply(); }}>
        <Input label={t('quickadd.date_text')} hideLabel placeholder={t('quickadd.date_placeholder')} value={text} maxLength={150} autoComplete="off" enterKeyHint="done" data-autofocus onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} />
        <div role="status">
          {typed && text !== rule && (preview
            ? <button type="submit" className="menu-item date-preview"><Icon name="check" size={18} /><span>{preview}</span></button>
            : <p className="hint">{t('quickadd.date_unknown')}</p>)}
        </div>
      </form>
      <Shortcuts onPick={(date) => pick({ due: date ? onDate(due, date, lang, ctx.tz) : null })} items={[
        { label: t('quickadd.today'), icon: 'today', date: s.today }, { label: t('quickadd.tomorrow'), icon: 'sun_max', date: s.tomorrow },
        { label: t('quickadd.weekend'), icon: 'sofa', date: s.weekend }, { label: t('quickadd.next_week'), icon: 'upcoming', date: s.next_week },
        ...(due ? [{ label: t('quickadd.no_date'), icon: 'close' as const, date: null }] : []),
      ]} />
      <MonthCalendar value={due && dueLocal(due, due.timezone ?? ctx.tz).date} onChange={(d) => pick({ due: onDate(due, d, lang, ctx.tz) })} />
      <div className="date-fields">
        <Field label={t('quickadd.time')}>{(p) => (
          <div className="input-group">
            <input key={time} ref={timeField} type="time" className="input" {...p} defaultValue={time ?? ''} onBlur={commitTime} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); close(); } }} />
            {time && <IconButton icon="close" size={16} label={t('quickadd.time_clear')} onClick={() => { timeField.current!.value = ''; setTime(null); }} />}
          </div>
        )}</Field>
        <Select label={t('quickadd.duration')} value={duration ? `${duration.amount} ${duration.unit}` : ''}
          options={[{ value: '', label: t('quickadd.no_duration') },
            ...[...DURATIONS.map((amount) => ({ amount, unit: 'minute' as const })), ...(duration && !(duration.unit === 'minute' && DURATIONS.includes(duration.amount)) ? [duration] : [])]
              .map((d) => ({ value: `${d.amount} ${d.unit}`, label: durationText(d) }))]}
          onChange={(v) => { const [amount, unit] = v.split(' '); change({ duration: v ? { amount: +amount!, unit: unit as 'minute' | 'day' } : null }); }} />
        {time && (
          <Select label={t('quickadd.zone')} value={due!.timezone ?? ''}
            options={[{ value: '', label: t('quickadd.zone_floating') }, ...[...new Set([timezone, ...(due!.timezone ? [due!.timezone] : [])])].map((z) => ({ value: z, label: t('quickadd.zone_fixed', { zone: z.replaceAll('_', ' ') }) }))]}
            onChange={(z) => {
              // The moment stays the same, only the way it is stored changes.
              const local = toLocal(due!.timezone ? due!.date : new Date(`${due!.date}Z`).toISOString(), due!.timezone ? z || ctx.tz : 'UTC');
              change({ due: makeDue(local.slice(0, 10), local.slice(11, 16), z || null, lang, due) });
            }} />
        )}
        <Select label={t('quickadd.repeat')} value={rule}
          options={[{ value: '', label: t('quickadd.repeat_none') }, ...[...new Set([...presets, ...(rule ? [rule] : [])])].map((r) => ({ value: r, label: r })), { value: 'custom', label: t('quickadd.repeat_custom') }]}
          onChange={(v) => {
            if (v === 'custom') setCustom(true);
            else if (v) setRule(v);
            else if (due) change({ due: makeDue(start, time, due.timezone, lang) });
          }} />
      </div>
    </Popover>
  );
}

const REPEAT_UNITS: RepeatUnit[] = ['day', 'workday', 'week', 'month', 'year'];
function RepeatDialog({ from, time, onSave, onClose }: { from: string; time: string | null; onSave(rule: string): void; onClose(): void }) {
  const lang = getLang();
  const ctx = useNow();
  const { time_format, week_start } = useSettings();
  const [r, setR] = useState<Repeat>({ n: 1, unit: 'week', weekdays: [isoWeekday(from)], from_completion: false, until: null });
  const set = (patch: Partial<Repeat>) => setR({ ...r, ...patch });
  const n = Math.min(999, Math.max(1, Math.round(r.n) || 1));
  const rule = repeatText({ ...r, n }, lang, time);
  const dates: Due[] = [];
  for (let d = startRule(rule, from, null, lang, ctx); d && dates.length < 3; d = nextOccurrence(d, ctx, d.date)) dates.push(d);
  const week = Array.from({ length: 7 }, (_, i) => ((week_start - 1 + i) % 7) + 1);
  return (
    <Dialog title={t('quickadd.repeat_title')} size="s" onClose={onClose} onSubmit={() => { if (dates.length) onSave(rule); }}
      footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" disabled={!dates.length}>{t('common.save')}</Button></>}>
      <Select label={t('quickadd.repeat_base')} value={r.from_completion ? 'completion' : 'scheduled'} onChange={(v) => set({ from_completion: v === 'completion' })}
        options={[{ value: 'scheduled', label: t('quickadd.base_scheduled') }, { value: 'completion', label: t('quickadd.base_completion') }]} />
      <div className="field-row">
        <Input label={t('quickadd.repeat_every')} type="number" inputMode="numeric" min={1} max={999} value={r.n || ''} onChange={(e) => set({ n: e.target.valueAsNumber || 0 })} />
        <Select label={t('quickadd.repeat_unit')} value={r.unit} onChange={(unit) => set({ unit })} options={REPEAT_UNITS.map((u) => ({ value: u, label: t(`quickadd.unit_${u}`, { n }) }))} />
      </div>
      {r.unit === 'week' && n === 1 && (
        <fieldset className="weekdays"><legend>{t('quickadd.repeat_on')}</legend>
          {week.map((d) => {
            const day = addDays('2024-01-01', d - 1); // a Monday
            const on = r.weekdays.includes(d);
            return <button key={d} type="button" aria-pressed={on} aria-label={formatDay(day, { weekday: 'long' })} onClick={() => set({ weekdays: on ? r.weekdays.filter((x) => x !== d) : [...r.weekdays, d] })}>{formatDay(day, { weekday: 'short' }).slice(0, 2)}</button>;
          })}
        </fieldset>
      )}
      <div className="field-row">
        <Select label={t('quickadd.repeat_end')} value={r.until ? 'date' : 'never'} onChange={(v) => set({ until: v === 'date' ? addMonths(from, 3) : null })}
          options={[{ value: 'never', label: t('quickadd.end_never') }, { value: 'date', label: t('quickadd.end_date') }]} />
        {r.until && <Input label={t('quickadd.end_on')} type="date" min={from} value={r.until} required onChange={(e) => { if (e.target.value) set({ until: e.target.value }); }} />}
      </div>
      <p className="note" role="status">
        <strong>{rule}</strong><br />
        {dates.length ? t('quickadd.repeat_next', { dates: dates.map((d) => formatDue(d, lang, ctx, time_format)).join(', ') }) : t('quickadd.repeat_invalid')}
      </p>
    </Dialog>
  );
}

/** `due`: the date of the task; the shortcuts then count from it. */
export function DeadlinePopover({ anchor, value, onChange, onClose, due }: PickerProps<Deadline | null> & { due?: Due | null }) {
  const lang = getLang();
  const ctx = useNow();
  const [text, setText] = useState('');
  const pick = (date: string | null) => { onChange(date ? { date, lang } : null); onClose(); };
  const parsed = text.trim() ? parseDate(text, lang, ctx) : null;
  const valid = parsed && !parsed.is_recurring ? parsed.date.slice(0, 10) : null;
  const s = dateShortcuts(ctx);
  const day = due && dueLocal(due, ctx.tz).date;
  return (
    <Popover anchor={anchor} label={t('quickadd.deadline')} className="date-popover" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (valid) pick(valid); }}>
        <Input label={t('quickadd.deadline_text')} hideLabel placeholder={t('quickadd.deadline_placeholder')} value={text} maxLength={150} autoComplete="off" enterKeyHint="done" data-autofocus onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)} />
        <div role="status">
          {text.trim() && (valid
            ? <button type="submit" className="menu-item date-preview"><Icon name="check" size={18} /><span>{formatDay(valid, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span></button>
            : <p className="hint">{t('quickadd.date_unknown')}</p>)}
        </div>
      </form>
      <Shortcuts onPick={pick} items={[
        ...(day
          ? [{ label: t('quickadd.after_days'), icon: 'deadline' as const, date: addDays(day, 3) }, { label: t('quickadd.after_week'), icon: 'deadline' as const, date: addDays(day, 7) }, { label: t('quickadd.after_month'), icon: 'deadline' as const, date: addMonths(day, 1) }]
          : [{ label: t('quickadd.tomorrow'), icon: 'sun_max' as const, date: s.tomorrow }, { label: t('quickadd.next_week'), icon: 'upcoming' as const, date: s.next_week }, { label: t('quickadd.next_month'), icon: 'calendar' as const, date: s.next_month }]),
        ...(value ? [{ label: t('quickadd.no_deadline'), icon: 'close' as const, date: null }] : []),
      ]} />
      <MonthCalendar value={value?.date ?? null} onChange={pick} />
    </Popover>
  );
}
