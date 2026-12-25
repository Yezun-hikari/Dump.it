import { Suspense, useSyncExternalStore } from 'react';
import { AuthScreen, LINK_PAGES } from '../auth/AuthScreens.tsx';
import { detectLang, setLang, t } from '../i18n/index.ts';
import { errorText, getSettings, useSyncStatus } from '../lib/hooks.ts';
import { platform } from '../lib/platform.ts';
import { useRoute, type Route } from '../lib/router.ts';
import { getClient, getServer, logout, session } from '../lib/session.ts';
import { listenForShortcuts } from '../lib/shortcuts.ts';
import { Button, ConfirmHost, EmptyState, Logo, Spinner, ToastHost, TooltipHost } from '../ui/index.ts';
import { PublicProject } from '../views/index.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { QuickAddWindow } from './QuickAddWindow.tsx';
import { Shell } from './Shell.tsx';
import { useTitle } from './ViewHeader.tsx';

listenForShortcuts();

function Loading() {
  return <main id="main" className="splash"><Logo size={56} /><Spinner /></main>;
}

/** Until the first synchronisation has finished there is nothing to show. */
function FirstSync() {
  const { error, online, syncing } = useSyncStatus();
  useTitle('');
  if (!error && online) return <main id="main" className="splash"><Logo size={56} /><Spinner label={t('shell.first_sync')} /><p>{t('shell.first_sync')}</p></main>;
  return (
    <main id="main" className="splash">
      <EmptyState icon="offline" title={t('shell.first_sync_failed')} text={errorText({ code: online ? error : 'network' })}>
        <Button variant="primary" busy={syncing} onClick={() => { void getClient().sync(); }}>{t('common.retry')}</Button>
        <Button onClick={() => { void logout(); }}>{t('shell.logout')}</Button>
      </EmptyState>
    </main>
  );
}

function Active({ route }: { route: Route }) {
  const { ready } = useSyncStatus();
  if (!ready) return <FirstSync />;
  if (route.name === 'quick-add') return <QuickAddWindow route={route} active />;
  if (LINK_PAGES.includes(route.name)) return <AuthScreen route={route} />;
  return <Shell />;
}

function Content() {
  const route = useRoute() as Route;
  const state = session.use();
  if (state.phase === 'starting') return <Loading />;
  if (route.name === 'public' && !(platform.needsServerUrl && !getServer())) return <Suspense fallback={<Loading />}><PublicProject route={route} /></Suspense>;
  if (state.phase === 'active') return <Active route={route} />;
  if (route.name === 'quick-add') return <QuickAddWindow route={route} active={false} />;
  return <AuthScreen route={route} expired={state.expired} />;
}

const noop = () => () => {};
export function App() {
  const state = session.use();
  const client = state.phase === 'active' ? state.client : null;
  const lang = useSyncExternalStore(client?.subscribe ?? noop, () => (client?.status.ready ? getSettings().lang : detectLang()));
  setLang(lang); // before the children render; the key below makes all of them render again
  return (
    <div key={lang} className="app">
      <ErrorBoundary><Content /></ErrorBoundary>
      <ConfirmHost />
      <ToastHost />
      <TooltipHost />
    </div>
  );
}
