import { useMemo } from 'react';
import { defaultViewOptions, type Layout, type ViewOptions } from '@dumpit/shared';
import { dispatch, useEntity } from '../../lib/hooks.ts';
import { getClient } from '../../lib/session.ts';

/** What the view looks like: my own options, else those saved for everyone, else the built-in ones. */
export function useViewOptions(view: string): { options: ViewOptions; changed: boolean } {
  const { user_id } = getClient();
  const mine = useEntity('view_options', `${view}:${user_id}`);
  const shared = useEntity('view_options', `${view}:default`);
  return useMemo(() => {
    const base = shared ?? defaultViewOptions(view, user_id);
    return { options: mine ?? base, changed: !!mine && look(mine) !== look(base) };
  }, [mine, shared, view, user_id]);
}
const look = ({ layout, group_by, sort_by, sort_dir, show_completed, filter }: ViewOptions) => JSON.stringify([layout, group_by, sort_by, sort_dir, show_completed, Object.entries(filter).sort()]);

export const setOptions = (view: string, patch: Partial<ViewOptions>) => { dispatch({ type: 'view_options_set', args: { view, ...patch } }); };
export const LAYOUTS: Layout[] = ['list', 'board', 'table', 'calendar'];
