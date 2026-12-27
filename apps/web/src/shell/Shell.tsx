import { useDraggable } from '@dnd-kit/core';
import { Suspense, useEffect, useRef, type ComponentType, type KeyboardEvent, type PointerEvent } from 'react';
import type { Completion } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { dispatch, getSettings, useInbox, useIsMobile, useList, useSettings, useSyncStatus, useUser, useVersion } from '../lib/hooks.ts';
import { closeTopLayer } from '../lib/layers.ts';
import { useAlerts } from '../lib/alerts.ts';
import { useGithubConnection } from '../lib/github.ts';
import { useCompletedToday, useNativeSync } from '../lib/native-sync.ts';
import { closeOverlay, openOverlay, overlay } from '../lib/overlays.ts';
import { platform, type SharePayload } from '../lib/platform.ts';
import { getRoute, navigate, parseDeepLink, routePath, routeView, setQuery, useRoute, viewPath, type Route } from '../lib/router.ts';
import { getClient, logout } from '../lib/session.ts';
import { useShortcut } from '../lib/shortcuts.ts';
import { localValue } from '../lib/store.ts';
import { useApplyLook } from '../lib/theme.ts';
import { undoLast } from '../lib/toast.ts';
import { viewInfo } from '../lib/views.ts';
import { Avatar, Button, confirm, EmptyState, Icon, IconButton, MenuButton, Spinner, type MenuItems } from '../ui/index.ts';
import { useTrackRecent } from '../views/search/recent.ts';
import { GithubDetail, OVERLAYS, PAGES, Settings, TaskDetail } from '../views/index.tsx';
import { Celebration } from '../views/productivity/Celebration.tsx';
import { printPage } from '../views/tasks/print.ts';
import { Onboarding } from '../views/productivity/Onboarding.tsx';
import { DragProvider } from './dnd.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { copyLink, useLoadFeatures } from './projectMenu.tsx';
import { NavList } from './Sidebar.tsx';
import { StatusBanners } from './status.tsx';
import { sidebarOpen, ViewHeader } from './ViewHeader.tsx';

const WIDTH = { min: 220, normal: 280, max: 460 };
const sidebarWidth = localValue('dumpit.sidebar.width', WIDTH.normal);
const setWidth = (w: number) => sidebarWidth.set(Math.round(Math.max(WIDTH.min, Math.min(WIDTH.max, w))));

async function requestLogout() {
  const { pending } = getClient().status;
  if (pending && !(await confirm({ title: t('shell.logout_title'), text: t('shell.logout_text', { n: pending }), confirm: t('shell.logout_discard'), danger: true }))) return;
  await logout();
}

function accountMenu(): MenuItems {
  const { last_sync, syncing } = getClient().status;
  const time = last_sync ? new Date(last_sync).toLocaleTimeString(document.documentElement.lang, { hour: '2-digit', minute: '2-digit' }) : undefined;
  return [
    { label: t('shell.settings'), icon: 'settings', onSelect: () => setQuery({ settings: 'account' }) },
    { label: t('settings.status'), icon: 'face_smiling', onSelect: () => openOverlay('status') },
    { label: t('shell.theme'), icon: 'paintpalette', onSelect: () => setQuery({ settings: 'theme' }) },
    { label: t('shell.productivity'), icon: 'trophy', onSelect: () => navigate('/productivity') },
    { label: t('shell.activity'), icon: 'activity', onSelect: () => navigate('/reporting') },
    { separator: true },
    { label: t('shell.print'), icon: 'print', onSelect: printPage },
    { label: t('shell.shortcuts'), icon: 'keyboard', onSelect: () => openOverlay('shortcuts') },
    { label: t('shell.sync_now'), icon: 'sync', hint: syncing ? t('shell.syncing') : time, onSelect: () => { void getClient().sync(); } },
    { separator: true },
    { label: t('shell.logout'), icon: 'logout', onSelect: () => { void requestLogout(); } },
  ];
}

function AccountButton({ progress }: { progress: number | undefined }) {
  const user = useUser();
  return (
    <MenuButton items={accountMenu} label={`${t('shell.main_menu')}: ${user.name}`} align="start" className="account-button">
      <Avatar user={user} size={28} progress={progress} /><span className="nav-title">{user.name}</span><Icon name="chevron_down" size={16} />
    </MenuButton>
  );
}

