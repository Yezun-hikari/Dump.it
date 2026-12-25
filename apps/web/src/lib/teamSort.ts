import { t } from '../i18n/index.ts';
import type { MenuItems } from '../ui/index.ts';
import { byOrder } from './order.ts';
import { localValue } from './store.ts';

/** How this device orders the folders and projects of a team. Only admins define the manual order. */
export type TeamSort = 'manual' | 'az' | 'za';
const sorts = localValue<Record<string, TeamSort>>('dumpit.team.sort', {});
export const useTeamSort = (workspace_id: string): TeamSort => sorts.use()[workspace_id] ?? 'manual';

export function sortTeam<T extends { id: string; name: string; order_key: string }>(rows: T[], sort: TeamSort): T[] {
  if (sort === 'manual') return [...rows].sort(byOrder);
  const sign = sort === 'az' ? 1 : -1;
  return [...rows].sort((a, b) => sign * a.name.localeCompare(b.name, undefined, { numeric: true }) || byOrder(a, b));
}
export function teamSortItems(workspace_id: string): MenuItems {
  const now = sorts.get()[workspace_id] ?? 'manual';
  return (['manual', 'az', 'za'] as const).map((sort) => ({
    label: t(`collab.sort_${sort}`), checked: sort === now, onSelect: () => sorts.set({ ...sorts.get(), [workspace_id]: sort }),
  }));
}
