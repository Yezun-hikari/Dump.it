import { getLang, t } from '../../i18n/index.ts';
import { getSettings } from '../../lib/hooks.ts';
import type { LocalDate } from '@dumpit/shared';
import type { Entry } from './entries.ts';
import { range, visibleDays, type Mode, type Target, clock } from './layout.ts';

const locale = () => (getLang() === 'de' ? 'de-DE' : getSettings().date_format === 'MDY' ? 'en-US' : 'en-GB');
const cache = new Map<string, Intl.DateTimeFormat>();
function format(options: Intl.DateTimeFormatOptions) {
  const key = locale() + JSON.stringify(options);
  if (!cache.has(key)) cache.set(key, new Intl.DateTimeFormat(locale(), { ...options, timeZone: 'UTC' }));
  return cache.get(key)!;
}
/** Wall clocks are shown as if they were UTC, so that no zone changes them. */
const at = (local: string) => new Date(`${local.length === 10 ? `${local}T00:00:00` : local}Z`);

export const longDay = (d: LocalDate) => format({ weekday: 'long', day: 'numeric', month: 'long' }).format(at(d));
export const shortDay = (d: LocalDate) => format({ weekday: 'short', day: 'numeric', month: 'short' }).format(at(d));
export const weekday = (d: LocalDate) => format({ weekday: 'short' }).format(at(d));
/** `text` = "HH:MM" or a local date and time. */
export function time(text: string): string {
  const hhmm = text.length > 5 ? text.slice(11, 16) : text;
  return getSettings().time_format === 24 ? hhmm : format({ hour: 'numeric', minute: '2-digit', hourCycle: 'h12' }).format(at(`2000-01-01T${hhmm}:00`));
}
export const hour = (h: number) => (getSettings().time_format === 24 ? clock(h * 60) : format({ hour: 'numeric', hourCycle: 'h12' }).format(at(`2000-01-01T${clock(h * 60)}:00`)));
export const timeRange = (e: Entry) => (e.start ? `${time(e.start)}–${time(e.end!)}` : '');

export function heading(mode: Mode, anchor: LocalDate, week_start: number): string {
  if (mode === 'month') return format({ month: 'long', year: 'numeric' }).format(at(anchor));
  if (mode === 'day') return format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(at(anchor));
  const days = visibleDays(mode, anchor, week_start);
  return format({ day: 'numeric', month: 'short', year: 'numeric' }).formatRange(at(days[0]!), at(days.at(-1)!));
}
export const weekdays = (first: LocalDate) => range(first, 7).map(weekday);

export function describe(e: Entry): string {
  const when = e.from === e.to ? longDay(e.from) : `${longDay(e.from)} – ${longDay(e.to)}`;
  return [
    e.title, e.kind !== 'task' && t(`calendar.${e.kind}`), when, e.start ? timeRange(e) : t('calendar.all_day'),
    e.task && e.task.priority < 4 && t('calendar.priority', { n: e.task.priority }), e.kind === 'task' && e.task!.due?.is_recurring && t('calendar.recurring'),
  ].filter(Boolean).join(', ');
}
export function placeName(to: Target): string {
  if (to.zone === 'panel') return t('calendar.no_date');
  return to.zone === 'slot' ? `${shortDay(to.date)}, ${time(clock(to.minute))}` : shortDay(to.date);
}
