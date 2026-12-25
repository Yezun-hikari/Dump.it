import { useLayoutEffect, useMemo } from 'react';
import { t } from '../../i18n/index.ts';
import { Icon } from '../../ui/index.ts';
import { useArea } from './area.ts';
import { BlockHead, SectionForm } from './BlockHead.tsx';
import type { Block } from './model.ts';
import { RowList } from './RowList.tsx';
import { TableHeader, gridStyle, tableColumns } from './TableCells.tsx';
import { useWindow } from './window.ts';

function Column({ block, more, onMore }: { block: Block; more: boolean; onMore?(): void }) {
  const { isBlockOpen, sectionEditor } = useArea();
  const open = !block.section || isBlockOpen(block);
  const blocks = useMemo(() => [block], [block]);
  const editing = sectionEditor && 'id' in sectionEditor && sectionEditor.id === block.section?.id;
  return (
    <section className={`column ${open ? '' : 'column-closed'}`} aria-label={block.title}>
      {editing ? <SectionForm section={block.section} after={null} /> : <BlockHead list={block.key} block={block} strip={!open} />}
      {/* Also mounted while closed: dropping on the narrow column needs its rows. */}
      <div className="column-body" hidden={!open}><RowList id={block.key} blocks={blocks} look="card" headers="all" more={more} onMore={onMore} label={block.title} /></div>
    </section>
  );
}

/** One column for each section or group, scrolling sideways. */
export function Board({ blocks, more = false, onMore }: { blocks: Block[]; more?: boolean; onMore?(): void }) {
  const { sections, editor, sectionEditor, setSectionEditor, jump } = useArea();
  // An empty column for tasks without a section only takes space.
  const wanted = editor && 'block' in editor ? editor.block : sectionEditor && 'after' in sectionEditor && sectionEditor.after === null ? blocks[0]?.key : null;
  const shown = useMemo(() => (blocks.length > 1 ? blocks.filter((b) => b.kind !== 'plain' || b.tasks.length > 0 || b.key === wanted) : blocks), [blocks, wanted]);
  const keys = useMemo(() => shown.map((b) => b.key), [shown]);
  const win = useWindow(keys, () => 296, 'x');
  useLayoutEffect(() => { jump.current = win.scrollTo; }, [jump, win.scrollTo]);
  const last = blocks.findLast((b) => !b.section?.is_archived)?.section?.id ?? null;
  return (
    <div className="board"><div ref={win.root} className="columns">
      <div style={{ flex: 'none', width: win.before }} />
      {shown.slice(win.from, win.to).map((b, i) => (
        <div key={b.key} ref={win.measure(b.key)} data-column={b.key} className="column-place">
          <Column block={b} more={more && win.from + i === shown.length - 1} onMore={onMore} />
          {sectionEditor && 'after' in sectionEditor && sectionEditor.after === (b.section?.id ?? null) && <section className="column"><SectionForm after={sectionEditor.after} /></section>}
        </div>
      ))}
      <div style={{ flex: 'none', width: win.after }} />
      {sections && <button type="button" className="column-add" onClick={() => setSectionEditor({ after: last })}><Icon name="plus" size={18} />{t('tasks.section_add')}</button>}
    </div></div>
  );
}

export function Table({ blocks, more, onMore }: { blocks: Block[]; more?: boolean; onMore?(): void }) {
  const { options, context } = useArea();
  return (
    <div className="table-scroll">
      <div className="table" role="table" aria-label={t('shell.layout_table')} style={gridStyle(options, tableColumns(options, context.project_id).shown)}>
        <TableHeader />
        <RowList id="main" blocks={blocks} look="table" headers more={more} onMore={onMore} label={t('shell.layout_table')} />
      </div>
    </div>
  );
}
