import { expect, test } from 'vitest';
import { sortTeam } from './teamSort.ts';

test('team projects: by hand, A to Z with numbers, Z to A', () => {
  const rows = [{ id: '1', name: 'Plan 10', order_key: 'b' }, { id: '2', name: 'plan 9', order_key: 'c' }, { id: '3', name: 'Zoo', order_key: 'a' }];
  const ids = (sort: 'manual' | 'az' | 'za') => sortTeam(rows, sort).map((r) => r.id).join('');
  expect([ids('manual'), ids('az'), ids('za')]).toEqual(['312', '213', '312']);
});
