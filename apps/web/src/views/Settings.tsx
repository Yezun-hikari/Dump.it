import { useEffect, useRef, type ComponentType } from 'react';
import { t, type MessageKey } from '../i18n/index.ts';
import { useIsMobile, useUser } from '../lib/hooks.ts';
import { platform } from '../lib/platform.ts';
import { setQuery } from '../lib/router.ts';
import { Dialog, Icon, Select } from '../ui/index.ts';
import type { IconName } from '../ui/icons.ts';
import { Account } from './settings/Account.tsx';
import { Calendars, Integrations, Transfer } from './settings/Connect.tsx';
import { Github } from './settings/Github.tsx';
import { Notifications, Reminders } from './settings/Notify.tsx';
import { General, Navigation, Productivity, QuickAdd, Sidebar, Theme } from './settings/Preferences.tsx';
import { About, Admin, Desktop, hasDesktopPage } from './settings/Server.tsx';
import '../styles/settings.css';

type Page = { id: string; icon: IconName; component: ComponentType };
const PAGES: Page[] = [
  { id: 'account', icon: 'person', component: Account }, { id: 'general', icon: 'settings', component: General }, { id: 'theme', icon: 'paintpalette', component: Theme },
  { id: 'sidebar', icon: 'sidebar', component: Sidebar }, { id: 'navigation', icon: 'browse', component: Navigation }, { id: 'quick_add', icon: 'plus', component: QuickAdd },
  { id: 'reminders', icon: 'alarm', component: Reminders }, { id: 'notifications', icon: 'bell', component: Notifications }, { id: 'productivity', icon: 'trophy', component: Productivity },
  { id: 'calendars', icon: 'calendar', component: Calendars }, { id: 'integrations', icon: 'puzzlepiece_extension', component: Integrations }, { id: 'github', icon: 'issue_open', component: Github }, { id: 'backups', icon: 'archive', component: Transfer },
];

export default function Settings({ page, onClose }: { page: string; onClose(): void }) {
  const { is_server_admin } = useUser();
  const mobile = useIsMobile();
  const content = useRef<HTMLDivElement>(null);
  const pages = [
    ...PAGES, ...(hasDesktopPage(platform.native) ? [{ id: 'desktop', icon: 'laptop', component: Desktop } as const] : []),
    ...(is_server_admin ? [{ id: 'admin', icon: 'lock', component: Admin } as const] : []), { id: 'about', icon: 'info', component: About } as const,
  ];
  const current = pages.find((p) => p.id === page) ?? pages[0]!;
  const title = (id: string) => t(`settings.page_${id}` as MessageKey);
  const go = (id: string) => setQuery({ settings: id }, { replace: true });
  useEffect(() => { content.current!.scrollTo(0, 0); }, [current.id]);
  const Component = current.component;
  return (
    <Dialog title={t('shell.settings')} size="full" onClose={onClose} className="settings">
      {mobile
        ? <Select label={t('settings.page')} hideLabel value={current.id} options={pages.map((p) => ({ value: p.id, label: title(p.id) }))} onChange={go} />
        : (
          <nav className="settings-nav" aria-label={t('shell.settings')}>
            {pages.map((p) => <button key={p.id} type="button" aria-current={p === current ? 'page' : undefined} onClick={() => go(p.id)}><Icon name={p.icon} />{title(p.id)}</button>)}
          </nav>
        )}
      <div ref={content} className="settings-page"><h2>{title(current.id)}</h2><Component /></div>
    </Dialog>
  );
}
