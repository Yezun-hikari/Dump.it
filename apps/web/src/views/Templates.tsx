import { useMemo, useState } from 'react';
import { can, COLORS, fold, LIMITS, projectRole, type Color, type Layout, type Template } from '@dumpit/shared';
import { getLang, t } from '../i18n/index.ts';
import { api } from '../lib/api.ts';
import { dispatch, useAction, useList, useUsers, useVersion } from '../lib/hooks.ts';
import { navigate, setQuery, viewPath } from '../lib/router.ts';
import { getClient } from '../lib/session.ts';
import { toast } from '../lib/toast.ts';
import { isArchived } from '../lib/views.ts';
import { ColorPicker } from '../shell/ProjectDialog.tsx';
import { ViewHeader } from '../shell/ViewHeader.tsx';
import { Button, confirm, Dialog, EmptyState, Field, FormError, Icon, Input, MenuButton, Select, Textarea } from '../ui/index.ts';
import '../styles/collab.css';
import '../styles/search.css';
import { countOf, CsvPreview, DropZone, summary } from './collab/CsvParts.tsx';
import { fileText, MAX_CSV, readCsv } from './collab/csv.ts';
import { myTeams } from './collab/teams.ts';
import { editContent } from './collab/TemplateBar.tsx';
import { Loaded, useRemote } from './settings/parts.tsx';
import { MAX_ABOUT } from './TemplateSave.tsx';
import type { PageProps } from './index.tsx';

interface Part { name: string; color: Color; layout: Layout; csv: string }
interface GalleryItem { id: string; kind: 'project' | 'setup'; category: 'personal' | 'work' | 'education' | 'home' | 'setups'; name: string; about: string; color: Color; layout: Layout; projects: Part[]; labels: string[]; filters: [string, string][] }
/** One card: from the gallery or from the store. */
type Card = { key: string; name: string; about: string; color: Color; category: string; projects: Part[] } & ({ gallery: GalleryItem; own?: undefined } | { own: Template; gallery?: undefined });

const CATEGORIES = ['personal', 'work', 'education', 'home', 'setups'] as const;
const LAYOUTS = ['list', 'board', 'table', 'calendar'] as const;

