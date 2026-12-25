import { useEffect, useRef } from 'react';

/** Open dialogs, popovers and menus, topmost last. Escape and the Android back button close the top one. */
interface Layer { modal: boolean; close(): void }
const layers: Layer[] = [];

/** Number of open modal dialogs. Keyboard shortcuts only reach handlers of the topmost one. */
export const modalDepth = () => layers.filter((l) => l.modal).length;

export function closeTopLayer(): boolean {
  const top = layers.at(-1);
  top?.close();
  return !!top;
}

export function useLayer(open: boolean, modal: boolean, close: () => void): void {
  const latest = useRef(close);
  useEffect(() => { latest.current = close; });
  useEffect(() => {
    if (!open) return;
    const layer: Layer = { modal, close: () => latest.current() };
    layers.push(layer);
    return () => { layers.splice(layers.indexOf(layer), 1); };
  }, [open, modal]);
}

if (typeof window !== 'undefined') {
  // Capture phase: an input inside a popover must not see the Escape that closes the popover.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.isComposing || !layers.length || e.defaultPrevented) return;
    // dnd-kit cancels a drag with Escape; an element can also claim the key for itself.
    if (document.body.dataset.dragging || (e.target as Element).closest?.('[data-own-escape]')) return;
    e.preventDefault();
    e.stopPropagation();
    closeTopLayer();
  }, true);
}
