import { Suspense, useEffect } from 'react';
import { t } from '../i18n/index.ts';
import { platform } from '../lib/platform.ts';
import type { Route } from '../lib/router.ts';
import { closeWindow } from '../lib/session.ts';
import { useApplyLook } from '../lib/theme.ts';
import { Button, EmptyState, IconButton } from '../ui/index.ts';
import { OVERLAYS } from '../views/index.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';

const Form = OVERLAYS.quick_add;

/** Content of the small frameless window of the desktop shell. The Quick Add dialog fills it, see `data-window` in shell.css. */
function Frame({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    document.body.dataset.window = 'quick-add';
    return () => { delete document.body.dataset.window; };
  }, []);
  return <main id="main" className="quick-add-window"><div className="drag-area">{t('common.app_name')}</div><ErrorBoundary>{children}</ErrorBoundary></main>;
}
function Ready({ route }: { route: Route }) {
  useApplyLook();
  return <Suspense fallback={null}><Form ramble={route.query.ramble === '1'} onClose={() => { void closeWindow(); }} /></Suspense>;
}

export function QuickAddWindow({ route, active }: { route: Route; active: boolean }) {
  return (
    <Frame>
      {active ? <Ready route={route} /> : (
        <>
          <IconButton icon="close" label={t('common.close')} className="window-close" onClick={() => window.close()} />
          <EmptyState icon="person" title={t('shell.quick_add_login')}>
            {platform.native?.openWindow && <Button variant="primary" onClick={() => { platform.native!.openWindow!('/login'); window.close(); }}>{t('shell.open_app')}</Button>}
          </EmptyState>
        </>
      )}
    </Frame>
  );
}
