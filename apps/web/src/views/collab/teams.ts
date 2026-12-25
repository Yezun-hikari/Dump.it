import type { Workspace } from '@dumpit/shared';
import { getClient } from '../../lib/session.ts';

/** Teams in which I may create things, by name. Reads the store: use it with `useVersion('workspace', 'workspace_member')`. */
export function myTeams(): Workspace[] {
  const { store, user_id } = getClient();
  return store.list('workspace_member', { user_id }).flatMap((m) => (m.role === 'guest' ? [] : store.get('workspace', m.workspace_id) ?? [])).sort((a, b) => a.name.localeCompare(b.name));
}
