import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { IconName } from './icons.ts';
import { Icon } from './Icon.tsx';

export function Tabs<T extends string>({ label, tabs, value, onChange, children }: {
  label: string; tabs: { id: T; label: string; icon?: IconName }[]; value: T; onChange(id: T): void; children: ReactNode;
}) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const onKeyDown = (e: KeyboardEvent) => {
    const i = tabs.findIndex((x) => x.id === value);
    const next = { ArrowRight: (i + 1) % tabs.length, ArrowLeft: (i - 1 + tabs.length) % tabs.length, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    onChange(tabs[next]!.id);
    (list.current!.children[next] as HTMLElement).focus();
  };
  return (
    <>
      <div ref={list} role="tablist" aria-label={label} className="tabs" onKeyDown={onKeyDown}>
        {tabs.map((x) => (
          <button key={x.id} type="button" role="tab" id={`${id}${x.id}`} aria-selected={x.id === value} aria-controls={`${id}p`} tabIndex={x.id === value ? 0 : -1} onClick={() => onChange(x.id)}>
            {x.icon && <Icon name={x.icon} size={18} />}{x.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}p`} aria-labelledby={`${id}${value}`} tabIndex={0} className="tabpanel">{children}</div>
    </>
  );
}
