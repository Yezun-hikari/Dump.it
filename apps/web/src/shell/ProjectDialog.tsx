import { useState } from 'react';
import { COLORS, fold, LIMITS, type Color, type Layout } from '@dumpit/shared';
import { t, type MessageKey } from '../i18n/index.ts';
import { dispatch, type CommandInput } from '../lib/hooks.ts';
import type { Overlays } from '../lib/overlays.ts';
import { navigate, viewPath } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { Button, Dialog, Field, Icon, Input, PROJECT_ICONS, projectIcon, Select, Switch, Textarea, tip } from '../ui/index.ts';
import { buildTree, flatten, find, height } from './tree.ts';

export function ColorPicker({ value, onChange }: { value: Color; onChange(c: Color): void }) {
  return (
    <div role="radiogroup" aria-label={t('common.color')} className="swatches">
      {(Object.keys(COLORS) as Color[]).map((c) => {
        const name = t(`common.color_${c}` as MessageKey);
        return (
          <label key={c} className="swatch" {...tip(name)}>
            <input type="radio" name="color" className="sr-only" checked={c === value} onChange={() => onChange(c)} aria-label={name} />
            <span style={{ background: COLORS[c] }}>{c === value && <Icon name="check" size={16} />}</span>
          </label>
        );
      })}
    </div>
  );
}