export default function Templates({ route }: PageProps) {
  const { user_id } = getClient();
  const gallery = useRemote<{ results: GalleryItem[] }>(`/templates/gallery?lang=${getLang()}`);
  const own = useList('template');
  const users = useUsers();
  useVersion('workspace', 'workspace_member');
  const teams = myTeams();
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState<Card | null>(null);
  const [editing, setEditing] = useState<{ template?: Template; blank?: boolean } | null>(null);
  const [edit] = useAction(editContent);
  const category = route.query.category ?? 'all';
  const tabs = [
    ...(['all', ...CATEGORIES, 'mine'] as const).map((id) => ({ id: id as string, label: t(`templates.cat_${id}`) })),
    ...teams.map((w) => ({ id: w.id, label: t('templates.cat_team', { name: w.name }) })),
  ];
  const wanted = fold(search.trim());
  const mine = own.map((x): Card => ({ key: x.id, name: x.name, about: x.about, color: x.color, category: x.workspace_id ?? 'mine', projects: [{ name: x.name, color: x.color, layout: x.layout, csv: x.csv }], own: x })).sort((a, b) => a.name.localeCompare(b.name));
  const remove = async (x: Template) => {
    if (await confirm({ title: t('templates.remove_title', { name: x.name }), text: t('templates.remove_text'), confirm: t('common.delete'), danger: true })) dispatch({ type: 'template_delete', args: { id: x.id } });
  };
  const mayEdit = (x: Template) => x.user_id === user_id || getClient().store.get('workspace_member', `${x.workspace_id}:${user_id}`)?.role === 'admin';
  const cards = (rows: Card[]) => {
    const shown = rows.filter((c) => (category === 'all' || c.category === category) && fold(`${c.name} ${c.about}`).includes(wanted));
    if (!shown.length) return category === 'mine' && !wanted ? <EmptyState icon="template" title={t('templates.none_mine')} text={t('templates.none_mine_text')} /> : <EmptyState icon="template" title={t('collab.no_match')} />;
    return (
      <ul className="cards">
        {shown.map((c) => (
          <li key={c.key} className="card">
            <Icon name={c.gallery?.kind === 'setup' ? 'folder' : 'template'} color={COLORS[c.color]} size={24} />
            <div>
              <button type="button" className="link" onClick={() => setOpen(c)}>{c.name}</button>
              {c.about && <p>{c.about}</p>}
              {c.gallery?.kind === 'setup' && <small className="hint">{t('templates.setup', { n: c.projects.length })}</small>}
              {c.own?.workspace_id && <small className="hint">{t('templates.by', { name: users.find((u) => u.id === c.own.user_id)?.name ?? t('collab.former_user') })}</small>}
            </div>
            {c.own && mayEdit(c.own) && (
              <MenuButton label={`${t('common.more')}: ${c.name}`} items={() => [
                { label: t('templates.edit_content'), icon: 'list', onSelect: () => { void edit(c.own.id); } },
                { label: t('templates.edit_details'), icon: 'edit', onSelect: () => setEditing({ template: c.own }) },
                { label: t('common.delete'), icon: 'trash', danger: true, onSelect: () => { void remove(c.own); } },
              ]} />
            )}
          </li>
        ))}
      </ul>
    );
  };
  // Own templates are on this device and do not wait for the gallery.
  const local = !CATEGORIES.includes(category as never) && category !== 'all';
  return (
    <>
      <ViewHeader title={t('views.templates')} actions={
        <MenuButton icon="plus" label={t('common.add')} items={() => [
          { label: t('templates.blank'), icon: 'template', onSelect: () => setEditing({ blank: true }) },
          { label: t('templates.upload'), icon: 'upload', onSelect: () => setEditing({}) },
        ]} />
      } />
      <div className="page">
        <div className="toolbar"><input type="search" className="input" value={search} placeholder={t('templates.search')} aria-label={t('templates.search')} onChange={(e) => setSearch(e.target.value)} /></div>
        <div className="pick-chips" role="group" aria-label={t('templates.categories')}>
          {tabs.map((x) => <button key={x.id} type="button" aria-pressed={x.id === category} onClick={() => setQuery({ category: x.id === 'all' ? undefined : x.id }, { replace: true })}>{x.label}</button>)}
        </div>
        {local ? cards(mine) : (
          <Loaded from={gallery}>{({ results }) => cards([...mine, ...results.map((g): Card => ({ key: g.id, name: g.name, about: g.about, color: g.color, category: g.category, projects: g.projects, gallery: g }))])}</Loaded>
        )}
      </div>
      {open && <UseDialog card={open} onClose={() => setOpen(null)} />}
      {editing && <EditDialog {...editing} onContent={(id) => { void edit(id); }} team={teams.some((w) => w.id === category) ? category : ''} onClose={() => setEditing(null)} />}
    </>
  );
}

