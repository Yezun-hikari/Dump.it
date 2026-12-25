import { useMemo, useState } from 'react';
import type { Task } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { useList } from '../lib/hooks.ts';
import { plainText } from '../lib/native-sync.ts';
import type { Overlays } from '../lib/overlays.ts';
import { toast } from '../lib/toast.ts';
import { viewInfo } from '../lib/views.ts';
import { Button, Dialog } from '../ui/index.ts';
import { Composer } from './task/Comments.tsx';
import { search } from './task/logic.ts';
import { PickList } from './task/PickList.tsx';

/** Content shared from another app becomes a comment of the chosen task. */
export default function ShareComment({ share, onClose }: Overlays['share_comment'] & { onClose(): void }) {
  const tasks = useList('task', { checked: false });
  const [task, setTask] = useState<Task | null>(null);
  const initial = useMemo(() => ({ text: [share.title, share.text, share.url].filter(Boolean).join('\n'), files: share.files }), [share]);
  const recent = useMemo(() => [...tasks].sort((a, b) => (a.updated_at > b.updated_at ? -1 : 1)), [tasks]);
  return (
    <Dialog title={t('detail.share_title')} onClose={onClose}>
      {task ? (
        <>
          <p><strong>{plainText(task.content)}</strong> <Button variant="ghost" onClick={() => setTask(null)}>{t('detail.share_change')}</Button></p>
          <Composer project_id={task.project_id} task_id={task.id} initial={initial} autoFocus onDone={() => { toast(t('detail.share_done')); onClose(); }} />
        </>
      ) : (
        <PickList label={t('detail.share_pick')} options={(query) => search(recent, query, (x) => plainText(x.content)).slice(0, 30).map((x) => {
          const info = viewInfo(`project:${x.project_id}`);
          return { id: x.id, label: plainText(x.content), icon: info.icon, hint: info.title, run: () => setTask(x) };
        })} />
      )}
    </Dialog>
  );
}
