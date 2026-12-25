import { useState } from 'react';
import { t } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { useAction } from '../lib/hooks.ts';
import type { Overlays } from '../lib/overlays.ts';
import { platform } from '../lib/platform.ts';
import { getClient } from '../lib/session.ts';
import { Button, Dialog, Switch } from '../ui/index.ts';

export default function ProjectExport({ id, onClose }: Overlays['project_export'] & { onClose(): void }) {
  const project = getClient().store.get('project', id);
  const [relative, setRelative] = useState(false);
  const name = project?.is_inbox ? t('views.inbox') : project?.name ?? '';
  const [run, busy] = useAction(async () => {
    await getClient().sync(); // the server exports what it knows
    const file = await api.blob(`/projects/${id}/export`, { relative_dates: relative });
    await platform.saveFile(`${name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')}.csv`, file);
    onClose();
  });
  if (!project) return null;
  return (
    <Dialog title={t('templates.export_title', { name })} onClose={onClose} onSubmit={() => { if (!busy) void run(); }} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" icon="download" busy={busy} data-autofocus>{t('templates.export_run')}</Button></>
    }>
      <p>{t('templates.export_text')}</p>
      <Switch label={t('templates.export_relative')} hint={t('templates.export_relative_hint')} checked={relative} onChange={setRelative} />
    </Dialog>
  );
}