export function IconPicker({ value, color, onChange }: { value: string | null; color: Color; onChange(icon: string | null): void }) {
  const [search, setSearch] = useState('');
  const labelOf = (name: string | null) => (name === null ? t('shell.icon_none') : t(`collab.icon_${name}` as MessageKey));
  const wanted = fold(search.trim());
  const found = [null, ...PROJECT_ICONS].filter((name) => fold(labelOf(name)).includes(wanted));
  return (
    <>
      <input type="search" className="input" aria-label={t('shell.icon_search')} placeholder={t('shell.icon_search')} value={search} onChange={(e) => setSearch(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
      {!found.length && <p className="hint" role="status">{t('collab.no_match')}</p>}
      <div role="radiogroup" aria-label={t('common.icon')} className="icon-grid">
        {found.map((name) => {
          const label = labelOf(name);
          const checked = projectIcon(name) === projectIcon(value);
          return (
            <label key={name} className="icon-choice" {...tip(label)}>
              <input type="radio" name="icon" className="sr-only" checked={checked} onChange={() => onChange(name)} aria-label={label} />
              <Icon name={projectIcon(name)} color={checked ? COLORS[color] : undefined} />
            </label>
          );
        })}
      </div>
    </>
  );
}

export function ProjectDialog({ id, parent_id, workspace_id, folder_id, onClose }: Overlays['project'] & { onClose(): void }) {
  const { store, user_id } = getClient();
  const old = id ? store.get('project', id) : undefined;
  const pref = id ? store.get('project_pref', `${id}:${user_id}`) : undefined;
  const [name, setName] = useState(old?.name ?? '');
  const [color, setColor] = useState<Color>(old?.color ?? 'charcoal');
  const [icon, setIcon] = useState(old?.icon ?? null);
  const [description, setDescription] = useState(old?.description ?? '');
  const [favorite, setFavorite] = useState(pref?.is_favorite ?? false);
  const [layout, setLayout] = useState<Layout>('list');
  const [place, setPlace] = useState(old?.workspace_id ?? workspace_id ?? '');
  const [parent, setParent] = useState(pref?.parent_id ?? parent_id ?? '');
  const [folder, setFolder] = useState(old?.folder_id ?? folder_id ?? '');
  const [error, setError] = useState<string | null>(null);

  const teams = store.list('workspace_member', { user_id }).filter((m) => m.role !== 'guest').flatMap((m) => store.get('workspace', m.workspace_id) ?? []);
  const tree = buildTree(store.list('project', {}).filter((p) => store.get('project_member', `${p.id}:${user_id}`)), store.list('project_pref', { user_id }));
  const levels = id ? height(find(tree, id) ?? { children: [] } as never) : 1;
  const parents = flatten(tree, id).filter((r) => r.id !== id && r.depth + 1 + levels <= LIMITS.max_project_depth);
  const folders = place ? store.list('folder', { workspace_id: place }) : [];
  const names = old ? [name.trim()] : name.split('\n').map((n) => n.trim()).filter(Boolean);

  const submit = () => {
    if (!names[0]) return setError(t('shell.project_name'));
    if (names.some((n) => n.length > LIMITS.project_name)) return setError(t('common.error_limit'));
    const common = { color, icon, description };
    const commands: CommandInput[] = [];
    let first = '';
    if (old) {
      commands.push({ type: 'project_update', args: { id, name: names[0], ...common, ...(old.workspace_id && { folder_id: folder || null }) } });
      const change = { ...(!old.workspace_id && (parent || null) !== (pref?.parent_id ?? null) && { parent_id: parent || null }), ...(favorite !== pref?.is_favorite && { is_favorite: favorite }) };
      if (Object.keys(change).length) commands.push({ type: 'project_pref_update', args: { id, ...change } });
    } else {
      for (const n of names) {
        const new_id = crypto.randomUUID();
        first ||= new_id;
        commands.push({ type: 'project_add', args: { id: new_id, name: n, ...common, is_favorite: favorite, ...(place ? { workspace_id: place, folder_id: folder || null } : { parent_id: parent || null }) } });
        if (layout !== 'list') commands.push({ type: 'view_options_set', args: { view: `project:${new_id}`, layout } });
      }
    }
    if (!dispatch(commands, old ? {} : { toast: t('shell.project_added') })) return;
    onClose();
    if (first) navigate(viewPath(`project:${first}`));
  };

  return (
    <Dialog title={t(old ? 'shell.project_edit' : 'shell.project_add')} onClose={onClose} onSubmit={submit} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" disabled={!names.length}>{t(old ? 'common.save' : 'common.add')}</Button></>
    }>
      <Textarea label={t('shell.project_name')} value={name} rows={Math.min(6, name.split('\n').length)} autoFocus className="input one-line" error={error}
        hint={names.length > 1 ? t('shell.project_many', { n: names.length }) : undefined}
        onChange={(e) => { setName(old ? e.target.value.replace(/\n/g, ' ') : e.target.value); setError(null); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); } }} />
      {!old && teams.length > 0 && (
        <Select label={t('shell.project_workspace')} value={place} onChange={(v) => { setPlace(v); setFolder(''); }}
          options={[{ value: '', label: t('shell.personal') }, ...teams.map((w) => ({ value: w.id, label: w.name }))]} />
      )}
      {place
        ? folders.length > 0 && <Select label={t('shell.project_folder')} value={folder} onChange={setFolder} options={[{ value: '', label: t('common.none') }, ...folders.map((f) => ({ value: f.id, label: f.name }))]} />
        : <Select label={t('shell.project_parent')} value={parent} onChange={setParent} options={[{ value: '', label: t('shell.project_no_parent') }, ...parents.map((r) => ({ value: r.id, label: `${'\u2003'.repeat(r.depth)}${r.item.name}` }))]} />}
      <Field label={t('common.color')}>{() => <ColorPicker value={color} onChange={setColor} />}</Field>
      <Field label={t('common.icon')}>{() => <IconPicker value={icon} color={color} onChange={setIcon} />}</Field>
      <Textarea label={t('shell.project_description')} value={description} rows={3} maxLength={LIMITS.task_description} onChange={(e) => setDescription(e.target.value)} />
      {!old && (
        <Select label={t('shell.project_layout')} value={layout} onChange={setLayout}
          options={(['list', 'board', 'table', 'calendar'] as const).map((l) => ({ value: l, label: t(`shell.layout_${l}`) }))} />
      )}
      <Switch label={t('shell.project_favorite')} checked={favorite} onChange={setFavorite} />
    </Dialog>
  );
}

export function NameDialog({ kind, id, workspace_id, onClose }: Overlays['name'] & { onClose(): void }) {
  const { store } = getClient();
  const [name, setName] = useState((id && store.get('folder', id)?.name) ?? '');
  const title = kind === 'workspace' ? 'shell.workspace_add' : id ? 'shell.folder_edit' : 'shell.folder_add';
  const submit = () => {
    if (!name.trim()) return;
    const new_id = crypto.randomUUID();
    const ok = kind === 'workspace' ? dispatch({ type: 'workspace_add', args: { id: new_id, name } })
      : id ? dispatch({ type: 'folder_update', args: { id, name } }) : dispatch({ type: 'folder_add', args: { id: new_id, workspace_id, name } });
    if (!ok) return;
    onClose();
    if (kind === 'workspace') navigate(viewPath(`workspace:${new_id}`));
  };
  return (
    <Dialog title={t(title)} size="s" onClose={onClose} onSubmit={submit} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" disabled={!name.trim()}>{t(id ? 'common.save' : 'common.add')}</Button></>
    }>
      <Input label={t(kind === 'workspace' ? 'shell.workspace_name' : 'shell.folder_name')} value={name} autoFocus maxLength={LIMITS.project_name} onChange={(e) => setName(e.target.value)} />
    </Dialog>
  );
}
