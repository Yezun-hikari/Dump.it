import { ICONS, type IconName } from './icons.ts';

/** Decorative: the text beside it or the `label` of the button names it. */
export function Icon({ name, size = 20, color, className }: { name: IconName; size?: number; color?: string; className?: string }) {
  const d: string = ICONS[name];
  const filled = d.startsWith('.');
  return (
    <svg className={`icon ${className ?? ''}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={color ? { color } : undefined}
      fill={filled ? 'currentColor' : 'none'} stroke={filled ? 'none' : 'currentColor'} strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round">
      <path d={filled ? d.slice(1) : d} />
    </svg>
  );
}

/** A tray that catches a falling item. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--accent)" />
      <path d="M8 15.5v5A3.5 3.5 0 0 0 11.5 24h9a3.5 3.5 0 0 0 3.5-3.5v-5" fill="none" stroke="var(--on-accent)" strokeWidth="3" strokeLinecap="round" />
      <path d="M11.5 13.5l3.5 3.5 6-8.5" fill="none" stroke="var(--on-accent)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
