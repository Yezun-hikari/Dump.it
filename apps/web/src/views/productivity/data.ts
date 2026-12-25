import type { Color, KarmaReason, Level, LocalDate, Streaks } from '@dumpit/shared';

export interface Bar { from: LocalDate; to: LocalDate; total: number; projects: { project_id: string; count: number; name: string | null; color: Color }[] }
export interface KarmaDay { day: LocalDate; points: number; reasons: { reason: KarmaReason; points: number }[] }
interface Period { goal: number; done: number; streaks: Streaks; repairable: boolean; bars: Bar[] }
/** GET /productivity, see docs/API-CONTENT.md. */
export interface ProductivityData {
  enabled: boolean; paused: boolean; joined_at: string; completed_total: number;
  karma: { points: number; level: Level['key']; level_min: number; level_next: number | null; trend: 'up' | 'down' | 'steady'; graph: KarmaDay[] };
  daily: Period; weekly: Period;
}

export interface Series { id: string; name: string | null; color: Color }
const MAX_SERIES = 6;
/** The projects with the most tasks over all bars, in one order for every bar; the others are added up as `other`. */
export function seriesOf(bars: Bar[]): { series: Series[]; rows: { bar: Bar; counts: number[]; other: number }[] } {
  const sums = new Map<string, Series & { sum: number }>();
  for (const { projects } of bars) for (const p of projects) {
    sums.set(p.project_id, { id: p.project_id, name: p.name, color: p.color, sum: (sums.get(p.project_id)?.sum ?? 0) + p.count });
  }
  const series = [...sums.values()].sort((a, b) => b.sum - a.sum || (a.id < b.id ? -1 : 1)).slice(0, MAX_SERIES);
  return {
    series,
    rows: bars.map((bar) => {
      const counts = series.map((s) => bar.projects.find((p) => p.project_id === s.id)?.count ?? 0);
      return { bar, counts, other: bar.total - counts.reduce((a, b) => a + b, 0) };
    }),
  };
}

/** Round values for an axis that contains `min` and `max`. */
export function ticks(min: number, max: number, count = 4): number[] {
  const raw = Math.max(max - min, 1) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].find((f) => f * power >= raw)! * power);
  const first = Math.floor(min / step);
  const last = Math.max(Math.ceil(max / step), first + 1);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}
