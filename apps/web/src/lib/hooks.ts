import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { hasMessage, t, getLang } from '../i18n/index.ts';
import { getClient } from './session.ts';
import {
  CommandError, defaultSettings, nowContext,
  type Command, type EntityMap, type EntityType, type FilterEnv, type ID, type NowContext, type Project, type UserPublic, type UserSettings,
} from '@dumpit/shared';
import type { SyncStatus } from './sync.ts';
import { toast } from './toast.ts';

const noop = () => () => {};

/** One entity, or undefined. The reference only changes when the entity changes. */
export function useEntity<T extends EntityType>(type: T, id: ID | null | undefined): EntityMap[T] | undefined {
  const client = getClient();
  return useSyncExternalStore(id ? client.subscribe : noop, () => (id ? client.store.get(type, id) : undefined));
}

/** Raised with every change of one of the types; a dependency for `useMemo` around direct reads of the store. */
export function useVersion(...types: EntityType[]): string {
  const client = getClient();
  return useSyncExternalStore(client.subscribe, () => types.map((x) => client.version(x)).join());
}

/** All entities whose fields equal `where`, unordered. The array only changes when an entity of the type changes. */
export function useList<T extends EntityType>(type: T, where?: Partial<EntityMap[T]>): EntityMap[T][] {
  const client = getClient();
  const key = JSON.stringify(where ?? {});
  const version = useVersion(type);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands for the content of the store
  return useMemo(() => client.store.list(type, JSON.parse(key) as Partial<EntityMap[T]>), [client, type, key, version]);
}

export function useSyncStatus(): SyncStatus {
  const client = getClient();
  return useSyncExternalStore(client.subscribe, () => client.status);
}

export const deviceTimezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
let fallback: UserSettings | undefined;
/** Outside React. */
export function getSettings(): UserSettings {
  const client = getClient();
  return client.store.get('user_settings', client.user_id)
    ?? (fallback?.id === client.user_id ? fallback : (fallback = defaultSettings(client.user_id, getLang(), deviceTimezone())));
}
export function useSettings(): UserSettings {
  return useSyncExternalStore(getClient().subscribe, getSettings);
}

export type Me = NonNullable<ReturnType<typeof getClient>['meta']['user']>;
/** The logged-in user. The shell renders only after the first sync, so it is always known. */
export function useUser(): Me {
  const client = getClient();
  return useSyncExternalStore(client.subscribe, () => client.meta.user!);
}
/** Everybody who shares a project or workspace with me, including me. */
export function useUsers(): UserPublic[] {
  const client = getClient();
  return useSyncExternalStore(client.subscribe, () => client.meta.users);
}
export function useUserById(id: ID | null | undefined): UserPublic | undefined {
  return useUsers().find((u) => u.id === id);
}

/** Starts of minutes, so that "today" and "overdue" move on while the app is open. */
const minute = () => Math.floor(Date.now() / 60_000) * 60_000;
export function useNow(): NowContext {
  const settings = useSettings();
  const [now, setNow] = useState(minute);
  useEffect(() => {
    const timer = setInterval(() => setNow(minute()), 5_000);
    return () => clearInterval(timer);
  }, []);
  return useMemo(() => nowContext(new Date(now).toISOString(), settings), [now, settings]);
}

/** Environment for `matchTask`, `runFilter`, `arrange`, `todayTasks`. New whenever related data changes. */
export function useFilterEnv(): FilterEnv {
  const { store, user_id } = getClient();
  const users = useUsers();
  const ctx = useNow();
  const version = useVersion('project', 'project_member', 'project_pref', 'section', 'label', 'filter', 'folder', 'workspace', 'day_order');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- as in useList
  return useMemo(() => ({ store, user_id, users, ctx }), [store, user_id, users, ctx, version]);
}

export function errorText(e: unknown): string {
  const code = e && typeof e === 'object' && 'code' in e ? String(e.code) : 'other';
  const key = `common.error_${code}`;
  return t(hasMessage(key) ? key : 'common.error_other');
}

export interface CommandInput { type: string; args: Record<string, unknown> }
/**
 * Runs commands as one unit: at once on the screen, later on the server. With `toast` a message appears, with an undo
 * button if possible. Errors are shown. Returns false when nothing was changed. Needs no React context.
 */
export function dispatch(input: CommandInput | CommandInput[], options: { toast?: string } = {}): boolean {
  let undo: Command[];
  try {
    undo = getClient().dispatch(Array.isArray(input) ? input : [input]);
  } catch (e) {
    if (!(e instanceof CommandError)) throw e;
    toast(errorText(e), { kind: 'error' });
    return false;
  }
  if (options.toast) {
    toast(options.toast, undo.length ? { undo: true, action: { label: t('common.undo'), run: () => { dispatch(undo); } } } : {});
  }
  return true;
}

/** For REST calls started by a button: busy state, and errors as a toast unless `onError` handles them. */
export function useAction<A extends unknown[]>(action: (...args: A) => Promise<unknown>, onError?: (e: unknown) => void) {
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (...args: A): Promise<boolean> => {
    setBusy(true);
    try {
      await action(...args);
      return true;
    } catch (e) {
      if (onError) onError(e);
      else toast(errorText(e), { kind: 'error' });
      return false;
    } finally { setBusy(false); }
  }, [action, onError]);
  return [run, busy] as const;
}

export function useMediaQuery(query: string): boolean {
  const list = useMemo(() => window.matchMedia(query), [query]);
  return useSyncExternalStore(
    useCallback((l) => { list.addEventListener('change', l); return () => list.removeEventListener('change', l); }, [list]),
    () => list.matches,
  );
}
/** Same width as in the CSS files. */
export const useIsMobile = () => useMediaQuery('(max-width: 767px)');

export function useInbox(): Project | undefined {
  const { user_id } = getClient();
  return useList('project', { is_inbox: true, owner_id: user_id })[0];
}
