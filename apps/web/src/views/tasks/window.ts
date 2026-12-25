import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { createValue } from '../../lib/store.ts';

/** While printing everything is rendered, as a list. */
export const printing = createValue(false);
if (typeof window !== 'undefined') {
  window.addEventListener('beforeprint', () => flushSync(() => printing.set(true)));
  window.addEventListener('afterprint', () => printing.set(false));
}
export const usePrinting = () => useSyncExternalStore(printing.subscribe, printing.get);

/** Shorter lists are rendered completely, so that the search of the browser finds everything. */
const ALL = 120;
const MARGIN = 500; // px rendered outside the visible part

function scrollerOf(el: HTMLElement, axis: 'x' | 'y'): HTMLElement {
  for (let up = el.parentElement; up; up = up.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(up)[axis === 'y' ? 'overflowY' : 'overflowX'])) return up;
  }
  return document.documentElement;
}

/** First index whose start is greater than `at`. */
export function firstAfter(starts: number[], at: number): number {
  let [low, high] = [0, starts.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (starts[mid]! > at) high = mid; else low = mid + 1;
  }
  return low;
}

/**
 * Renders only the visible part of a long list with items of any size. Put `root` on the container, a spacer with `before`
 * and `after` px around the items, and `measure(key)` as ref on every item.
 */
export function useWindow(keys: string[], estimate: (index: number) => number, axis: 'x' | 'y' = 'y') {
  const root = useRef<HTMLDivElement>(null);
  const print = usePrinting();
  const sizes = useRef(new Map<string, number>()).current;
  const [version, remeasure] = useReducer((n: number) => n + 1, 0);
  const [[from, to], setRange] = useState<[number, number]>([0, 40]);
  const all = print || keys.length <= ALL;

  /** `starts[i]` = distance of item i from the start of the list; one more entry for the end. */
  const starts = useMemo(() => {
    const list = [0];
    keys.forEach((k, i) => list.push(list[i]! + (sizes.get(k) ?? estimate(i))));
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands for the content of `sizes`, `estimate` depends on the keys
  }, [keys, sizes, version]);
  const latest = useRef({ starts, keys });
  useLayoutEffect(() => { latest.current = { starts, keys }; });

  const offset = useCallback(() => {
    const el = root.current!;
    const scroller = scrollerOf(el, axis);
    const [a, b] = [el.getBoundingClientRect(), scroller.getBoundingClientRect()];
    return { scroller, at: axis === 'y' ? b.top - a.top : b.left - a.left, size: axis === 'y' ? scroller.clientHeight : scroller.clientWidth };
  }, [axis]);
  const update = useCallback(() => {
    if (!root.current) return;
    const { at, size } = offset();
    const list = latest.current.starts;
    const next: [number, number] = [Math.max(0, firstAfter(list, at - MARGIN) - 1), Math.max(1, firstAfter(list, at + size + MARGIN))];
    setRange((old) => (old[0] === next[0] && old[1] === next[1] ? old : next));
  }, [offset]);

  useLayoutEffect(() => { if (!all) update(); }, [all, update, starts]);
  useEffect(() => {
    if (all) return;
    const { scroller } = offset();
    const target = scroller === document.documentElement ? window : scroller;
    const observer = new ResizeObserver(update);
    observer.observe(scroller);
    target.addEventListener('scroll', update, { passive: true });
    return () => { observer.disconnect(); target.removeEventListener('scroll', update); };
  }, [all, offset, update]);

  const names = useRef(new WeakMap<Element, string>()).current;
  const observer = useRef<ResizeObserver | null>(null);
  const refs = useRef(new Map<string, (el: HTMLElement | null) => void>()).current;
  const attach = useCallback((key: string) => (el: HTMLElement | null) => {
    if (!el) return;
    observer.current ??= new ResizeObserver((entries) => {
      let changed = false;
      for (const { target } of entries) {
        const name = names.get(target);
        if (!name || !target.isConnected) continue;
        const { width, height } = target.getBoundingClientRect();
        const size = axis === 'y' ? height : width;
        if (Math.abs((sizes.get(name) ?? -1) - size) > 0.5) { sizes.set(name, size); changed = true; }
      }
      if (changed) remeasure();
    });
    names.set(el, key);
    observer.current.observe(el);
    return () => { observer.current?.unobserve(el); };
  }, [axis, names, sizes]);
  /** The same function for the same key, otherwise React would detach and attach it with every render. */
  const measure = useCallback((key: string) => {
    let ref = refs.get(key);
    if (!ref) refs.set(key, (ref = attach(key)));
    return ref;
  }, [attach, refs]);
  useEffect(() => () => { observer.current?.disconnect(); observer.current = null; }, []);

  /** Moves an item into view; repeated because estimated sizes become exact on the way. */
  const scrollTo = useCallback((key: string, margin = 0) => {
    let tries = 5;
    const step = () => {
      const i = latest.current.keys.indexOf(key);
      if (i < 0 || !root.current) return;
      const { scroller, at } = offset();
      const move = latest.current.starts[i]! - margin - at;
      if (axis === 'y') scroller.scrollTop += move; else scroller.scrollLeft += move;
      if (--tries) requestAnimationFrame(step);
    };
    step();
  }, [axis, offset]);

  const [a, b] = all ? [0, keys.length] : [Math.min(from, keys.length), Math.min(to, keys.length)];
  return { root, from: a, to: b, before: starts[a]!, after: starts[keys.length]! - starts[b]!, measure, scrollTo, all };
}
