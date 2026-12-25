import { describe, expect, it } from 'vitest';
import type { Due, NowContext, Task } from '@dumpit/shared';
import { buildEntries, onDay, type EntrySource } from './entries.ts';
import { dueAt, endOf, lanes, minutesUntil, moveTo, page, part, sideBySide, snap, stepTarget, visibleDays } from './layout.ts';

const TZ = 'Europe/Berlin'; // summer time starts 2026-03-29 02:00, ends 2026-10-25 03:00
const due = (date: string, more: Partial<Due> = {}): Due => ({ date, timezone: null, string: date, lang: 'en', is_recurring: false, ...more });
const task = (more: Partial<Task>) => ({ id: 't', content: 'Task', due: null, deadline: null, duration: null, priority: 4, labels: [], ...more }) as Task;

describe('days', () => {
  it('builds months from whole weeks', () => {
    const dec = visibleDays('month', '2026-12-25', 1);
    expect([dec[0], dec.at(-1), dec.length]).toEqual(['2026-11-30', '2027-01-03', 35]);
    expect(visibleDays('month', '2027-02-10', 1)).toHaveLength(28); // starts on a Monday
    expect(visibleDays('month', '2026-08-01', 1)).toHaveLength(42);
    expect(visibleDays('month', '2026-12-25', 7)[0]).toBe('2026-11-29');
  });
  it('starts the week on the chosen day', () => {
    expect(visibleDays('week', '2026-12-25', 1)[0]).toBe('2026-12-21');
    expect(visibleDays('week', '2026-12-25', 7)[0]).toBe('2026-12-20');
    expect(visibleDays('week', '2026-12-26', 6)[0]).toBe('2026-12-26');
    expect(visibleDays('week', '2026-10-25', 1)).toHaveLength(7); // week with the change of the clock
  });
  it('pages', () => {
    expect(page('month', '2026-01-31', 1)).toBe('2026-02-01');
    expect(page('three_days', '2026-12-30', 1)).toBe('2027-01-02');
  });
});

describe('places', () => {
  it('puts overlapping blocks side by side', () => {
    const places = sideBySide([{ from: 0, to: 60 }, { from: 30, to: 90 }, { from: 60, to: 120 }, { from: 120, to: 150 }]);
    expect(places.map((p) => [p.column, p.columns, p.span])).toEqual([[0, 2, 1], [1, 2, 1], [0, 2, 1], [0, 1, 1]]);
  });
  it('widens a block over free columns', () => {
    const places = sideBySide([{ from: 0, to: 100 }, { from: 0, to: 30 }, { from: 0, to: 30 }, { from: 40, to: 80 }]);
    expect(places[3]).toEqual({ column: 1, columns: 3, span: 2 });
  });
  it('gives each bar the first free lane', () => {
    expect(lanes([{ from: 0, to: 3 }, { from: 2, to: 2 }, { from: 4, to: 6 }, { from: 3, to: 5 }])).toEqual([0, 1, 0, 1]);
  });
});

describe('time', () => {
  it('counts real minutes when the clock changes', () => {
    expect(endOf('2026-03-29T01:30:00', 60, TZ)).toBe('2026-03-29T03:30:00');
    expect(endOf('2026-10-25T01:30:00', 120, TZ)).toBe('2026-10-25T02:30:00');
    expect(endOf('2026-10-25T02:30:00', 30, TZ)).toBe('2026-10-25T02:45:00'); // ends in the second 02:00 hour
    expect(minutesUntil(Date.parse('2026-03-29T00:00:00Z'), '2026-03-29', 240, TZ)).toBe(120);
    expect(minutesUntil(Date.parse('2026-10-25T21:00:00Z'), '2026-10-25', 1440, TZ)).toBe(120);
    expect(minutesUntil(Date.parse('2026-12-25T09:00:00Z'), '2026-12-25', 0, TZ)).toBe(15);
  });
  it('splits at midnight', () => {
    const span = ['2026-12-25T23:00:00', '2026-12-26T01:00:00'] as const;
    expect(part(...span, '2026-12-25')).toEqual({ from: 1380, to: 1440 });
    expect(part(...span, '2026-12-26')).toEqual({ from: 0, to: 60 });
    expect(part('2026-12-25T23:00:00', '2026-12-26T00:00:00', '2026-12-26')).toBeNull();
  });
  it('snaps to the grid', () => expect([snap(-4), snap(67), snap(1439)]).toEqual([0, 60, 1425]));
});