interface Result { projects: { project_id: string; tasks: number }[] }
/** Preview and use: as a new project, into an existing one, or a whole setup. */
function UseDialog({ card, onClose }: { card: Card; onClose(): void }) {
  const { store, user_id } = getClient();
  const setup = card.gallery?.kind === 'setup' ? card.gallery : null;
  const team = card.own?.workspace_id ?? null;
  const contents = useMemo(() => card.projects.map((p) => ({ ...p, content: readCsv(p.csv) })), [card]);
  const targets = useMemo(() => store.list('project', {}).filter((p) => { const role = projectRole(store, p.id, user_id); return role && can(role, 'add_task') && !isArchived(p.id) && (!team || p.workspace_id === team); })
    .sort((a, b) => Number(b.is_inbox) - Number(a.is_inbox) || a.name.localeCompare(b.name)), [store, user_id, team]);
  const teams = myTeams().filter((w) => !team || w.id === team);
  const [existing, setExisting] = useState(false);
  const [name, setName] = useState(card.name);
  const [place, setPlace] = useState(team ?? '');
  const [target, setTarget] = useState(targets[0]?.id ?? '');
  const [run, busy] = useAction(async () => {
    const source = card.own ? { template_id: card.own.id } : { gallery_id: card.gallery.id, lang: getLang() };
    await getClient().sync();
    const { projects } = await api.post<Result>('/templates/use', { ...source, ...(setup ? {} : existing ? { project_id: target } : { name: name.trim(), ...(place && { workspace_id: place }) }) });
    await getClient().sync();
    toast(setup ? t('templates.setup_created') : existing ? t('templates.added', { n: projects[0]!.tasks }) : t('templates.created'));
    const inbox = store.get('project', projects[0]!.project_id)?.is_inbox;
    onClose();
    navigate(viewPath(inbox ? 'inbox' : `project:${projects[0]!.project_id}`));
  });
  return (
    <Dialog title={card.name} size="l" onClose={onClose} onSubmit={() => { if (!busy && (setup || existing || name.trim())) void run(); }} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" busy={busy} data-autofocus disabled={!setup && (existing ? !target : !name.trim())}>{t('templates.use')}</Button></>
    }>
      {card.about && <p>{card.about}</p>}
      {team && <p className="hint">{t('templates.team_only')}</p>}
      {!setup && (
        <>
          <div className="segments" role="group" aria-label={t('templates.use_as')} style={{ width: 'fit-content' }}>
            {[false, true].map((x) => <button key={String(x)} type="button" aria-pressed={x === existing} disabled={x && !targets.length} onClick={() => setExisting(x)}>{t(x ? 'templates.use_existing' : 'templates.use_new')}</button>)}
          </div>
          {existing ? (
            <Select label={t('templates.use_project')} value={target} onChange={setTarget} options={targets.map((p) => ({ value: p.id, label: p.is_inbox ? t('views.inbox') : p.name }))} />
          ) : (
            <>
              <Input label={t('templates.project_name')} value={name} maxLength={LIMITS.project_name} onChange={(e) => setName(e.target.value)} />
              {(teams.length > 0) && <Select label={t('templates.use_place')} value={place} onChange={setPlace} options={[...(team ? [] : [{ value: '', label: t('shell.personal') }]), ...teams.map((w) => ({ value: w.id, label: w.name }))]} />}
            </>
          )}
        </>
      )}
      <h3>{t('templates.contains')}</h3>
      {contents.map((p, i) => p.content && (setup
        ? <details key={i} open={i === 0}><summary><strong>{p.name}</strong> <span className="hint">{summary(countOf(p.content))}</span></summary><CsvPreview content={p.content} /></details>
        : <div key={i}><p className="hint">{summary(countOf(p.content))}</p><CsvPreview content={p.content} /></div>))}
      {setup && (setup.labels.length > 0 || setup.filters.length > 0) && (
        <div>
          <h3>{t('templates.also_creates')}</h3>
          {setup.labels.length > 0 && <p>{t('templates.labels')}: {setup.labels.join(', ')}</p>}
          {setup.filters.map(([filter, query]) => <p key={filter}>{t('templates.filters')}: {filter} <code className="query-text">{query}</code></p>)}
        </div>
      )}
    </Dialog>
  );
}

