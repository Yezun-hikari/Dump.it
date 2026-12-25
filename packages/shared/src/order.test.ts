import { expect, test } from 'vitest';
import { isOrderKey, keyBetween } from './order.ts';

test('open ends', () => {
  expect(keyBetween(null, null)).toBe('a1');
  expect(keyBetween('a1', null)).toBe('a2');
  expect(keyBetween('az', null)).toBe('b01');
  expect(keyBetween('Zz', null)).toBe('a1');
  expect(keyBetween('a1', null) > 'a1').toBe(true);
  expect(keyBetween(null, 'a1')).toBe('Zz');
  expect(keyBetween(null, 'b01')).toBe('az');
});

test.each([['a1', 'a2'], ['a1', 'a11'], ['a1', 'a101'], ['Zz', 'a1'], ['az', 'b01'], ['1', '2'], ['1', '11'], ['a', 'b'], ['z', 'zz'], ['001', '01']])(
  'between %s and %s', (a, b) => {
    const key = keyBetween(a, b);
    expect(a < key && key < b && isOrderKey(key)).toBe(true);
  });

test.each(['5', 'a', 'b', 'Z', 'zzzzzzzzzzzzzzzzzzzzzzzzzzz', 'A00000000000000000000000001', '001', 'a5V', 'b1'])('open ends around the unusual key %s', (key) => {
  const [before, after] = [keyBetween(null, key), keyBetween(key, null)];
  expect(before < key && key < after && isOrderKey(before) && isOrderKey(after)).toBe(true);
});

test('rejects wrong bounds', () => {
  for (const [a, b] of [['a1', 'a1'], ['a2', 'a1'], ['a0', null], ['', null], [null, 'ä']] as const) expect(() => keyBetween(a, b)).toThrow();
});

test('random inserts stay sorted, appending and prepending stay short', () => {
  let seed = 1;
  const keys: string[] = [];
  for (let n = 0; n < 5000; n++) {
    seed = (seed * 48271) % 2147483647;
    const i = seed % (keys.length + 1);
    keys.splice(i, 0, keyBetween(keys[i - 1] ?? null, keys[i] ?? null));
  }
  expect(keys.every((k, i) => isOrderKey(k) && (i === 0 || keys[i - 1]! < k))).toBe(true);
  let [last, first] = ['a1', 'a1'];
  for (let n = 0; n < 20000; n++) {
    const [next, previous] = [keyBetween(last, null), keyBetween(null, first)];
    if (next <= last || previous >= first) throw new Error(`${last} ${next} ${first} ${previous}`);
    [last, first] = [next, previous];
  }
  expect(Math.max(last.length, first.length)).toBeLessThanOrEqual(4);
});