describe('moving', () => {
  const slot = { zone: 'slot', date: '2026-12-28', minute: 855 } as const;
  it('keeps the kind of time and the rule', () => {
    expect(dueAt(due('2026-12-25T08:00:00Z', { timezone: TZ }), '2026-07-01', '09:00', TZ, 'en')).toMatchObject({ date: '2026-07-01T07:00:00.000Z', timezone: TZ });
    // Fixed in New York, moved by someone in Berlin
    expect(dueAt(due('2026-12-25T14:00:00Z', { timezone: 'America/New_York' }), '2026-12-28', '16:00', TZ, 'en')).toMatchObject({ date: '2026-12-28T15:00:00.000Z', timezone: 'America/New_York' });
    expect(dueAt(due('2026-12-25', { is_recurring: true, string: 'every day' }), '2026-12-28', null, TZ, 'de')).toMatchObject({ date: '2026-12-28', string: 'every day', lang: 'en', is_recurring: true });
    expect(dueAt(null, '2026-03-29', '02:30', TZ, 'de')).toMatchObject({ date: '2026-03-29T03:30:00', string: '2026-03-29', lang: 'de' });
  });
  it('gives all-day tasks 30 minutes in a slot', () => {
    expect(moveTo(task({ due: due('2026-12-25') }), slot, false, TZ, 'en')).toMatchObject({ due: { date: '2026-12-28T14:15:00' }, duration: { amount: 30, unit: 'minute' } });
    expect(moveTo(task({ duration: { amount: 45, unit: 'minute' } }), slot, false, TZ, 'en')).not.toHaveProperty('duration');
    expect(moveTo(task({ due: due('2026-12-25T10:00:00') }), slot, false, TZ, 'en')).not.toHaveProperty('duration');
  });
  it('keeps own times in a month and for several tasks', () => {
    const timed = task({ due: due('2026-12-25T10:00:00') });
    expect(moveTo(timed, { zone: 'day', date: '2026-12-28' }, false, TZ, 'en')?.due?.date).toBe('2026-12-28T10:00:00');
    expect(moveTo(timed, slot, true, TZ, 'en')?.due?.date).toBe('2026-12-28T10:00:00');
    expect(moveTo(timed, { zone: 'allday', date: '2026-12-25' }, false, TZ, 'en')?.due?.date).toBe('2026-12-25');
    expect(moveTo(timed, { zone: 'day', date: '2026-12-25' }, false, TZ, 'en')).toBeNull();
    expect(moveTo(timed, { zone: 'panel' }, true, TZ, 'en')).toEqual({ due: null });
    expect(moveTo(task({}), { zone: 'panel' }, false, TZ, 'en')).toBeNull();
  });
  it('moves with the arrow keys', () => {
    expect(stepTarget(slot, 'week', 0, 1, true)).toMatchObject({ minute: 915 });
    expect(stepTarget({ ...slot, minute: 0 }, 'week', 0, -1, false)).toEqual({ zone: 'allday', date: '2026-12-28' });
    expect(stepTarget({ zone: 'day', date: '2026-12-28' }, 'month', 0, 1, false)).toEqual({ zone: 'day', date: '2027-01-04' });
  });
});

describe('entries', () => {
  const ctx: NowContext = { now: '2026-12-25T12:00:00', tz: TZ, week_start: 1, next_week: 1, weekend: 6, date_format: 'DMY' };
  const source: EntrySource = { tasks: [], done: [], occurrences: [], events: [], future: true, color: () => null, event_color: () => 'blue', from: '2026-12-21', to: '2026-12-27', ctx };
  const keys = (s: Partial<EntrySource>, day: string) => onDay(buildEntries({ ...source, ...s }), day).map((e) => e.key);
  it('shows date, deadline and future occurrences', () => {
    const tasks = [task({ due: due('2026-12-25', { is_recurring: true, string: 'every day' }), deadline: { date: '2026-12-26', lang: 'en' } })];
    expect(keys({ tasks }, '2026-12-25')).toEqual(['t']);
    expect(keys({ tasks }, '2026-12-26')).toEqual(['deadline:t', 'future:t:2026-12-26']);
    expect(keys({ tasks, future: false }, '2026-12-26')).toEqual(['deadline:t']);
  });
  it('spans several days and shows fixed times in my zone', () => {
    const tasks = [task({ due: due('2026-12-20'), duration: { amount: 3, unit: 'day' } }), task({ id: 'x', due: due('2026-12-24T23:30:00Z', { timezone: 'UTC' }) })];
    expect(keys({ tasks }, '2026-12-22')).toEqual(['t']);
    expect(keys({ tasks }, '2026-12-23')).toEqual([]);
    expect(buildEntries({ ...source, tasks }).at(-1)).toMatchObject({ from: '2026-12-25', start: '2026-12-25T00:30:00', end: '2026-12-25T01:00:00' });
  });
  it('treats the end of events as exclusive', () => {
    const event = { calendar_id: 'c', title: 'E', description: '', location: '', url: null };
    const events = [{ ...event, id: 'a', all_day: true, start: '2026-12-22', end: '2026-12-24' }, { ...event, id: 'b', all_day: false, start: '2026-12-22T09:00:00Z', end: '2026-12-22T10:00:00Z' }];
    expect(keys({ events }, '2026-12-23')).toEqual(['event:a']);
    expect(keys({ events }, '2026-12-24')).toEqual([]);
    expect(keys({ events }, '2026-12-22')).toEqual(['event:a', 'event:b']);
  });
  it('puts completed tasks on the day they were completed', () => {
    const done = [task({ due: due('2026-12-22'), checked: true, completed_at: '2026-12-23T23:30:00.000Z' })];
    expect(keys({ done }, '2026-12-24')).toEqual(['done:t']);
  });
});
