import { useState } from 'react';
import type { CsvImport } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { api, ApiError } from '../lib/api.ts';
import { errorText, useAction, useUsers } from '../lib/hooks.ts';
import type { Overlays } from '../lib/overlays.ts';
import { getClient } from '../lib/session.ts';
import { Button, Dialog, FormError } from '../ui/index.ts';
import '../styles/collab.css';
import { countOf, CsvPreview, DropZone, Problems, summary } from './collab/CsvParts.tsx';
import { fileText, MAX_CSV, readCsv } from './collab/csv.ts';

interface Report { tasks: number; sections: number; comments: number; problems: { line: number; message: string }[]; problem_count: number }

export default function ProjectImport({ id, onClose }: Overlays['project_import'] & { onClose(): void }) {
  const { store } = getClient();
  const users = useUsers();
  const project = store.get('project', id);
  const [picked, setPicked] = useState<{ file: File; content: CsvImport } | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const choose = async (file: File) => {
    setError('');
    setPicked(null);
    if (file.size > MAX_CSV) { setError(t('templates.too_big')); return; }
    try {
      const members = store.list('project_member', { project_id: id }).flatMap((m) => users.find((u) => u.id === m.user_id) ?? []);
      const content = readCsv(await fileText(file), members);
      if (!content) setError(t('templates.not_csv'));
      else if (!content.commands.length) setError(t('templates.empty'));
      else setPicked({ file, content });
    } catch { setError(t('templates.unreadable')); }
  };
  const [run, busy] = useAction(async () => {
    setReport(await api.upload<Report>(`/projects/${id}/import`, picked!.file));
    void getClient().sync();
  }, (e) => setError(e instanceof ApiError && e.message && e.code === 'limit' ? e.message : errorText(e)));
  if (!project) return null;
  const title = t('templates.import_title', { name: project.is_inbox ? t('views.inbox') : project.name });
  if (report) {
    return (
      <Dialog title={t('templates.imported')} onClose={onClose} footer={<Button variant="primary" data-autofocus onClick={onClose}>{t('templates.done')}</Button>}>
        <p role="status">{summary(report)}</p>
        {report.problem_count ? <Problems list={report.problems} count={report.problem_count} /> : <p>{t('templates.clean')}</p>}
      </Dialog>
    );
  }
  const counts = picked && countOf(picked.content);
  return (
    <Dialog title={title} size="l" onClose={onClose} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" disabled={!picked} busy={busy} onClick={() => { void run(); }}>{counts?.tasks ? t('templates.import_run', { n: counts.tasks }) : t('templates.import_run_other')}</Button></>
    }>
      <FormError>{error}</FormError>
      {!picked && <DropZone onFile={(f) => { void choose(f); }} />}
      <p className="hint">{t('templates.import_text')}</p>
      {picked && counts && (
        <>
          <p><strong>{picked.file.name}</strong> · {summary(counts)} <button type="button" className="link" onClick={() => setPicked(null)}>{t('templates.other_file')}</button></p>
          <Problems list={picked.content.problems.slice(0, 200)} count={picked.content.problems.length} />
          <CsvPreview content={picked.content} />
        </>
      )}
    </Dialog>
  );
}
