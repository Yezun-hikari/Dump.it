import { useState } from 'react';
import { t } from '../i18n/index.ts';
import { useEntity } from '../lib/hooks.ts';
import { setQuery } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { ViewHeader } from '../shell/ViewHeader.tsx';
import { Button, EmptyState, Markdown, Tabs } from '../ui/index.ts';
import '../styles/collab.css';
import { TeamInsights, TeamPeople } from './collab/TeamPeople.tsx';
import { TeamProjects } from './collab/TeamProjects.tsx';
import { TeamLogo, TeamSettings } from './collab/TeamSettings.tsx';
import type { PageProps } from './index.tsx';

const TABS = [['projects', 'hash'], ['people', 'person_2'], ['insights', 'insights'], ['settings', 'settings']] as const;

/** `?tab=` selects the tab, `?preview=<project id>` shows a project that I have not joined. */
export default function Workspace({ route }: PageProps) {
  const workspace = useEntity('workspace', route.id);
  const role = useEntity('workspace_member', `${route.id}:${getClient().user_id}`)?.role;
  const [inviting, setInviting] = useState(false);
  if (!workspace || !role) return <><ViewHeader title={t('views.workspace')} /><EmptyState icon="person_2" title={t('collab.team_missing')} /></>;
  const guest = role === 'guest';
  const admin = role === 'admin';
  const tabs = TABS.filter(([id]) => !guest || id === 'projects' || id === 'settings');
  const tab = tabs.find(([id]) => id === route.query.tab)?.[0] ?? 'projects';
  const show = (id: string) => setQuery({ tab: id === 'projects' ? undefined : id, show: undefined }, { replace: true });
  return (
    <>
      <ViewHeader title={workspace.name} before={<TeamLogo workspace={workspace} size={32} />} actions={!guest && <Button icon="person_add" onClick={() => { show('people'); setInviting(true); }}>{t('collab.invite')}</Button>}>
        {workspace.description && <Markdown text={workspace.description} />}
        {guest && <p className="hint">{t('collab.guest_text')}</p>}
      </ViewHeader>
      <div className="page" key={workspace.id}>
        <Tabs label={workspace.name} tabs={tabs.map(([id, icon]) => ({ id, icon, label: t(`collab.tab_${id}`) }))} value={tab} onChange={show}>
          {tab === 'projects' && <TeamProjects workspace={workspace} admin={admin} guest={guest} />}
          {tab === 'people' && <TeamPeople workspace={workspace} admin={admin} inviting={inviting} onInviteClose={() => setInviting(false)} />}
          {tab === 'insights' && <TeamInsights workspace={workspace} />}
          {tab === 'settings' && <TeamSettings workspace={workspace} admin={admin} />}
        </Tabs>
      </div>
    </>
  );
}
