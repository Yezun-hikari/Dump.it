import { useMemo } from 'react';
import type { ID } from '@dumpit/shared';
import { createValue } from '../../lib/store.ts';

/** One selection for the whole app; a page clears it when it goes away. */
export const selected = createValue<ReadonlySet<ID>>(new Set());
/** Start of a range, the task that was selected last. */
let origin: ID | null = null;

const actions = {
  toggle(id: ID) {
    const next = new Set(selected.get());
    if (!next.delete(id)) next.add(id);
    origin = id;
    selected.set(next);
  },
  /** Adds everything between the last selected task and `id`; `order` = the visible order. */
  extendTo(id: ID, order: ID[]) {
    const [a, b] = [origin === null ? -1 : order.indexOf(origin), order.indexOf(id)];
    if (a < 0 || b < 0) return actions.toggle(id);
    selected.set(new Set([...selected.get(), ...order.slice(Math.min(a, b), Math.max(a, b) + 1)]));
  },
  set(ids: Iterable<ID>) { selected.set(new Set(ids)); },
  clear() { origin = null; if (selected.get().size) selected.set(new Set()); },
};
export const selection = actions;

export function useSelection() {
  const ids = selected.use();
  return useMemo(() => ({ ids, ...actions }), [ids]);
}
