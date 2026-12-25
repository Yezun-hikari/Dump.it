import { useState } from 'react';
import { LIMITS, type Color } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { dispatch, useList } from '../../lib/hooks.ts';
import type { Overlays } from '../../lib/overlays.ts';
import { getRoute, navigate, viewPath } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { ColorPicker } from '../../shell/ProjectDialog.tsx';
import { Button, Dialog, Field, Input, Switch } from '../../ui/index.ts';

export default function LabelDialog({ id, name: initial = '', onClose }: Overlays['label'] & { onClose(): void }) {
  const { store, user_id } = getClient();
  const labels = useList('label', { user_id });
  const old = id ? store.get('label', id) : undefined;
  const [name, setName] = useState(old?.name ?? initial);
  const [color, setColor] = useState<Color>(old?.color ?? 'charcoal');
  const [favorite, setFavorite] = useState(old?.is_favorite ?? false);
  const clean = name.trim().replace(/^@/, '');
  const taken = labels.some((l) => l.name === clean && l.id !== id);
  const submit = () => {
    if (!clean || taken) return;
    const args = { name: clean, color, is_favorite: favorite };
    if (!dispatch(old ? { type: 'label_update', args: { id, ...args } } : { type: 'label_add', args: { id: crypto.randomUUID(), ...args } })) return;
    const { name: page, id: shown } = getRoute();
    if (old && page === 'label' && shown === old.name) navigate(viewPath(`label:${clean}`), { replace: true });
    onClose();
  };
  return (
    <Dialog title={t(old ? 'search.label_edit' : 'search.label_add')} size="s" onClose={onClose} onSubmit={submit} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" disabled={!clean || taken}>{t(old ? 'common.save' : 'common.add')}</Button></>
    }>
      <Input label={t('search.label_name')} value={name} maxLength={LIMITS.label_name} autoFocus autoComplete="off" error={taken ? t('search.label_exists') : null} onChange={(e) => setName(e.target.value)} />
      <Field label={t('common.color')}>{() => <ColorPicker value={color} onChange={setColor} />}</Field>
      <Switch label={t('search.favorite')} checked={favorite} onChange={setFavorite} />
    </Dialog>
  );
}
