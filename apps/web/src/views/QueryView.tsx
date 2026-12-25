import { useMemo } from 'react';
import { FilterError, runFilter } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { useFilterEnv, useList, useVersion } from '../lib/hooks.ts';
import { openOverlay } from '../lib/overlays.ts';
import { routeView } from '../lib/router.ts';
import { tasksOf, viewInfo } from '../lib/views.ts';
import { ViewHeader } from '../shell/ViewHeader.tsx';
import { Button, EmptyState, IconButton, InlineMarkdown } from '../ui/index.ts';
import type { PageProps } from './index.tsx';
import { QueryError } from './search/QueryError.tsx';
import { DisplayMenu } from './tasks/DisplayMenu.tsx';
import type { TaskGroup } from './tasks/model.ts';
import { useViewOptions } from './tasks/options.ts';
import { ViewBody } from './tasks/ViewBody.tsx';
import '../styles/search.css';

/** Views that find tasks in all projects: assigned to me, a label, a filter with one or several lists. */
export default function QueryView({ route }: PageProps) {
  const { name, id } = route;
  const view = routeView(route);
  useVersion('project', 'filter', 'label', 'workspace');
  const env = useFilterEnv();
  const tasks = useList('task', { checked: false });
  const { options, changed } = useViewOptions(view);
  const filter = name === 'filter' ? env.store.get('filter', id) : undefined;
  const label = name === 'label' ? env.store.list('label', { user_id: env.user_id, name: id })[0] : undefined;
  const result = useMemo((): { lists: TaskGroup[] } | { error: FilterError } => {
    if (!filter) return { lists: [{ title: '', tasks: tasksOf(view, tasks, env) }] };
    try {
      return { lists: runFilter(filter.query, filter.lang, tasks, env) };
    } catch (e) {
      if (e instanceof FilterError) return { error: e };
      throw e;
    }
  }, [filter, view, tasks, env]);
  const context = useMemo(() => ({ view }), [view]);
  const info = viewInfo(view);
  if (!info.exists) {
    return <><ViewHeader title={t('views.not_found')} /><EmptyState icon="warning" title={t('views.not_found')} text={t('views.not_found_text')} /></>;
  }
  const edit = filter ? () => openOverlay('filter', { id }) : name === 'label' ? () => openOverlay('label', label ? { id: label.id } : { name: id }) : null;
  return (
    <>
      <ViewHeader title={info.title} actions={
        <>
          {edit && <IconButton icon="edit" label={t(filter ? 'tasks.query_edit' : 'tasks.label_edit')} onClick={edit} />}
          <DisplayMenu options={options} context={context} changed={changed} />
        </>
      }>
        {filter?.description && <p className="view-note"><InlineMarkdown text={filter.description} /></p>}
      </ViewHeader>
      {'error' in result
        ? <EmptyState icon="warning" title={t('tasks.query_error')} text={<QueryError query={filter!.query} error={result.error} />}><Button variant="primary" onClick={edit!}>{t('tasks.query_edit')}</Button></EmptyState>
        : (
          <ViewBody lists={result.lists} options={options} context={context} empty={
            name === 'assigned' ? { icon: 'assigned', title: t('tasks.empty_assigned'), text: t('tasks.empty_assigned_text') }
              : { icon: info.icon, title: t('tasks.empty_view'), text: t(filter ? 'tasks.empty_filter_text' : 'tasks.empty_label_text') }
          } />
        )}
    </>
  );
}
