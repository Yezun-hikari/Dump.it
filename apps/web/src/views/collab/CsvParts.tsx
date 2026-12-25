import { useRef, useState } from 'react';
import { t } from '../../i18n/index.ts';
import { useSettings } from '../../lib/hooks.ts';
import { Button, Icon } from '../../ui/index.ts';
import { problemText } from './csv.ts';
import { commandOutline } from './outline.ts';
import { Outline } from './Outline.tsx';
import type { CsvImport } from '@dumpit/shared';

export function DropZone({ onFile }: { onFile(file: File): void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div className={`drop-zone ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
      onDrop={(e) => { e.preventDefault(); setOver(false); const file = e.dataTransfer.files[0]; if (file) onFile(file); }}>
      <Icon name="upload" size={28} />
      <Button data-autofocus onClick={() => input.current?.click()}>{t('templates.choose')}</Button>
      <span className="desktop-only">{t('templates.drop')}</span>
      <input ref={input} type="file" hidden accept=".csv,text/csv" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onFile(file); }} />
    </div>
  );
}

export function Problems({ list, count = list.length }: { list: { line: number; message: string }[]; count?: number }) {
  if (!count) return null;
  return (
    <div>
      <p><strong>{t('templates.problems', { n: count })}</strong></p>
      <ul className="problems" tabIndex={0} aria-label={t('templates.problems', { n: count })}>
        {list.map((p, i) => <li key={i}><strong>{t('templates.line', { n: p.line })}</strong>{problemText(p.message)}</li>)}
        {count > list.length && <li>{t('search.more', { n: count - list.length })}</li>}
      </ul>
    </div>
  );
}

export function CsvPreview({ content }: { content: CsvImport }) {
  const settings = useSettings();
  return <div className="preview-box" tabIndex={0} role="region" aria-label={t('templates.contains')}><Outline {...commandOutline(content.commands)} settings={settings} /></div>;
}
/** "2 tasks, 1 section" */
export const summary = (n: { tasks: number; sections: number; comments: number }) =>
  (['tasks', 'sections', 'comments'] as const).filter((k) => n[k] || k === 'tasks').map((k) => t(`templates.n_${k}`, { n: n[k] })).join(', ');
export const countOf = (content: CsvImport) => {
  const n = (type: string) => content.commands.filter((c) => c.type === type).length;
  return { tasks: n('task_add'), sections: n('section_add'), comments: n('comment_add') };
};
