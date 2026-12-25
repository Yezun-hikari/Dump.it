import type { ButtonHTMLAttributes, Ref } from 'react';
import { keyCaps, SHORTCUTS, type ShortcutId } from '../lib/shortcuts.ts';
import { t } from '../i18n/index.ts';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';

type Base = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> & { ref?: Ref<HTMLButtonElement> };

export function Button({ variant = 'secondary', icon, busy, children, className = '', disabled, ...rest }:
  Base & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; icon?: IconName; busy?: boolean }) {
  return (
    <button type="button" className={`btn btn-${variant} ${className}`} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {icon && <Icon name={icon} size={18} />}
      {children && <span>{children}</span>}
    </button>
  );
}

/** Text form of the first key binding, for tooltips. */
export function shortcutText(id: ShortcutId): string {
  const names = { ctrl: t('common.key_ctrl'), shift: t('common.key_shift'), delete: t('common.key_delete') };
  return keyCaps(SHORTCUTS[id].keys[0], names).map((step) => step.join(' ')).join(` ${t('common.key_then')} `);
}

/** Attributes that make any element show a tooltip (see TooltipHost). The accessible name has to be set separately. */
export const tip = (text: string, shortcut?: ShortcutId) => ({ 'data-tip': text, 'data-tip-keys': shortcut && shortcutText(shortcut) });

/** `label` is the accessible name and the tooltip. */
export function IconButton({ icon, label, shortcut, size = 20, className = '', ...rest }:
  Base & { icon: IconName; label: string; shortcut?: ShortcutId; size?: number }) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} {...tip(label, shortcut)} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  );
}
