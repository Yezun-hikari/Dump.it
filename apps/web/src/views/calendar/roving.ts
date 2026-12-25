import { useEffect, useRef, type FocusEvent, type KeyboardEvent } from 'react';

const all = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-entry]')];
const DIRECTION: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/**
 * One tab stop for all entries of a container; arrow keys go to the nearest entry in that direction. The entries always
 * render tabIndex -1, so React does not undo what is set here.
 */
export function useRoving<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const entries = all(ref.current!);
    if (!entries.some((e) => e.tabIndex === 0) && entries[0]) entries[0].tabIndex = 0;
  });
  const onFocus = (e: FocusEvent) => {
    const entry = (e.target as HTMLElement).closest<HTMLElement>('[data-entry]');
    if (entry) for (const x of all(ref.current!)) x.tabIndex = x === entry ? 0 : -1;
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const direction = DIRECTION[e.key];
    const from = (e.target as HTMLElement).closest<HTMLElement>('[data-entry]');
    if (!direction || !from || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || document.body.dataset.dragging) return;
    e.preventDefault();
    const [dx, dy] = direction;
    const a = from.getBoundingClientRect();
    let best: HTMLElement | null = null;
    let least = Infinity;
    for (const x of all(ref.current!)) {
      const b = x.getBoundingClientRect();
      const along = (b.left - a.left) * dx + (b.top - a.top) * dy;
      const aside = Math.abs((b.left - a.left) * dy) + Math.abs((b.top - a.top) * dx);
      if (along > 2 && along + aside * 3 < least) { least = along + aside * 3; best = x; }
    }
    best?.focus();
    best?.scrollIntoView({ block: 'nearest' });
  };
  return { ref, onFocus, onKeyDown };
}
