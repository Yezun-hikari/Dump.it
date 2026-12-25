import { flushSync } from 'react-dom';
import { t } from '../../i18n/index.ts';
import { Button, Dialog, Icon, Markdown, Switch } from '../../ui/index.ts';
import { useMoment } from '../task/Comments.tsx';
import type { ViewTask } from './model.ts';
import { printDetails, printOptions } from './print.ts';
import { useInfo } from './TaskItem.tsx';

export default function PrintDialog({ onClose }: { onClose(): void }) {
  const options = printOptions.use();
  // Paper shows an open dialog instead of the page, so this one has to be gone first.
  const print = () => { flushSync(onClose); window.print(); };
  return (
    <Dialog title={t('shell.print')} size="s" onClose={onClose} onSubmit={print} footer={
      <>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" data-autofocus>{t('shell.print')}</Button>
      </>
    }>
      <Switch label={t('tasks.print_descriptions')} checked={options.descriptions} onChange={(descriptions) => printOptions.set({ ...options, descriptions })} />
      <Switch label={t('tasks.print_comments')} checked={options.comments} onChange={(comments) => printOptions.set({ ...options, comments })} />
    </Dialog>
  );
}

/** Description and comments below a task, only on paper. */
export function PrintDetails({ task }: { task: ViewTask }) {
  const { store, users } = useInfo().env;
  const moment = useMoment();
  const { description, comments } = printDetails(store, users, task, printOptions.use());
  return (
    <>
      {description && <div className="print-note"><Markdown text={description} /></div>}
      {comments.map((c) => (
        <div key={c.id} className="print-comment">
          <b>{c.author ?? t('detail.deleted_user')}</b> · {moment(c.created_at)}
          {c.content && <Markdown text={c.content} />}
          {c.file && <p className="chip"><Icon name="attach" size={13} />{c.file.name}</p>}
        </div>
      ))}
    </>
  );
}
