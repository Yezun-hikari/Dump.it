import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { COLORS, type KarmaReason } from '@dumpit/shared';
import { getLang, t } from '../../i18n/index.ts';
import { Icon } from '../../ui/index.ts';
import type { IconName } from '../../ui/icons.ts';
import { seriesOf, ticks, type Bar, type KarmaDay } from './data.ts';

/** The drawing is as wide as its place, so that texts keep their size on phones. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}
const number = (n: number) => n.toLocaleString(getLang(), { maximumFractionDigits: 1 });

function TableView({ children }: { children: ReactNode }) {
  return <details className="chart-table"><summary>{t('productivity.as_table')}</summary><div className="scroll-x" tabIndex={0}><table>{children}</table></div></details>;
}

const BAR = 18;
const ROW = 34;
const TOP = 24;
/** Tasks per day or week, stacked by project. */
export function GoalBars({ title, bars, goal, label }: { title: string; bars: Bar[]; goal: number; label(bar: Bar): string }) {
  const [ref, width] = useWidth();
  const { series, rows } = seriesOf(bars);
  const parts: { name: string; fill: string }[] = series.map((s) => ({ name: s.name ?? t('productivity.unknown_project'), fill: COLORS[s.color] }));
  if (rows.some((r) => r.other > 0)) parts.push({ name: t('productivity.other_projects'), fill: 'var(--border-strong)' });
  const labels = bars.map(label);
  const left = Math.min(width * 0.32, Math.max(...labels.map((l) => l.length)) * 7 + 10);
  const plot = Math.max(0, width - left - 34);
  const max = Math.max(goal, ...bars.map((b) => b.total), 1);
  const height = TOP + rows.length * ROW;
  const goalX = left + (goal / max) * plot;
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <div ref={ref}>
        {width > 0 && (
          <svg width={width} height={height} role="group" aria-label={title}>
            <line x1={left} x2={left} y1={TOP - 4} y2={height} className="axis" />
            {rows.map(({ bar, counts, other }, i) => {
              const y = TOP + i * ROW + (ROW - BAR) / 2;
              const drawn = parts.map((p, j) => ({ ...p, count: counts[j] ?? other })).filter((p) => p.count);
              const text = [`${labels[i]}: ${t('productivity.tasks', { n: bar.total })}`, ...drawn.map((p) => `${p.name} ${p.count}`)];
              let x = left + 1;
              return (
                <g key={bar.from} role="img" tabIndex={0} className="chart-row" data-tip={text.join(' · ')} aria-label={text.join(', ')}>
                  <rect x={0} y={y - (ROW - BAR) / 2} width={width} height={ROW} className="hit" />
                  <text x={left - 8} y={y + BAR / 2} textAnchor="end">{labels[i]}</text>
                  {drawn.map(({ count, fill }, k) => {
                    const from = x;
                    x += (count / max) * plot;
                    const w = Math.max(1, x - from - 2); // the gap separates the parts
                    const r = k === drawn.length - 1 ? Math.min(4, w) : 0;
                    return <path key={k} fill={fill} d={`M${from} ${y}h${w - r}q${r} 0 ${r} ${r}v${BAR - 2 * r}q0 ${r} ${-r} ${r}h${r - w}z`} />;
                  })}
                  <text x={x + 6} y={y + BAR / 2} className="value">{bar.total}</text>
                </g>
              );
            })}
            {goal > 0 && (
              <g>
                <line x1={goalX} x2={goalX} y1={TOP - 6} y2={height} className="goal-line" />
                <text x={goalX} y={9} textAnchor={goalX > width - 60 ? 'end' : 'middle'}>{t('productivity.goal_n', { goal })}</text>
              </g>
            )}
          </svg>
        )}
      </div>
      {parts.length > 0 && <ul className="legend">{parts.map((p, i) => <li key={i}><i style={{ background: p.fill }} />{p.name}</li>)}</ul>}
      <TableView>
        <thead><tr><th scope="col">{t('productivity.period')}</th>{parts.map((p, i) => <th key={i} scope="col">{p.name}</th>)}<th scope="col">{t('productivity.total')}</th><th scope="col">{t('productivity.goal')}</th></tr></thead>
        <tbody>{rows.map(({ bar, counts, other }, i) => (
          <tr key={bar.from}><th scope="row">{labels[i]}</th>{parts.map((_, j) => <td key={j}>{counts[j] ?? other}</td>)}<td>{bar.total}</td><td>{goal || '–'}</td></tr>
        ))}</tbody>
      </TableView>
    </figure>
  );
}

