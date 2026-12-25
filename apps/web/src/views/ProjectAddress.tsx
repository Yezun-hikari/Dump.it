import { t } from '../i18n/index.ts';
import type { Overlays } from '../lib/overlays.ts';
import { SecretDialog } from './settings/parts.tsx';

/** A new mail or calendar address of a project. The server does not show it again. */
export default function ProjectAddress({ kind, value, onClose }: Overlays['project_address'] & { onClose(): void }) {
  const mail = kind === 'mail';
  return (
    <SecretDialog title={t(mail ? 'settings.mail_created' : 'settings.feed_created')} label={t(mail ? 'settings.mail_address' : 'settings.feed_url')} value={value} onClose={onClose}>
      <p>{t(mail ? 'settings.mail_in_text' : 'settings.feed_help')}</p>
      <p className="hint">{t('collab.address_manage')}</p>
    </SecretDialog>
  );
}
