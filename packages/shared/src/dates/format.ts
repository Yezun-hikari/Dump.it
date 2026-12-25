import type { Due, Lang } from '../types.ts';
import { dayNumber, dueLocal, type NowContext } from './core.ts';

/** Short text such as "Tomorrow 14:00", "Fri", "25 Dec", "3. Jan. 2028", in the viewer's zone. */
export function formatDue(due: Due, lang: Lang, ctx: NowContext, time_format: 12 | 24): string {
  const { date, time } = dueLocal(due, ctx.tz);
  const n = dayNumber(date) - dayNumber(ctx.now);
  const names: Record<number, string> = lang === 'de' ? { [-1]: 'Gestern', 0: 'Heute', 1: 'Morgen' } : { [-1]: 'Yesterday', 0: 'Today', 1: 'Tomorrow' };
  const locale = lang === 'de' ? 'de-DE' : ctx.date_format === 'MDY' ? 'en-US' : 'en-GB';
  const day = names[n] ?? new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    ...(n > 1 && n < 7 ? { weekday: 'long' }
      : { day: 'numeric', month: 'short', ...(date.slice(0, 4) !== ctx.now.slice(0, 4) && { year: 'numeric' }) }),
  }).format(new Date(date + 'T00:00:00Z'));
  if (!time) return day;
  const h = +time.slice(0, 2);
  return `${day} ${time_format === 24 ? time : `${h % 12 || 12}:${time.slice(3)} ${h < 12 ? 'AM' : 'PM'}`}`;
}
