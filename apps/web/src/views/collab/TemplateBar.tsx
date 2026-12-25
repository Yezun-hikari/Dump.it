import type { ID, Project } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api, ApiError } from '../../lib/api.ts';
import { dispatch, useAction, useEntity } from '../../lib/hooks.ts';
import { navigate, viewPath } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Button, confirm } from '../../ui/index.ts';

/** The server works with what it has, so nothing may still wait on this device. */
async function syncAll() {
  await getClient().sync();
  const { pending, error } = getClient().status;
  if (pending || error) throw new ApiError(0, 'network', '');
}

/** Opens the content of a template as a project, or goes on with the one that is already open. */
export async function editContent(template_id: ID): Promise<void> {
  const { store, user_id } = getClient();
  let id = store.list('project', { template_id, owner_id: user_id })[0]?.id;
  if (!id) {
    await syncAll();
    const made = await api.post<{ project_id: ID; problem_count: number }>(`/templates/${template_id}/edit`);
    await getClient().sync();
    id = made.project_id;
    if (made.problem_count) toast(t('templates.lost', { n: made.problem_count }), { kind: 'error' });
  }
  navigate(viewPath(`project:${id}`));
}

/** Above a project that is the open content of a template. */
export function TemplateBar({ project }: { project: Project }) {
  const template = useEntity('template', project.template_id);
  const back = () => navigate(`/templates?category=${template?.workspace_id ?? 'mine'}`);
  const [save, busy] = useAction(async () => {
    await syncAll();
    await api.put(`/projects/${project.id}/template`, {});
    back(); // before the sync takes the project away
    await getClient().sync();
    toast(t('templates.saved'));
  });
  // Without its template it is a normal project, which can be saved as a new one.
  if (!template || project.owner_id !== getClient().user_id) return null;
  const discard = async () => {
    if (await confirm({ title: t('templates.discard_title', { name: template.name }), text: t('templates.discard_text'), confirm: t('templates.discard'), danger: true })
      && dispatch({ type: 'project_delete', args: { id: project.id } })) back();
  };
  return (
    <div className="note template-bar">
      <p><strong>{t('templates.editing', { name: template.name })}</strong> {t('templates.editing_text')}</p>
      <div className="button-row"><Button variant="primary" busy={busy} onClick={() => { void save(); }}>{t('templates.save_content')}</Button><Button disabled={busy} onClick={() => { void discard(); }}>{t('templates.discard')}</Button></div>
    </div>
  );
}