function NotificationsLink() {
  const { user_id } = getClient();
  const unread = useList('notification', { user_id, is_unread: true }).length;
  return (
    <a className="icon-btn" href="#/notifications" aria-label={`${t('views.notifications')}${unread ? ` (${unread})` : ''}`} data-tip={t('views.notifications')}>
      <Icon name="bell" />{unread > 0 && <span className="dot" />}
    </a>
  );
}

function SyncState() {
  const { online, error, failed } = useSyncStatus();
  if (failed.length) return <IconButton icon="warning" className="warn" label={t('shell.sync_failed', { n: failed.length })} onClick={() => openOverlay('sync_failed')} />;
  if (online && !error) return null;
  return <IconButton icon={online ? 'warning' : 'offline'} className="warn" label={t(online ? 'shell.sync_error' : 'shell.offline')} onClick={() => { void getClient().sync(); }} />;
}

function Resizer() {
  const width = sidebarWidth.use();
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const { currentTarget: el, pointerId, clientX } = e;
    const start = sidebarWidth.get();
    const move = (m: globalThis.PointerEvent) => setWidth(start + m.clientX - clientX);
    el.setPointerCapture(pointerId);
    el.addEventListener('pointermove', move);
    el.addEventListener('lostpointercapture', () => el.removeEventListener('pointermove', move), { once: true });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -16, ArrowRight: 16, Home: -WIDTH.max, End: WIDTH.max }[e.key];
    if (!step) return;
    e.preventDefault();
    setWidth(width + step);
  };
  return (
    <div role="separator" aria-orientation="vertical" tabIndex={0} aria-label={t('shell.sidebar_resize')} aria-valuenow={width} aria-valuemin={WIDTH.min} aria-valuemax={WIDTH.max}
      className="resizer" onPointerDown={onPointerDown} onKeyDown={onKeyDown} onDoubleClick={() => setWidth(WIDTH.normal)} />
  );
}

/** Tap: Quick Add. Hold and drag: adds a task at that place of the list, see views/tasks/drag.tsx. */
function AddButton() {
  const { setNodeRef, listeners } = useDraggable({ id: 'add_task', data: { kind: 'add_task', id: '', label: t('shell.add_task') } });
  return <button ref={setNodeRef} type="button" className="fab" aria-label={t('shell.add_task')} onClick={() => openOverlay('quick_add')} {...listeners}><Icon name="plus" size={26} /></button>;
}

function BottomNav({ view }: { view: string }) {
  const { nav_bar } = useSettings();
  useVersion('project', 'filter', 'label', 'workspace');
  return (
    <nav className="bottom-nav" aria-label={t('shell.navigation')}>
      {(nav_bar.length ? nav_bar : ['today', 'upcoming', 'browse']).map((v) => {
        const info = viewInfo(v);
        return (
          <a key={v} href={`#${info.exists ? viewPath(v) : routePath('browse', '', { settings: 'navigation' })}`} aria-current={view === v ? 'page' : undefined}>
            <Icon name={info.icon} size={24} /><span>{info.exists ? info.title : t('shell.tab_missing')}</span>
          </a>
        );
      })}
    </nav>
  );
}

function BrowsePage({ progress, completed }: { progress: number | undefined; completed: Completion[] }) {
  return (
    <>
      <ViewHeader title={t('views.browse')} actions={
        <>
          <SyncState />
          <IconButton icon="search" label={t('shell.search')} onClick={() => openOverlay('search')} />
          <NotificationsLink />
          <IconButton icon="settings" label={t('shell.settings')} onClick={() => setQuery({ settings: 'account' })} />
        </>
      } />
      <AccountButton progress={progress} />
      <Onboarding completed={completed} />
      <NavList />
    </>
  );
}
const NotFound = () => (
  <>
    <ViewHeader title={t('views.not_found')} />
    <EmptyState icon="warning" title={t('views.not_found')} text={t('views.not_found_text')}><Button onClick={() => navigate('/')}>{t('views.go_home')}</Button></EmptyState>
  </>
);

