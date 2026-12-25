import { useState, type ReactNode } from 'react';
import { t } from '../../i18n/index.ts';
import { Checkbox, IconButton } from '../../ui/index.ts';
import '../../styles/tasks.css';

/** Several rows of a list. `ids`: those on the screen; what a search hides does not count. */
export function useSelection(ids: string[]) {
  const [picked, setPicked] = useState<string[] | null>(null);
  const chosen = ids.filter((id) => picked?.includes(id));
  const box = (id: string, name: string) => (
    <Checkbox label={<span className="sr-only">{t('collab.select_one', { name })}</span>} checked={chosen.includes(id)} onChange={(on) => setPicked((old) => (on ? [...(old ?? []), id] : (old ?? []).filter((x) => x !== id)))} />
  );
  const stop = () => setPicked(null);
  const bar = (actions: ReactNode) => picked && (
    <div className="selection-bar" role="toolbar" aria-label={t('collab.selected', { n: chosen.length })}>
      <span className="selection-count" aria-live="polite">{t('collab.selected', { n: chosen.length })}</span>
      <IconButton icon="checkmark_line_3" label={t('tasks.select_all')} onClick={() => setPicked(ids)} />
      {actions}
      <IconButton icon="close" label={t('collab.select_stop')} onClick={stop} />
    </div>
  );
  return { on: picked !== null, chosen, box, bar, start: () => setPicked([]), stop };
}
