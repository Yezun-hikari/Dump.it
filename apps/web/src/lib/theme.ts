import { useLayoutEffect } from 'react';
import type { UserSettings } from '@dumpit/shared';
import { useMediaQuery, useSettings } from './hooks.ts';
import { localValue } from './store.ts';

export type Look = Pick<UserSettings, 'theme' | 'appearance'>;
/** Used before the login and, when "sync theme" is off, instead of the account's theme. */
export const deviceLook = localValue<Look>('dumpit.look', { theme: 'dumpit', appearance: 'system' });

export function applyLook({ theme, appearance }: Look): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.mode = appearance === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : appearance;
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--sidebar').trim());
}

export function useLook(): Look {
  const { sync_theme, theme, appearance } = useSettings();
  const device = deviceLook.use();
  return sync_theme ? { theme, appearance } : device;
}
/** Once in the shell. */
export function useApplyLook(): void {
  const { theme, appearance } = useLook();
  const dark = useMediaQuery('(prefers-color-scheme: dark)');
  useLayoutEffect(() => {
    applyLook({ theme, appearance });
    deviceLook.set({ theme, appearance }); // the login screen and the next start look the same
  }, [theme, appearance, dark]);
}
