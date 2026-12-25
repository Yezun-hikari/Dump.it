import { useEffect } from 'react';
import { routeView, type Route } from '../../lib/router.ts';
import { getClient } from '../../lib/session.ts';
import { localValue } from '../../lib/store.ts';

interface Recent { user_id: string; views: string[]; searches: string[] }
const NONE: Recent = { user_id: '', views: [], searches: [] };
const recent = localValue<Recent>('dumpit.recent', NONE);

const mine = (all: Recent): Recent => (all.user_id === getClient().user_id ? all : { ...NONE, user_id: getClient().user_id });
export const useRecent = () => mine(recent.use());
const front = (list: string[], x: string, max: number) => [x, ...list.filter((y) => y !== x)].slice(0, max);
const change = (patch: Partial<Recent>) => recent.set({ ...mine(recent.get()), ...patch });

export const addSearch = (q: string) => change({ searches: front(mine(recent.get()).searches, q, 5) });
export const removeSearch = (q: string) => change({ searches: mine(recent.get()).searches.filter((x) => x !== q) });
export const clearSearches = () => change({ searches: [] });

const KEPT = new Set(['inbox', 'today', 'upcoming', 'assigned', 'project', 'label', 'filter', 'workspace', 'filters-labels', 'projects', 'templates', 'reporting']);
/** Used once, by the shell. */
export function useTrackRecent(route: Pick<Route, 'name' | 'id'> | { name: 'home'; id: '' }): void {
  const view = routeView(route);
  useEffect(() => { if (KEPT.has(route.name)) change({ views: front(mine(recent.get()).views, view, 7) }); }, [route.name, view]);
}
