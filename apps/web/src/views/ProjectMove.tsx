import { useState } from 'react';
import { t } from '../i18n/index.ts';
import { dispatch } from '../lib/hooks.ts';
import type { Overlays } from '../lib/overlays.ts';
import { getClient } from '../lib/session.ts';
import { descendants } from '../shell/projectMenu.tsx';
import { Button, Dialog, Select } from '../ui/index.ts';
import { myTeams } from './collab/teams.ts';

/** From personal to a team, or back. */
export default function ProjectMove({ id, onClose }: Overlays['project_move'] & { onClose(): void }) {
  const { store } = getClient();
  const project = store.get('project', id);
  const teams = myTeams();
  const [team, setTeam] = useState(teams[0]?.id ?? '');
  const [access, setAccess] = useState(teams[0]?.default_access ?? 'team');
  const [folder, setFolder] = useState('');
  if (!project) return null;
  const { name, workspace_id } = project;
  const subs = workspace_id ? 0 : descendants(id).length;
  const folders = team ? store.list('folder', { workspace_id: team }).sort((a, b) => a.name.localeCompare(b.name)) : [];
  const submit = () => {
    const command = workspace_id
      ? { type: 'project_move_to_personal', args: { id } }
      : { type: 'project_move_to_workspace', args: { id, workspace_id: team, access, ...(!subs && folder && { folder_id: folder }) } };
    if (dispatch(command, { toast: t('collab.moved') })) onClose();
  };
  return (
    <Dialog title={t(workspace_id ? 'collab.move_personal_title' : 'collab.move_title', { name })} size="s" onClose={onClose} onSubmit={submit} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" disabled={!workspace_id && !team}>{t(workspace_id ? 'collab.move_personal' : 'collab.move')}</Button></>
    }>
      {workspace_id ? <p>{t('collab.move_personal_text')}</p> : (
        <>
          <Select label={t('collab.move_team')} value={team} options={teams.map((w) => ({ value: w.id, label: w.name }))} data-autofocus
            onChange={(v) => { setTeam(v); setFolder(''); setAccess(store.get('workspace', v)!.default_access); }} />
          <Select label={t('collab.access')} value={access} options={(['team', 'restricted'] as const).map((value) => ({ value, label: t(`collab.access_${value}`) }))} hint={t(`collab.access_${access}_text`)} onChange={setAccess} />
          {subs > 0
            ? <p className="note">{t('collab.move_subs', { n: subs })}</p>
            : folders.length > 0 && <Select label={t('collab.move_folder')} value={folder} options={[{ value: '', label: t('common.none') }, ...folders.map((f) => ({ value: f.id, label: f.name }))]} onChange={setFolder} />}
          {store.list('project_member', { project_id: id }).length > 1 && <p className="hint">{t('collab.move_guests')}</p>}
        </>
      )}
    </Dialog>
  );
}