/** Something from another app or a link: opens or prefills, never saves. */
function openShare(share: SharePayload) {
  if (share.target === 'comment') openOverlay('share_comment', { share });
  else openOverlay('quick_add', { share, prefill: { content: [share.title, share.text, share.url].filter(Boolean).join(' ') } });
}
function openLink(link: string) {
  const target = parseDeepLink(link);
  if (target?.quickAdd) openOverlay('quick_add', { prefill: target.quickAdd });
  else if (target?.path) navigate(target.path);
}

function usePlatformEvents() {
  useEffect(() => {
    const off = [
      platform.on('open', openLink), platform.on('share', openShare),
      platform.on('resume', () => { void getClient().sync(); }),
      platform.on('reminder_action', ({ task_id, action, at }) => {
        if (action === 'complete' && getClient().store.get('task', task_id)?.checked === false) dispatch({ type: 'task_complete', args: { id: task_id, completed_at: at } });
      }),
    ];
    window.dumpitBack = () => {
      if (closeTopLayer()) return true;
      if (history.length <= 1 || `#${viewPath(getSettings().home_view)}` === location.hash) return false;
      history.back();
      return true;
    };
    // Share target of the installed web app, see manifest.webmanifest.
    const q = new URLSearchParams(location.search);
    if (q.has('share_title') || q.has('share_text') || q.has('share_url')) {
      history.replaceState(null, '', `/${location.hash}`);
      openShare({ target: 'task', title: q.get('share_title') ?? undefined, text: q.get('share_text') ?? undefined, url: q.get('share_url') ?? undefined });
    }
    const onMessage = (e: MessageEvent) => { if (e.data?.type === 'open') openLink(String(e.data.route)); }; // click on a push message
    navigator.serviceWorker?.addEventListener('message', onMessage);
    return () => {
      off.forEach((f) => f());
      delete window.dumpitBack;
      navigator.serviceWorker?.removeEventListener('message', onMessage);
    };
  }, []);
}

/** Shortcuts that work everywhere. Those of lists and tasks are registered by the views. */
function useGlobalShortcuts(mobile: boolean) {
  useShortcut('quick_add', () => openOverlay('quick_add'));
  useShortcut('ramble', () => openOverlay('quick_add', { ramble: true }));
  useShortcut('new_project', () => openOverlay('project'));
  useShortcut('search', () => openOverlay('search'));
  useShortcut('command_menu', () => openOverlay('search', { commands: true }));
  useShortcut('go_project', () => openOverlay('search'));
  useShortcut('go_label', () => openOverlay('search'));
  useShortcut('go_section', () => openOverlay('search'));
  useShortcut('undo', undoLast);
  useShortcut('toggle_sidebar', () => sidebarOpen.set(!sidebarOpen.get()), !mobile);
  useShortcut('show_shortcuts', () => openOverlay('shortcuts'));
  useShortcut('open_help', () => openOverlay('shortcuts'));
  useShortcut('print', printPage);
  useShortcut('copy_link', () => { const { name, id } = getRoute(); void copyLink(routePath(name, id)); });
  useShortcut('focus_sidebar', () => {
    const side = document.querySelector('.sidebar');
    if (!side || side.contains(document.activeElement)) document.getElementById('main')?.focus();
    else (side.querySelector<HTMLElement>('[data-nav][aria-current]') ?? side.querySelector<HTMLElement>('[data-nav]'))?.focus();
  });
  useShortcut('go_home', () => navigate('/'));
  useShortcut('go_inbox', () => navigate('/inbox'));
  useShortcut('go_today', () => navigate('/today'));
  useShortcut('go_upcoming', () => navigate('/upcoming'));
  useShortcut('go_filters_labels', () => navigate('/filters-labels'));
  useShortcut('go_reporting', () => navigate('/reporting'));
  useShortcut('open_productivity', () => navigate('/productivity'));
  useShortcut('open_notifications', () => navigate('/notifications'));
  useShortcut('open_settings', () => setQuery({ settings: 'account' }));
  useShortcut('open_theme', () => setQuery({ settings: 'theme' }));
  useShortcut('open_profile_menu', () => { document.querySelector<HTMLElement>('.account-button')?.click(); });
}

