import { useState } from 'react';
import type { ID } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { dispatch } from '../../lib/hooks.ts';
import { getClient } from '../../lib/session.ts';
import { Button, Dialog, Select } from '../../ui/index.ts';
import { moveProjects } from './bulk.ts';
import { myTeams } from './teams.ts';

export const names = (ids: ID[]) => ids.map((id) => getClient().store.get('project', id)?.name).join(', ');

export function BulkMove({ ids, onClose, onDone }: { ids: ID[]; onClose(): void; onDone(): void }) {
  const { store, user_id } = getClient();
  const teams = myTeams();
  const [team, setTeam] = useState(() => ids.map((id) => store.get('project', id)?.workspace_id).find((id) => teams.some((w) => w.id === id)) ?? teams[0]?.id ?? '');
  const [folder, setFolder] = useState('');
  const folders = store.list('folder', { workspace_id: team }).sort((a, b) => a.name.localeCompare(b.name));
  const { commands, skipped } = moveProjects(store, user_id, ids, team, folder || null);
  const whole = commands.some((c) => c.type === 'project_move_to_workspace');
  return (
    <Dialog title={t('collab.bulk_move', { n: ids.length })} size="s" onClose={onClose} onSubmit={() => { if (commands.length && dispatch(commands, { toast: t('collab.bulk_moved') })) onDone(); }} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" disabled={!commands.length}>{t('collab.move')}</Button></>
    }>
      <Select label={t('collab.move_team')} value={team} options={teams.map((w) => ({ value: w.id, label: w.name }))} data-autofocus onChange={(v) => { setTeam(v); setFolder(''); }} />
      <Select label={t('collab.move_folder')} value={folder} options={[{ value: '', label: t('common.none') }, ...folders.map((f) => ({ value: f.id, label: f.name }))]} onChange={setFolder} />
      {whole && <p className="hint">{t('collab.bulk_move_personal')}</p>}
      {skipped.length > 0 && <p className="note">{t('collab.bulk_move_skipped', { names: names(skipped) })}</p>}
    </Dialog>
  );
}