export const REASON_ICONS: Record<KarmaReason, IconName> = {
  added: 'plus', completed: 'check', completed_late: 'clock', advanced: 'sparkles', daily_goal: 'bullseye', weekly_goal: 'trophy', overdue: 'warning',
};
const PLOT = 150;
/** Points at the end of the last days, with the reasons of each day below. */
export function KarmaLine({ title, days, label }: { title: string; days: KarmaDay[]; label(day: string): string }) {
  const [ref, width] = useWidth();
  const axis = ticks(Math.min(...days.map((d) => d.points)), Math.max(...days.map((d) => d.points)));
  const min = axis[0]!;
  const max = axis.at(-1)!;
  const left = Math.max(number(min).length, number(max).length) * 7 + 14;
  const step = Math.max(0, width - left) / days.length;
  const x = (i: number) => left + step * (i + 0.5);
  const y = (points: number) => 20 + PLOT - ((points - min) / (max - min)) * PLOT;
  const bottom = y(min);
  const height = bottom + 28 + Math.max(1, ...days.map((d) => d.reasons.length)) * 18;
  const reasonText = (d: KarmaDay) => d.reasons.map((r) => `${t(`productivity.reason_${r.reason}`)} ${r.points > 0 ? '+' : ''}${number(r.points)}`);
  const used = [...new Set(days.flatMap((d) => d.reasons.map((r) => r.reason)))];
  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      <div ref={ref}>
        {width > 0 && (
          <svg width={width} height={height} role="group" aria-label={title}>
            {axis.map((v) => <g key={v}><line x1={left} x2={width} y1={y(v)} y2={y(v)} className="grid" /><text x={left - 8} y={y(v)} textAnchor="end">{number(v)}</text></g>)}
            <path className="area" d={`M${x(0)} ${bottom}${days.map((d, i) => `L${x(i)} ${y(d.points)}`).join('')}L${x(days.length - 1)} ${bottom}z`} />
            <polyline className="line" points={days.map((d, i) => `${x(i)},${y(d.points)}`).join(' ')} />
            {days.map((d, i) => {
              const text = [`${label(d.day)}: ${t('productivity.points', { n: d.points })}`, ...reasonText(d)];
              return (
                <g key={d.day} role="img" tabIndex={0} className="chart-row" data-tip={text.join(' · ')} aria-label={text.join(', ')}>
                  <rect x={left + step * i} y={0} width={step} height={height} className="hit" />
                  <line x1={x(i)} x2={x(i)} y1={20} y2={bottom} className="crosshair" />
                  <circle cx={x(i)} cy={y(d.points)} r={5} className="dot-mark" />
                  {i === days.length - 1 && <text x={x(i)} y={y(d.points) - 13} textAnchor="middle" className="value">{number(d.points)}</text>}
                  <text x={x(i)} y={bottom + 14} textAnchor="middle">{label(d.day)}</text>
                  {d.reasons.map((r, k) => <g key={r.reason} transform={`translate(${x(i) - 7} ${bottom + 26 + k * 18})`}><Icon name={REASON_ICONS[r.reason]} size={14} /></g>)}
                </g>
              );
            })}
          </svg>
        )}
      </div>
      {used.length > 0 && <ul className="legend">{used.map((r) => <li key={r}><Icon name={REASON_ICONS[r]} size={14} />{t(`productivity.reason_${r}`)}</li>)}</ul>}
      <TableView>
        <thead><tr><th scope="col">{t('productivity.day')}</th><th scope="col">{t('productivity.points_title')}</th><th scope="col">{t('productivity.reasons')}</th></tr></thead>
        <tbody>{days.map((d) => <tr key={d.day}><th scope="row">{label(d.day)}</th><td>{number(d.points)}</td><td>{reasonText(d).join(', ') || '–'}</td></tr>)}</tbody>
      </TableView>
    </figure>
  );
}
