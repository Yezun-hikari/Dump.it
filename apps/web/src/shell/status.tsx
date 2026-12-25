import { DEMO } from '../lib/demo.ts';
import { errorText, useSyncStatus } from '../lib/hooks.ts';
import { t } from '../i18n/index.ts';
import { openOverlay } from '../lib/overlays.ts';
import { platform } from '../lib/platform.ts';
import { getClient } from '../lib/session.ts';
import { createValue } from '../lib/store.ts';
import { toast } from '../lib/toast.ts';
import { Button, Dialog, Icon } from '../ui/index.ts';

/** Set by main.tsx when a new version was installed in the background. */
export const updateReady = createValue<{ apply(): void } | null>(null);

const demoNote = createValue(DEMO);

export function StatusBanners() {
  const { online, error, pending, failed } = useSyncStatus();
  const update = updateReady.use();
  const demo = demoNote.use();
  return (
    <div role="status" className="banners">
      {demo && <p className="banner"><Icon name="info" size={18} />{t('shell.demo')}<a href="https://yezun.de/Dump.it/guide/getting-started">{t('shell.demo_install')}</a><Button variant="ghost" onClick={() => demoNote.set(false)}>{t('common.close')}</Button></p>}
      {!online ? <p className="banner"><Icon name="offline" size={18} />{pending ? t('shell.offline_pending', { n: pending }) : t('shell.offline')}</p>
        : error && <p className="banner banner-warning"><Icon name="warning" size={18} />{t('shell.sync_error')}<Button variant="ghost" onClick={() => { void getClient().sync(); }}>{t('common.retry')}</Button></p>}
      {failed.length > 0 && <p className="banner banner-warning"><Icon name="warning" size={18} />{t('shell.sync_failed', { n: failed.length })}<Button variant="ghost" onClick={() => openOverlay('sync_failed')}>{t('shell.sync_details')}</Button></p>}
      {update && <p className="banner"><Icon name="info" size={18} />{t('shell.update_ready')}<Button variant="ghost" onClick={update.apply}>{t('shell.update_reload')}</Button></p>}
    </div>
  );
}

/** The texts inside a command are what the user may want to save; ids are not. */
function describe(args: Record<string, unknown>): string {
  return Object.entries(args).flatMap(([k, v]) => (typeof v === 'string' && v && !/(^|_)id$|_key$|_token$|_date$|_at$/.test(k) ? [v] : [])).join(' · ');
}

export function FailedDialog({ onClose }: { onClose(): void }) {
  const { failed } = useSyncStatus();
  const rows = failed.map((f) => ({ id: f.command.uuid, what: f.command.type.replaceAll('_', ' '), text: describe(f.command.args), why: errorText(f) }));
  return (
    <Dialog title={t('shell.sync_failed_title')} onClose={onClose} footer={
      <>
        <Button onClick={() => {
          platform.copyText(rows.map((r) => `${r.what}: ${r.text} (${r.why})`).join('\n')).then(() => toast(t('common.copied')), () => toast(t('common.copy_failed'), { kind: 'error' }));
        }}>{t('shell.sync_copy')}</Button>
        <Button variant="primary" onClick={() => { void getClient().dismissFailed(); onClose(); }}>{t('shell.sync_discard')}</Button>
      </>
    }>
      <p>{t('shell.sync_failed_text')}</p>
      <ul className="failed-list">{rows.map((r) => <li key={r.id}><strong>{r.text || r.what}</strong><small>{r.what} · {r.why}</small></li>)}</ul>
    </Dialog>
  );
}