/** Without a template: a new one, blank or from a CSV file. */
function EditDialog({ template: old, blank, team, onContent, onClose }: { template?: Template; blank?: boolean; team: string; onContent(id: string): void; onClose(): void }) {
  const { user_id } = getClient();
  const teams = myTeams();
  const [draft, setDraft] = useState({ name: old?.name ?? '', about: old?.about ?? '', project_description: old?.project_description ?? '', color: old?.color ?? ('charcoal' as Color), layout: old?.layout ?? ('list' as Layout), workspace_id: old ? old.workspace_id ?? '' : team });
  const [csv, setCsv] = useState(old?.csv ?? (blank ? 'TYPE,CONTENT\n' : undefined));
  const [error, setError] = useState('');
  const patch = (x: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...x }));
  const creator = !old || old.user_id === user_id;
  const content = useMemo(() => (csv === undefined ? null : readCsv(csv)), [csv]);
  const choose = async (file: File) => {
    setError('');
    if (file.size > MAX_CSV) { setError(t('templates.too_big')); return; }
    try {
      const text = await fileText(file);
      const read = readCsv(text);
      if (!read) { setError(t('templates.not_csv')); return; }
      setCsv(text);
      patch({ name: draft.name || file.name.replace(/\.csv$/i, '').slice(0, LIMITS.project_name), layout: read.layout ?? 'list', project_description: read.description });
    } catch { setError(t('templates.unreadable')); }
  };
  const submit = () => {
    if (!draft.name.trim() || csv === undefined) return;
    const { workspace_id, ...rest } = draft;
    const args = { ...rest, name: draft.name.trim(), about: draft.about.trim(), ...(creator && { workspace_id: workspace_id || null }) };
    const id = old?.id ?? crypto.randomUUID();
    if (dispatch(old ? { type: 'template_update', args: { id, ...args } } : { type: 'template_add', args: { id, csv, ...args } }, { toast: old || blank ? undefined : t('templates.saved') })) {
      onClose();
      if (blank) onContent(id);
      if (!old) setQuery({ category: workspace_id || 'mine' }, { replace: true });
    }
  };
  return (
    <Dialog title={t(old ? 'templates.edit' : blank ? 'templates.blank' : 'templates.upload')} size={old || blank ? 'm' : 'l'} onClose={onClose} onSubmit={submit} footer={
      <><Button onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" variant="primary" disabled={!draft.name.trim() || csv === undefined}>{t('common.save')}</Button></>
    }>
      <FormError>{error}</FormError>
      {csv === undefined ? <DropZone onFile={(f) => { void choose(f); }} /> : (
        <>
          <Input label={t('templates.name')} value={draft.name} maxLength={LIMITS.project_name} autoFocus onChange={(e) => patch({ name: e.target.value })} />
          <Textarea label={t('templates.about')} hint={t('templates.about_hint')} value={draft.about} rows={3} maxLength={MAX_ABOUT} onChange={(e) => patch({ about: e.target.value })} />
          <Textarea label={t('templates.project_description')} value={draft.project_description} rows={2} maxLength={LIMITS.task_description} onChange={(e) => patch({ project_description: e.target.value })} />
          <Field label={t('common.color')}>{() => <ColorPicker value={draft.color} onChange={(color) => patch({ color })} />}</Field>
          <Select label={t('templates.layout')} value={draft.layout} onChange={(layout) => patch({ layout })} options={LAYOUTS.map((value) => ({ value, label: t(`shell.layout_${value}`) }))} />
          {(teams.length > 0 || draft.workspace_id) && (
            <Select label={t('templates.visible')} value={draft.workspace_id} disabled={!creator} hint={creator ? undefined : t('templates.visible_creator')} onChange={(workspace_id) => patch({ workspace_id })}
              options={[{ value: '', label: t('templates.only_me') }, ...teams.map((w) => ({ value: w.id, label: t('templates.team', { name: w.name }) }))]} />
          )}
          {old ? <p className="hint">{t('templates.edit_hint')}</p> : blank ? <p className="hint">{t('templates.blank_hint')}</p> : content && <><p className="hint">{summary(countOf(content))}</p><CsvPreview content={content} /></>}
        </>
      )}
    </Dialog>
  );
}
