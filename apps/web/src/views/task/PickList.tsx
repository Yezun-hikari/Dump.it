import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { t } from '../../i18n/index.ts';
import { Icon, Input, type IconName } from '../../ui/index.ts';

export interface Option { id: string; label: string; icon?: IconName; color?: string; before?: ReactNode; hint?: string; note?: string; disabled?: boolean; level?: number; selected?: boolean; run(): void }

/** The list below a text field. The field keeps the focus and points at the active entry. */
export function Options({ id, label, options, active, multiple }: { id: string; label: string; options: Option[]; active: number; multiple?: boolean }) {
  const ref = useRef<HTMLUListElement>(null);
  useEffect(() => { ref.current?.children[active]?.scrollIntoView({ block: 'nearest' }); }, [active]);
  return (
    <ul ref={ref} id={id} role="listbox" aria-label={label} aria-multiselectable={multiple} className="options">
      {options.map((o, i) => (
        <li key={o.id} id={`${id}${i}`} role="option" aria-selected={!!o.selected} aria-disabled={o.disabled || undefined} data-active={i === active || undefined} style={{ paddingLeft: 10 + (o.level ?? 0) * 18 }}
          // Keeps the focus (and the keyboard of a phone) in the text field.
          onPointerDown={(e) => { if (e.pointerType === 'mouse') e.preventDefault(); }} onMouseDown={(e) => e.preventDefault()} onClick={o.disabled ? undefined : o.run}>
          {o.before ?? (o.icon && <Icon name={o.icon} size={18} color={o.color} />)}
          <span>{o.label}{o.note && <small className="option-note">{o.note}</small>}</span>
          {o.hint && <small>{o.hint}</small>}
          {o.selected && <Icon name="check" size={16} />}
        </li>
      ))}
    </ul>
  );
}
export const optionProps = (id: string, active: number, count: number) => ({
  'aria-controls': count ? id : undefined, 'aria-activedescendant': count && active >= 0 ? `${id}${active}` : undefined, 'aria-autocomplete': 'list' as const,
});
/** Arrow keys and Enter for `Options`. Returns the new index, or undefined if the key is not meant for the list. */
export function moveOption(e: KeyboardEvent, active: number, count: number): number | undefined {
  if (!count || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return undefined;
  if (e.key === 'ArrowDown') return (active + 1) % count;
  if (e.key === 'ArrowUp') return (active <= 0 ? count : active) - 1;
  return undefined;
}

/** Search field with a list. `options` gets the search text; `onQuery` is for entries that have to be loaded, `empty` replaces the text for an empty list. */
export function PickList({ label, options, multiple, onQuery, empty }: { label: string; options(query: string): Option[]; multiple?: boolean; onQuery?(query: string): void; empty?: ReactNode }) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = options(query);
  const index = Math.min(active, list.length - 1);
  return (
    <div className="pick-list">
      <Input label={label} hideLabel placeholder={label} value={query} role="combobox" aria-expanded="true" autoComplete="off" data-autofocus {...optionProps(id, index, list.length)}
        onChange={(e) => { setQuery(e.target.value); setActive(0); onQuery?.(e.target.value); }}
        onKeyDown={(e) => {
          const next = moveOption(e, index, list.length);
          if (next !== undefined) { e.preventDefault(); setActive(next); }
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            const chosen = list[index];
            if (chosen?.disabled) return;
            chosen?.run();
            if (multiple && query) { setQuery(''); setActive(0); }
          }
        }} />
      {list.length ? <Options id={id} label={label} options={list} active={index} multiple={multiple} /> : empty || <p className="hint" role="status">{t('quickadd.nothing_found')}</p>}
    </div>
  );
}
