import { useMemo, type ReactNode } from 'react';
import type { ViewOptions } from '@dumpit/shared';
import { t } from '../../i18n/index.ts';
import { Button, EmptyState, type IconName } from '../../ui/index.ts';
import { Calendar } from '../calendar/index.ts';
import { TaskArea } from './Area.tsx';
import { useArea, type Jump } from './area.ts';
import { Board, Table } from './Board.tsx';
import type { TaskContext } from './context.ts';
import type { Block, TaskGroup, ViewTask } from './model.ts';
import { setOptions } from './options.ts';
import { RowList } from './RowList.tsx';
import { usePrinting } from './window.ts';

export interface Empty { icon: IconName; title: string; text?: ReactNode; children?: ReactNode }

function EmptyHint({ blocks, given, empty }: { blocks: Block[]; given: boolean; empty: Empty }) {
  const { editor, sectionEditor, options } = useArea();
  if (editor || sectionEditor || blocks.some((b) => b.tasks.length > 0 || b.section)) return null;
  return given
    ? <EmptyState icon="filter" title={t('tasks.empty_filtered')}><Button onClick={() => setOptions(options.view, { filter: {} })}>{t('tasks.reset')}</Button></EmptyState>
    : <EmptyState {...empty} />;
}

/** The tasks of a page in the layout of its options. On paper it is always a list. */
export function ViewBody({ lists, options, context, completed, more, onMore, empty, jump }: {
  lists: TaskGroup[]; options: ViewOptions; context: TaskContext; completed?: ViewTask[]; more?: boolean; onMore?(): void; empty: Empty; jump?: Jump;
}) {
  const print = usePrinting();
  const layout = print ? 'list' : options.layout;
  const tasks = useMemo(() => [...new Set(lists.flatMap((l) => l.tasks))], [lists]);
  if (layout === 'calendar') return <div className="page"><Calendar tasks={tasks.filter((x) => !x.checked)} options={options} context={context} /></div>;
  return (
    <div className={`page page-${layout}`}>
      <TaskArea key={options.view} lists={lists} options={options} context={context} completed={completed} jump={jump}>
        {(blocks) => (
          <>
            {layout === 'board' ? blocks.length > 0 && <Board blocks={blocks} more={more} onMore={onMore} />
              : layout === 'table' ? <Table blocks={blocks} more={more} onMore={onMore} />
              : <RowList id="main" blocks={blocks} look="row" headers more={more} onMore={onMore} label={t('tasks.list')} tomorrow={options.view === 'today' && options.group_by === 'none'} />}
            {(layout !== 'board' || !blocks.length) && <EmptyHint blocks={blocks} given={tasks.some((x) => !x.checked)} empty={empty} />}
          </>
        )}
      </TaskArea>
    </div>
  );
}
