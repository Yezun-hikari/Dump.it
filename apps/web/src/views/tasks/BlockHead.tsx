import { useDraggable } from '@dnd-kit/core';
import { useCallback, useState, type KeyboardEvent } from 'react';
import type { ID, Section } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { dispatch } from '../../lib/hooks.ts';
import { byOrder, placeKeys } from '../../lib/order.ts';
import { getClient } from '../../lib/session.ts';
import { routePath } from '../../lib/router.ts';
import { copyLink } from '../../shell/projectMenu.tsx';
import { Button, IconButton, Input, InlineMarkdown, Menu, MenuButton, Textarea, type Anchor, type MenuItems } from '../../ui/index.ts';
import { DatePopover, ProjectPicker } from '../task/index.ts';
import { moveToDay, sectionActions, setDate } from './actions.ts';
import { useArea, type RowDrag } from './area.ts';
import { mayEdit } from './host.tsx';
import { countShown, type Block } from './model.ts';
import { useDropRow } from './RowList.tsx';

export function sectionPath(section: Section): string {
  const inbox = getClient().store.get('project', section.project_id)?.is_inbox;
  return inbox ? routePath('inbox', '', { section: section.id }) : routePath('project', section.project_id, { section: section.id });
}

/** Add or edit a section, in the place where it is or will be. */
export function SectionForm({ section, after }: { section?: Section; after: ID | null }) {
  const area = useArea();
  const [name, setName] = useState(section?.name ?? '');
  const [description, setDescription] = useState(section?.description ?? '');
  const close = () => area.setSectionEditor(null);
  const save = () => {
    if (!name.trim()) return;
    if (section) {
      if (dispatch({ type: 'section_update', args: { id: section.id, name, description } })) close();
      return;
    }
    const { store } = getClient();
    const project_id = area.context.project_id!;
    const id = crypto.randomUUID();
    const order = store.list('section', { project_id, is_archived: false }).sort(byOrder).map(({ id: x, order_key }) => ({ id: x, order_key }));
    order.splice(after === null ? 0 : order.findIndex((s) => s.id === after) + 1, 0, { id, order_key: '' });
    const keys = placeKeys(order, id);
    const rest = keys.filter((k) => k.id !== id);
    if (dispatch([
      ...(rest.length ? [{ type: 'section_reorder', args: { items: rest } }] : []),
      { type: 'section_add', args: { id, project_id, name, description, order_key: keys.find((k) => k.id === id)!.order_key } },
    ])) close();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
  };
  return (
    <form className="section-form" data-own-escape="" onSubmit={(e) => { e.preventDefault(); save(); }} onKeyDown={onKeyDown}>
      <Input label={t('tasks.section_name')} hideLabel placeholder={t('tasks.section_name')} value={name} maxLength={2048} autoFocus onChange={(e) => setName(e.target.value)} />
      <Textarea label={t('tasks.description')} hideLabel placeholder={t('tasks.description')} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
      <div className="form-actions">
        <Button type="submit" variant="primary" disabled={!name.trim()}>{t(section ? 'common.save' : 'tasks.section_add')}</Button>
        <Button onClick={close}>{t('common.cancel')}</Button>
      </div>
    </form>
  );
}

