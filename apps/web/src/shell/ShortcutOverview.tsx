import { useState } from 'react';
import { t } from '../i18n/index.ts';
import { keyCaps, SHORTCUTS, type ShortcutId } from '../lib/shortcuts.ts';
import { Dialog, Input } from '../ui/index.ts';

const GROUPS = ['general', 'navigation', 'create', 'task', 'view'] as const;

export function Keys({ keys }: { keys: string }) {
  const steps = keyCaps(keys, { ctrl: t('common.key_ctrl'), shift: t('common.key_shift'), delete: t('common.key_delete') });
  return <span className="keys">{steps.map((step, i) => <span key={i}>{i > 0 && <small> {t('common.key_then')} </small>}{step.map((k) => <kbd key={k}>{k}</kbd>)}</span>)}</span>;
}

export function ShortcutOverview({ onClose }: { onClose(): void }) {
  const [search, setSearch] = useState('');
  const ids = (Object.keys(SHORTCUTS) as ShortcutId[]).filter((id) => t(`shortcuts.${id}`).toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <Dialog title={t('shortcuts.title')} size="l" onClose={onClose}>
      <Input label={t('shortcuts.filter')} hideLabel placeholder={t('shortcuts.filter')} value={search} autoFocus onChange={(e) => setSearch(e.target.value)} />
      <div className="shortcut-groups">
        {GROUPS.map((g) => {
          const rows = ids.filter((id) => SHORTCUTS[id].group === g);
          return rows.length > 0 && (
            <section key={g}>
              <h3>{t(`shortcuts.group_${g}`)}</h3>
              <dl>{rows.map((id) => (
                <div key={id}><dt>{t(`shortcuts.${id}`)}</dt><dd>{SHORTCUTS[id].keys.map((k, i) => <span key={k}>{i > 0 && <small> {t('shortcuts.or')} </small>}<Keys keys={k} /></span>)}</dd></div>
              ))}</dl>
            </section>
          );
        })}
      </div>
    </Dialog>
  );
}
