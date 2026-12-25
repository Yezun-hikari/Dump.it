import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useLayer } from '../lib/layers.ts';
import { IconButton } from './Button.tsx';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';

/** An element, or a point such as the position of a right click. */
export type Anchor = Element | { x: number; y: number };
const GAP = 4;
const EDGE = 8;

function place(el: HTMLElement, anchor: Anchor, align: 'start' | 'end') {
  const r = anchor instanceof Element ? anchor.getBoundingClientRect() : { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
  const { offsetWidth: w, offsetHeight: h } = el;
  const below = innerHeight - r.bottom - GAP - EDGE;
  const above = r.top - GAP - EDGE;
  const y = h <= below || below >= above ? r.bottom + GAP : r.top - GAP - h;
  const x = align === 'start' ? r.left : r.right - w;
  el.style.left = `${Math.max(EDGE, Math.min(x, innerWidth - w - EDGE))}px`;
  el.style.top = `${Math.max(EDGE, Math.min(y, innerHeight - h - EDGE))}px`;
}

const FOCUSABLE = 'input:not([disabled]), textarea, select, button:not([disabled]), a[href], [tabindex="0"]';

/**
 * Non-modal layer at an anchor; on phones a sheet at the bottom. Mount it to open it, in the place in the tree where it
 * belongs: the browser's top layer keeps it above everything. Closes with Escape or a click outside.
 */
export function Popover({ anchor, onClose, children, align = 'start', label, role = 'dialog', autoFocus = true, className = '', onKeyDown }: {
  anchor: Anchor; onClose(): void; children: ReactNode; align?: 'start' | 'end'; label: string;
  role?: 'dialog' | 'menu' | 'listbox'; autoFocus?: boolean; className?: string; onKeyDown?(e: KeyboardEvent): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [before] = useState(() => document.activeElement);
  useLayer(true, false, onClose);

  useLayoutEffect(() => {
    const el = ref.current!;
    el.showPopover();
    if (autoFocus && !el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[data-autofocus]') ?? el.querySelector<HTMLElement>(FOCUSABLE) ?? el).focus();
    return () => {
      // Only when the focus would get lost; the user may have clicked into another field.
      if (el.contains(document.activeElement) && before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [autoFocus, before]);

  useLayoutEffect(() => {
    const el = ref.current!;
    const update = () => place(el, anchor, align);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener('resize', update);
    document.addEventListener('scroll', update, { capture: true, passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      document.removeEventListener('scroll', update, { capture: true });
    };
  }, [anchor, align]);

  const latest = useRef(onClose);
  useEffect(() => { latest.current = onClose; });
  useEffect(() => {
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      // The anchor closes the popover with its own click.
      if (!ref.current?.contains(target) && !(anchor instanceof Element && anchor.contains(target))) latest.current();
    };
    document.addEventListener('pointerdown', onPointer, true);
    return () => document.removeEventListener('pointerdown', onPointer, true);
  }, [anchor]);

  return (
    <div ref={ref} popover="manual" role={role} aria-label={label} tabIndex={-1} className={`popover ${className}`} onKeyDown={onKeyDown}
      // React events bubble along the component tree, for example into a clickable row.
      onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()} onTouchStart={(e) => e.stopPropagation()}>
      {children}
    </div>
  );
}

export type MenuItem =
  | { separator: true }
  | {
    label: string; onSelect(): void; icon?: IconName; color?: string; hint?: string; danger?: boolean; disabled?: boolean;
    checked?: boolean; // set = choice with a check mark
  };
/** Leaves out `false`, so that items can be written as `condition && {...}`. */
export type MenuItems = (MenuItem | false | null | undefined)[];

export function Menu({ items, onClose, ...popover }: { items: MenuItems; anchor: Anchor; onClose(): void; align?: 'start' | 'end'; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const search = useRef({ text: '', at: 0 });
  const onKeyDown = (e: KeyboardEvent) => {
    const all = [...ref.current!.querySelectorAll<HTMLElement>('[role^=menuitem]:not([disabled])')];
    const i = all.indexOf(document.activeElement as HTMLElement);
    let next: HTMLElement | undefined;
    if (e.key === 'ArrowDown') next = all[(i + 1) % all.length];
    else if (e.key === 'ArrowUp') next = all.at(i <= 0 ? -1 : i - 1);
    else if (e.key === 'Home') next = all[0];
    else if (e.key === 'End') next = all.at(-1);
    else if (e.key === 'Tab') { e.preventDefault(); return onClose(); }
    else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const s = search.current;
      s.text = (e.timeStamp - s.at < 700 ? s.text : '') + e.key.toLowerCase();
      s.at = e.timeStamp;
      const from = s.text.length > 1 ? i : i + 1;
      next = [...all.slice(from), ...all.slice(0, from)].find((x) => x.textContent!.trim().toLowerCase().startsWith(s.text));
    } else return;
    e.preventDefault();
    e.stopPropagation();
    next?.focus();
  };
  return (
    <Popover {...popover} onClose={onClose} role="menu" className="menu" onKeyDown={onKeyDown}>
      <div ref={ref} role="presentation">
        {items.map((item, i) => item && ('separator' in item ? <hr key={i} /> : (
          <button key={i} type="button" tabIndex={-1} className={`menu-item ${item.danger ? 'danger' : ''}`} disabled={item.disabled}
            role={item.checked === undefined ? 'menuitem' : 'menuitemradio'} aria-checked={item.checked}
            onClick={() => {
              flushSync(onClose); // gives the focus back first, so that a dialog can remember and restore it
              item.onSelect();
            }}>
            {item.icon && <Icon name={item.icon} size={18} color={item.color} />}
            <span>{item.label}</span>
            {item.hint && <kbd>{item.hint}</kbd>}
            {item.checked && <Icon name="check" size={16} />}
          </button>
        )))}
      </div>
    </Popover>
  );
}

/** Button that opens a menu. `items` is only evaluated while the menu is open. */
export function MenuButton({ items, label, icon = 'more', align = 'end', className, children }: {
  items(): MenuItems; label: string; icon?: IconName; align?: 'start' | 'end'; className?: string; children?: ReactNode;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const props = {
    'aria-haspopup': 'menu' as const, 'aria-expanded': !!anchor,
    onClick: (e: { currentTarget: HTMLElement; stopPropagation(): void; preventDefault(): void }) => {
      e.preventDefault();
      e.stopPropagation();
      setAnchor(anchor ? null : e.currentTarget);
    },
  };
  return (
    <>
      {children
        ? <button type="button" className={className} aria-label={label} {...props}>{children}</button>
        : <IconButton icon={icon} label={label} className={className} {...props} />}
      {anchor && <Menu items={items()} anchor={anchor} align={align} label={label} onClose={() => setAnchor(null)} />}
    </>
  );
}

/** One tooltip for the whole app: shows `data-tip` of the hovered or focused element. */
export function TooltipHost() {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const show = (e: Event, delay: number) => {
      const el = (e.target as Element).closest?.<HTMLElement>('[data-tip]') ?? null;
      clearTimeout(timer);
      if (el) timer = setTimeout(() => setTarget(el), delay);
      else setTarget(null);
    };
    const over = (e: PointerEvent) => { if (e.pointerType === 'mouse') show(e, 500); };
    const focus = (e: FocusEvent) => { if ((e.target as Element).matches(':focus-visible')) show(e, 200); };
    const hide = () => { clearTimeout(timer); setTarget(null); };
    document.addEventListener('pointerover', over);
    document.addEventListener('focusin', focus);
    const events = ['pointerdown', 'keydown', 'focusout', 'scroll'] as const;
    for (const e of events) document.addEventListener(e, hide, true);
    return () => {
      hide();
      document.removeEventListener('pointerover', over);
      document.removeEventListener('focusin', focus);
      for (const e of events) document.removeEventListener(e, hide, true);
    };
  }, []);
  useLayoutEffect(() => {
    if (!target?.isConnected || !ref.current) return;
    ref.current.showPopover();
    place(ref.current, target, 'start');
  }, [target]);
  if (!target) return null;
  return (
    <div ref={ref} id={id} popover="manual" className="tooltip" aria-hidden="true">
      {target.dataset.tip}{target.dataset.tipKeys && <kbd>{target.dataset.tipKeys}</kbd>}
    </div>
  );
}
