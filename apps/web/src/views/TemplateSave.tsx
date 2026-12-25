import { useState } from 'react';
import { LIMITS } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { useAction } from '../lib/hooks.ts';
import type { Overlays } from '../lib/overlays.ts';
import { navigate } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { toast } from '../lib/toast.ts';
import { Button, Dialog, Input, Select, Textarea } from '../ui/index.ts';
import { myTeams } from './collab/teams.ts';

export const MAX_ABOUT = 1000;
export default function TemplateSave({ project_id, onClose }: Overlays['template_save'] & { onClose(): void }) {
  const project = getClient().store.get('project', project_id);
  const teams = myTeams();
  const title = project?.is_inbox ? t('views.inbox') : project?.name ?? '';
  const [name, setName] = useState(title);
  const [about, setAbout] = useState('');
  const [place, setPlace] = useState(teams.some((w) => w.id === project?.workspace_id) ? project!.workspace_id! : '');
  const [run, busy] = useAction(async () => {
    await getClient().sync();
    await api.post(`/projects/${project_id}/template`, { name: name.trim(), about: about.trim(), ...(place && { workspace_id: place }) });
    await getClient().sync();
    toast(t('templates.saved'), { action: { label: t('templates.open'), run: () => navigate(`/templates?category=${place || 'mine'}`) } });
    onClose();
  });
  if (!project) return null;
  return (
    <Dialog title={t('templates.save_title', { name: title })} onClose={onClose} onSubmit={() => { if (name.trim() && !busy) void run(); }} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" busy={busy} disabled={!name.trim()}>{t('templates.save')}</Button></>
    }>
      <p className="hint">{t('templates.save_text')}</p>
      <Input label={t('templates.name')} value={name} maxLength={LIMITS.project_name} autoFocus onChange={(e) => setName(e.target.value)} />
      <Textarea label={t('templates.about')} hint={t('templates.about_hint')} value={about} rows={3} maxLength={MAX_ABOUT} onChange={(e) => setAbout(e.target.value)} />
      {teams.length > 0 && <Select label={t('templates.visible')} value={place} onChange={setPlace} options={[{ value: '', label: t('templates.only_me') }, ...teams.map((w) => ({ value: w.id, label: t('templates.team', { name: w.name }) }))]} />}
    </Dialog>
  );
}
