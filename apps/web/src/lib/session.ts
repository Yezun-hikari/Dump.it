import { getLang } from '../i18n/index.ts';
import { api, apiUrl, configureApi } from './api.ts';
import { memoryDb, openIdb } from './db.ts';
import { DEMO } from './demo.ts';
import { platform } from './platform.ts';
import { getRoute } from './router.ts';
import type { SyncResponse } from '@dumpit/shared';
import { createValue, readLocal, writeLocal } from './store.ts';
import { leader, SyncClient, watchServer } from './sync.ts';

/** `token` null with a `user_id` = session expired: local data and unsent changes wait for the next login. */
interface Stored { server: string; token: string | null; user_id: string | null }
const KEY = 'dumpit.session';
const EMPTY: Stored = { server: '', token: null, user_id: null };

export interface ServerInfo {
  name: string; version: string; registration_open: boolean;
  features: { smtp: boolean; ai: boolean; ai_transcribe: boolean; mail_to_task: boolean; push: boolean; public_projects: boolean; geocoder: boolean };
  vapid_key: string | null;
}
export type SessionState =
  | { phase: 'starting' }
  | { phase: 'anonymous'; expired: boolean }
  | { phase: 'active'; client: SyncClient };

export const session = createValue<SessionState>({ phase: 'starting' });
let stored = EMPTY;
let watcher: { close(): void } | null = null;

export const getServer = () => stored.server;
export function getClient(): SyncClient {
  const s = session.get();
  if (s.phase !== 'active') throw new Error('No active session');
  return s.client;
}

function save(patch: Partial<Stored>) {
  stored = { ...stored, ...patch };
  configureApi({ server: stored.server, token: stored.token });
  writeLocal(KEY, stored);
}

export async function startSession(): Promise<void> {
  configureApi({ client: platform.kind, onUnauthorized: () => { void expire(); } });
  save({ ...EMPTY, ...readLocal<Partial<Stored>>(KEY, {}) });
  window.addEventListener('storage', (e) => {
    // Another tab logged in or out. A fresh start is the only state that cannot be wrong.
    if (e.key === KEY && readLocal<Stored>(KEY, EMPTY).token !== stored.token) location.reload();
  });
  if (stored.token && stored.user_id) await activate();
  else session.set({ phase: 'anonymous', expired: !!stored.user_id });
}

async function activate() {
  const { token, user_id, server } = stored as { token: string; user_id: string; server: string };
  const name = `dumpit:${server}:${user_id}`;
  const db = DEMO ? memoryDb() : await openIdb(name).catch((e: unknown) => {
    console.error('IndexedDB is not available, working without offline storage', e);
    return memoryDb();
  });
  const locks = navigator.locks as LockManager | undefined; // missing without HTTPS; the uuids then prevent doubles
  const client = new SyncClient({
    user_id, db, client: platform.kind,
    send: (body) => api.post<SyncResponse>('/sync', body),
    lock: locks && ((body) => locks.request(`${name}:sync`, body)),
    channel: new BroadcastChannel(name),
  });
  await client.load();
  session.set({ phase: 'active', client });
  void client.sync();
  if (isQuickAddWindow()) return; // short-lived: it must not become the leader
  if (DEMO) return leader.set(true); // nothing changes on the simulated server by itself
  const url = new URL(apiUrl('/ws'), location.href);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  watcher = watchServer({ url: url.href, token, name, onChanged: () => { void client.sync(); } });
}

/** The small window of the desktop shell at `/#/quick-add`. */
export const isQuickAddWindow = () => getRoute().name === 'quick-add';
/** Closes the window without losing what was just entered; another window or the next start sends it. */
export async function closeWindow(): Promise<void> {
  await getClient().persisted();
  window.close();
}

function stopWatching() {
  watcher?.close();
  watcher = null;
}

async function expire() {
  const s = session.get();
  if (s.phase !== 'active') return;
  save({ token: null });
  session.set({ phase: 'anonymous', expired: true });
  stopWatching();
  await s.client.close();
}

/** After login, registration or password reset. Another account on this device gets its own database. */
export async function enter(result: { token: string; user: { id: string } }): Promise<void> {
  save({ token: result.token, user_id: result.user.id });
  await activate();
}

/** Deletes the local data. Ask first when `client.status.pending` is not 0. */
export async function logout(): Promise<void> {
  const s = session.get();
  stopWatching(); // the server closes this socket too, which must not look like an expired session
  await api.post('/auth/logout').catch(() => {}); // offline: the session ends by expiry or in the session list
  if (s.phase === 'active') await s.client.close(true);
  save({ token: null, user_id: null });
  writeLocal('dumpit.draft', undefined); // unsaved text of the task editor
  writeLocal('dumpit.recent', undefined); // searches
  platform.scheduleReminders([]);
  platform.native?.scheduleLocationReminders?.([]);
  platform.setBadge(0);
  platform.updateWidget({ updated_at: Date.now(), date: '', lang: getLang(), dark: null, accent: '', views: [], completed_today: 0, daily_goal: 0 });
  location.hash = '/login';
  location.reload();
}

export async function setServer(server: string): Promise<ServerInfo> {
  const before = stored.server;
  configureApi({ server });
  try {
    const info = await api.get<ServerInfo>('/info');
    save({ server, ...(server === before ? {} : { token: null, user_id: null }) });
    return info;
  } catch (e) {
    configureApi({ server: before });
    throw e;
  }
}
