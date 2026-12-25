import { useMemo } from 'react';
import { t } from '../../i18n/index.ts';
import { TaskArea } from './Area.tsx';
import type { TaskViewProps } from './context.ts';
import { RowList } from './RowList.tsx';

/** Rows of any set of tasks, with everything the task views can do. For use on other pages. */
export function TaskList({ tasks, options, context }: TaskViewProps) {
  const lists = useMemo(() => [{ title: '', tasks }], [tasks]);
  return (
    <TaskArea lists={lists} options={options} context={context}>
      {(blocks) => <RowList id="main" blocks={blocks} look="row" headers label={t('tasks.list')} />}
    </TaskArea>
  );
}
