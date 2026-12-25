import type { ReactNode } from 'react';
import { COLORS, type Project } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { dispatch, useEntity, useList } from '../../lib/hooks.ts';
import { viewPath } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { projectMenuItems } from '../../shell/projectMenu.tsx';
import { Icon, IconButton, MenuButton, projectIcon, tip } from '../../ui/index.ts';

/** Icon that says who can see a project. */
export function AccessMark({ project }: { project: Project }) {
  const mark = project.access === 'public' ? (['globe', t('collab.public')] as const) : project.access === 'restricted' && project.workspace_id ? (['lock', t('collab.restricted')] as const) : null;
  return mark && <span role="img" aria-label={mark[1]} className="item-mark" {...tip(mark[1])}><Icon name={mark[0]} size={15} /></span>;
}

export function ProjectRow({ project, before, level = 0, note, favorite = true, children }: { project: Project; before?: ReactNode; level?: number; note?: ReactNode; favorite?: boolean; children?: ReactNode }) {
  const { user_id } = getClient();
  const pref = useEntity('project_pref', `${project.id}:${user_id}`);
  const people = useList('project_member', { project_id: project.id }).length;
  return (
    <div className="item-row" style={{ ['--level' as string]: level }}>
      {before}
      <Icon name={projectIcon(project.icon)} color={COLORS[project.color]} />
      <div className="item-main">
        <span><a href={`#${viewPath(`project:${project.id}`)}`}>{project.name}</a> <AccessMark project={project} /></span>
        <small>{people > 1 && <span>{t('collab.members', { n: people })}</span>}{note}</small>
      </div>
      {children}
      {favorite && (
        <IconButton icon="star" className={pref?.is_favorite ? 'favorite on' : 'favorite'} label={t(pref?.is_favorite ? 'collab.remove_favorite' : 'collab.add_favorite', { name: project.name })}
          onClick={() => { dispatch({ type: 'project_pref_update', args: { id: project.id, is_favorite: !pref?.is_favorite } }); }} />
      )}
      <MenuButton items={() => projectMenuItems(project)} label={`${t('common.more')}: ${project.name}`} />
    </div>
  );
}
