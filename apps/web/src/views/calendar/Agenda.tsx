import { t } from '../../i18n/index.ts';
import { IconButton } from '../../ui/index.ts';
import { useCalendar } from './context.ts';
import { onDay } from './entries.ts';
import { EntryView } from './EntryView.tsx';
import { longDay } from './format.ts';

/** Two weeks as a list, for phones. */
export function Agenda() {
  const cal = useCalendar();
  const { days, entries, target, ctx } = cal;
  return (
    <div className="cal-scroll cal-agenda" data-scroll="">
      {days.map((d, i) => {
        const list = onDay(entries, d);
        return (
          <section key={d} data-drop="day" data-date={d} aria-label={t('calendar.tasks_on', { day: longDay(d), n: list.length })} className={target?.zone === 'day' && target.date === d ? 'target' : ''}>
            <header>
              <h3>{d === ctx.now.slice(0, 10) ? `${t('calendar.today')}, ` : ''}{longDay(d)}</h3>
              {cal.can_add && <IconButton icon="plus" label={t('calendar.add', { day: longDay(d) })} onClick={(e) => cal.create({ date: d, minute: null, length: 0 }, { x: e.clientX, y: e.clientY })} />}
            </header>
            {list.map((e) => <EntryView key={e.key} entry={e} look="row" continues={e.from < d && i > 0} />)}
            {!list.length && <p className="hint">{t('calendar.nothing')}</p>}
          </section>
        );
      })}
    </div>
  );
}
