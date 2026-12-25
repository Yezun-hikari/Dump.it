import { useEffect, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { localValue } from '../lib/store.ts';
import { IconButton } from '../ui/index.ts';

export const sidebarOpen = localValue('dumpit.sidebar.open', true);

export function useTitle(title: string): void {
  useEffect(() => { document.title = title ? `${title} · ${t('common.app_name')}` : t('common.app_name'); }, [title]);
}

/** Top of every page: name as the only h1, actions at the right, optional line below. */
export function ViewHeader({ title, before, actions, children }: { title: string; before?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  useTitle(title);
  const open = sidebarOpen.use();
  return (
    <header className="view-header">
      <div className="view-header-row">
        {!open && <IconButton icon="sidebar" label={t('shell.sidebar_show')} shortcut="toggle_sidebar" className="desktop-only" onClick={() => sidebarOpen.set(true)} />}
        {before}
        <h1>{title}</h1>
        <div className="view-actions">{actions}</div>
      </div>
      {children}
    </header>
  );
}