/** Heading of a block or column with its actions; a section can be picked up here. */
export function BlockHead({ list, block, strip = false }: { list: string; block: Block; strip?: boolean }) {
  const area = useArea();
  const { section, kind } = block;
  const { uid } = area;
  const editable = !area.readonly && !!section && !section.is_archived && mayEdit(section.project_id, 'manage_sections');
  const data: RowDrag = { kind: `section:${uid}`, id: section?.id ?? '', label: block.title, list, row: block.key };
  const { setNodeRef: dragRef, setActivatorNodeRef, listeners, attributes, isDragging } = useDraggable({ id: `${uid}:section:${block.key}`, data, disabled: !editable });
  const { setNodeRef: dropRef, mark } = useDropRow(list, block.key, block.title);
  const [picker, setPicker] = useState<{ kind: 'move' | 'date'; anchor: HTMLElement } | null>(null);
  const [context, setContext] = useState<Anchor | null>(null);
  const [head, setHead] = useState<HTMLElement | null>(null);
  const ref = useCallback((el: HTMLElement | null) => { dragRef(el); dropRef(el); if (el) setHead(el); }, [dragRef, dropRef]);
  const open = area.isBlockOpen(block);
  const foldable = strip || (list === 'main' ? kind !== 'plain' : kind === 'section');
  const name = block.list && list !== 'main' ? `${block.list} · ${block.title}` : block.title;

  const menu = (): MenuItems => {
    if (!section) return [];
    const link = { label: t('shell.project_link'), icon: 'link' as const, onSelect: () => { void copyLink(sectionPath(section)); } };
    if (area.readonly || !mayEdit(section.project_id, 'manage_sections')) return [link];
    const del = { label: t('common.delete'), icon: 'trash' as const, danger: true, onSelect: () => { void sectionActions.remove(section); } };
    if (section.is_archived) return [{ label: t('tasks.section_restore'), icon: 'undo', onSelect: () => sectionActions.unarchive(section.id) }, link, { separator: true }, del];
    return [
      { label: t('common.edit'), icon: 'edit', onSelect: () => area.setSectionEditor({ id: section.id }) },
      area.add && { label: t('shell.add_task'), icon: 'plus', onSelect: () => area.startAdd(block) },
      area.sections && { label: t('tasks.section_add_below'), icon: 'arrow_down', onSelect: () => area.setSectionEditor({ after: section.id }) },
      { label: t('tasks.section_move'), icon: 'move', onSelect: () => { if (head) setPicker({ kind: 'move', anchor: head }); } },
      { label: t('tasks.duplicate'), icon: 'copy', onSelect: () => sectionActions.duplicate(section.id) },
      link,
      { separator: true },
      { label: t('tasks.section_archive'), icon: 'archive', onSelect: () => { void sectionActions.archive(block); } },
      del,
    ];
  };
  const count = countShown(block.tasks);
  return (
    <>
      <div ref={ref} data-block={block.key}
        className={`block-head ${strip ? 'strip' : ''} head-${kind} ${mark && !mark.line ? 'drop' : ''} ${mark?.line ? `${mark.section ? 'section' : 'task'}-${mark.line}` : ''} ${isDragging ? 'moving' : ''} ${section?.is_archived ? 'archived' : ''}`}
        {...listeners} onContextMenu={section && ((e) => { e.preventDefault(); if (!area.coarse) setContext({ x: e.clientX, y: e.clientY }); })}>
        {foldable && (
          <IconButton className="fold" icon={open ? 'chevron_down' : 'chevron_right'} size={16} aria-expanded={open} label={t('shell.section_toggle', { name })} onClick={() => area.toggleBlock(block)} />
        )}
        <h2 ref={setActivatorNodeRef} tabIndex={editable ? 0 : undefined} aria-describedby={editable ? attributes['aria-describedby'] : undefined}>
          <InlineMarkdown text={name} />{section?.is_archived && <small> · {t('tasks.archived')}</small>}
        </h2>
        <span className="block-count" aria-label={t('shell.open_tasks', { n: count })}>{count || ''}</span>
        {kind === 'overdue' && !area.readonly && !strip && (
          <Button variant="ghost" className="reschedule" onClick={(e) => setPicker({ kind: 'date', anchor: e.currentTarget })}>{t('tasks.reschedule')}</Button>
        )}
        {section && !strip && <MenuButton items={menu} label={`${t('common.more')}: ${name}`} className="block-menu" />}
        {section?.description && !strip && <p className="block-note" title={section.description}><InlineMarkdown text={section.description.split('\n', 1)[0]!} /></p>}
      </div>
      {context && <Menu items={menu()} anchor={context} label={name} onClose={() => setContext(null)} />}
      {picker?.kind === 'date' && (
        <DatePopover anchor={picker.anchor} value={{ due: null, duration: null }} onClose={() => setPicker(null)} onChange={(v) => {
          const ids = block.tasks.map((x) => x.id);
          // Every task keeps its time unless a time or rule was chosen.
          if (v.due && v.due.date.length === 10 && !v.due.is_recurring) moveToDay(ids, v.due.date);
          else setDate(ids, v);
        }} />
      )}
      {picker?.kind === 'move' && section && (
        <ProjectPicker anchor={picker.anchor} value={{ project_id: section.project_id, section_id: null }} onClose={() => setPicker(null)}
          onChange={(v) => { if (v && v.project_id !== section.project_id) sectionActions.move(section.id, v.project_id); }} />
      )}
    </>
  );
}
