import type { Project, Section, Task, UserPublic } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { api } from '../../lib/api.ts';
import { useAction, useSettings } from '../../lib/hooks.ts';
import { navigate, viewPath } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { toast } from '../../lib/toast.ts';
import { Avatar, Button, Dialog, Markdown } from '../../ui/index.ts';
import { Loaded, Note, useRemote } from '../settings/parts.tsx';
import { Outline } from './Outline.tsx';

export async function joinProject(id: string, name: string): Promise<void> {
  await api.post(`/projects/${id}/join`);
  await getClient().sync();
  toast(t('collab.joined', { name }));
  navigate(viewPath(`project:${id}`));
}

interface Preview { project: Project; sections: Section[]; tasks: Task[]; members: { role: string; user: UserPublic }[] }
/** A project of the team that I have not joined. */
export function PreviewDialog({ id, onClose }: { id: string; onClose(): void }) {
  const settings = useSettings();
  const preview = useRemote<Preview>(`/projects/${encodeURIComponent(id)}/preview`);
  const project = preview.data?.project;
  const [join, busy] = useAction(() => joinProject(id, project?.name ?? ''));
  return (
    <Dialog title={project?.name ?? t('collab.preview')} size="l" onClose={onClose} footer={
      <><Button onClick={onClose}>{t('common.close')}</Button><Button variant="primary" busy={busy} disabled={!project} onClick={() => { void join(); }}>{t('collab.join')}</Button></>
    }>
      <Loaded from={preview}>{(data) => {
        const names = new Map(data.members.map((m) => [m.user.id, m.user.name]));
        return (
          <>
            <Note>{t('collab.preview_text')}</Note>
            <p className="avatars">{data.members.slice(0, 12).map((m) => <Avatar key={m.user.id} user={m.user} size={26} />)}<span className="hint">{t('collab.members', { n: data.members.length })}</span></p>
            {data.project.description && <Markdown text={data.project.description} />}
            <Outline sections={data.sections} tasks={data.tasks.map(({ assignee_id, ...x }) => ({ ...x, assignee: assignee_id && names.get(assignee_id) }))} settings={settings} />
          </>
        );
      }}</Loaded>
    </Dialog>
  );
}