function OverlayHost() {
  const open = overlay.use();
  if (!open) return null;
  const Component = OVERLAYS[open.name] as ComponentType<{ onClose(): void }>;
  return <ErrorBoundary key={open.key}><Suspense fallback={null}><Component {...open.props} onClose={closeOverlay} /></Suspense></ErrorBoundary>;
}

export function Shell() {
  const route = useRoute();
  const { home_view, karma_enabled, daily_goal } = useSettings();
  const mobile = useIsMobile();
  const open = sidebarOpen.use() && !mobile;
  const width = sidebarWidth.use();
  const inbox = useInbox();
  const completed = useCompletedToday();
  const main = useRef<HTMLElement>(null);
  useApplyLook();
  useNativeSync(completed);
  useAlerts(completed);
  usePlatformEvents();
  useGlobalShortcuts(mobile);
  useTrackRecent(route);
  useLoadFeatures();
  useGithubConnection();

  // "/" is only an address for the home view; pages for logged-out people make no sense here.
  const go_home = ['home', 'login', 'register', 'forgot', 'server', 'reset'].includes(route.name) || (route.name === 'browse' && !mobile);
  useEffect(() => {
    if (!go_home) return;
    const { token: _, ...query } = route.query;
    const path = viewPath(home_view);
    navigate(Object.keys(query).length ? `${path}?${new URLSearchParams(query)}` : path, { replace: true });
  }, [go_home, home_view, route]);

  const path = routePath(route.name, route.id);
  const shown = useRef(path);
  useEffect(() => {
    if (shown.current === path) return;
    shown.current = path;
    main.current?.scrollTo(0, 0);
    // Screen readers continue in the new page; people who move through the sidebar with the arrows keep the focus there.
    if (document.activeElement === document.body) main.current?.focus({ preventScroll: true });
  }, [path]);

  const progress = karma_enabled && daily_goal ? completed.length / daily_goal : undefined;
  const view = routeView(route);
  const Page = PAGES[route.name as Route['name']];
  const { task, settings, issue } = route.query;
  return (
    <DragProvider>
      <div className={`shell ${open ? 'with-sidebar' : ''}`} style={{ ['--sidebar-width' as string]: `${width}px` }}>
        <a className="skip-link" href="#main" onClick={(e) => { e.preventDefault(); main.current?.focus(); }}>{t('shell.skip_to_content')}</a>
        {open && (
          <aside className="sidebar">
            <div className="sidebar-top">
              <AccountButton progress={progress} />
              <SyncState />
              <NotificationsLink />
              <IconButton icon="sidebar" label={t('shell.sidebar_hide')} shortcut="toggle_sidebar" onClick={() => sidebarOpen.set(false)} />
            </div>
            <div className="sidebar-actions">
              <button type="button" className="add-task" onClick={() => openOverlay('quick_add')} data-tip={t('shell.add_task')} data-tip-keys="Q"><Icon name="plus" />{t('shell.add_task')}</button>
              <IconButton icon="search" label={t('shell.search')} shortcut="command_menu" onClick={() => openOverlay('search')} />
            </div>
            <Onboarding completed={completed} />
            <NavList />
            <Resizer />
          </aside>
        )}
        <main id="main" ref={main} tabIndex={-1}>
          <StatusBanners />
          <ErrorBoundary key={path}>
            <Suspense fallback={<div className="page-loading"><Spinner /></div>}>
              {go_home ? null : route.name === 'browse' ? <BrowsePage progress={progress} completed={completed} /> : Page ? <Page route={route as Route} /> : <NotFound />}
            </Suspense>
          </ErrorBoundary>
        </main>
        {mobile && <AddButton />}
        {mobile && <BottomNav view={view === 'inbox' ? `project:${inbox?.id}` : view} />}
      </div>
      {issue && <ErrorBoundary key={issue}><Suspense fallback={null}><GithubDetail issue={issue} onClose={() => setQuery({ issue: undefined })} /></Suspense></ErrorBoundary>}
      <ErrorBoundary key={`${task}/${settings}`}>
        <Suspense fallback={null}>
          {task && <TaskDetail id={task} onClose={() => setQuery({ task: undefined })} />}
          {settings && <Settings page={settings} onClose={() => setQuery({ settings: undefined })} />}
        </Suspense>
      </ErrorBoundary>
      <OverlayHost />
      <Celebration completed={completed} />
    </DragProvider>
  );
}
