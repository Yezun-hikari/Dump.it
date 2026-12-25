import { keyBetween } from '@dumpit/shared';

/**
 * New order keys after `moved` was put at its place in `siblings` (wanted order, old keys). Normally only one row changes;
 * all of them when two neighbours have the same key, which offline work on two devices can cause.
 */
export function placeKeys(siblings: { id: string; order_key: string }[], moved: string): { id: string; order_key: string }[] {
  const i = siblings.findIndex((s) => s.id === moved);
  const before = siblings[i - 1]?.order_key ?? null;
  const after = siblings[i + 1]?.order_key ?? null;
  if (before === null || after === null || before < after) return [{ id: moved, order_key: keyBetween(before, after) }];
  let last: string | null = null;
  return siblings.map(({ id }) => ({ id, order_key: (last = keyBetween(last, null)) }));
}
export const byOrder = (a: { order_key: string; id: string }, b: { order_key: string; id: string }) =>
  a.order_key < b.order_key ? -1 : a.order_key > b.order_key ? 1 : a.id < b.id ? -1 : 1;
