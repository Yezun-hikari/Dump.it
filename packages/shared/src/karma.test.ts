import { expect, test } from 'vitest';
import { LEVELS, award, completionReason, dailyStreaks, isLongOverdue, level, reachesGoal, revert, usesAdvanced, weekStart, weeklyStreaks } from './karma.ts';

test.each([
  [0, 'beginner', 500], [499, 'beginner', 500], [500, 'novice', 2500], [2500, 'intermediate', 5000], [5000, 'professional', 7500],
  [7500, 'expert', 10000], [10000, 'master', 20000], [20000, 'grand_master', 50000], [49999, 'grand_master', 50000], [50000, 'enlightened', null],
])('level at %i points', (points, key, next) => {
  expect(level(points)).toMatchObject({ key, next });
});

test('points', () => {
  expect(LEVELS).toHaveLength(8);
  expect(award(50, 'added')).toBe(1);
  expect(award(50, 'added', 9)).toBe(1);
  expect(award(50, 'added', 10)).toBe(0);
  expect(award(50, 'advanced', 3, 4)).toBe(2);
  expect(award(50, 'completed', 500)).toBe(3);
  expect(award(50000, 'completed')).toBe(1.5);
  expect(award(600, 'daily_goal')).toBe(9);
  expect(award(50, 'overdue', 0, 30)).toBe(-10);
  expect(award(4, 'overdue', 0, 30)).toBe(-4);
  expect(award(0, 'overdue')).toBe(0);
  expect(revert(53, 3)).toBe(50);
  expect(revert(1, 3)).toBe(0);
});

test('facts about tasks and goals', () => {
  expect(completionReason(null, '2026-12-25')).toBe('completed');
  expect(completionReason('2026-12-25', '2026-12-25')).toBe('completed');
  expect(completionReason('2026-12-24', '2026-12-25')).toBe('completed_late');
  expect(isLongOverdue('2026-12-20', '2026-12-25')).toBe(true);
  expect(isLongOverdue('2026-12-21', '2026-12-25')).toBe(false);
  expect(usesAdvanced({ labels: [], due: null }, false)).toBe(false);
  expect(usesAdvanced({ labels: ['a'], due: null }, false)).toBe(true);
  expect(usesAdvanced({ labels: [], due: null }, true)).toBe(true);
  expect(reachesGoal(4, 5)).toBe(true);
  expect(reachesGoal(5, 5)).toBe(false);
  expect(reachesGoal(3, 5)).toBe(false);
  expect(reachesGoal(0, 0)).toBe(false);
  expect(weekStart('2026-12-25', 1)).toBe('2026-12-21');
  expect(weekStart('2026-12-25', 7)).toBe('2026-12-20');
  expect(weekStart('2026-12-20', 7)).toBe('2026-12-20');
});

// 2026-12-25 is a Friday, days off are Saturday and Sunday
const daily = (met: string[], today = '2026-12-25', off = [6, 7]) => dailyStreaks(met.map((d) => `2026-12-${d}`), today, off);
test('daily streaks', () => {
  expect(daily([]).current.count).toBe(0);
  expect(daily(['23', '24']).current).toEqual({ count: 2, start: '2026-12-23', end: '2026-12-24' });
  expect(daily(['23', '24', '25']).current.count).toBe(3);
  expect(daily(['22', '23']).current.count).toBe(0);
  expect(daily(['22', '23']).last).toEqual({ count: 2, start: '2026-12-22', end: '2026-12-23' });
  expect(daily(['18', '21'], '2026-12-22').current.count).toBe(2);
  expect(daily(['18', '19', '21'], '2026-12-22').current.count).toBe(3);
  expect(daily(['18', '21'], '2026-12-22', []).current.count).toBe(1);
  expect(daily(['14', '15', '16', '21'], '2026-12-22')).toMatchObject({ current: { count: 1 }, last: { count: 3 }, longest: { count: 3 } });
  expect(dailyStreaks(['2026-12-21', '2026-12-24'], '2026-12-25', [], [{ from: '2026-12-22', to: '2026-12-23' }]).current.count).toBe(2);
});

test('weekly streaks', () => {
  expect(weeklyStreaks(['2026-12-09', '2026-12-20'], '2026-12-25', 1).current).toEqual({ count: 2, start: '2026-12-07', end: '2026-12-14' });
  expect(weeklyStreaks(['2026-12-01'], '2026-12-25', 1)).toMatchObject({ current: { count: 0 }, last: { count: 1 } });
  expect(weeklyStreaks(['2026-12-01', '2026-12-15'], '2026-12-25', 1, [{ from: '2026-12-08', to: '2026-12-09' }]).current.count).toBe(2);
});
