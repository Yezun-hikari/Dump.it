import { useEffect } from 'react';
import type { GithubItem, GithubRepoName, GithubStatus, GithubUnread } from '@dumpit/shared';
import { t } from '../i18n/index.ts';
import { api, ApiError } from './api.ts';
import { errorText, useSyncStatus } from './hooks.ts';
import { getClient } from './session.ts';
import { createValue } from './store.ts';
import { toast } from './toast.ts';

const NOT_CONNECTED: GithubStatus = { connected: false, needs_reconnect: false, login: null, method: null, device_flow: false, repos: [] };
const REFRESH = 5 * 60_000;

/** Shared by the sidebar, the page and the settings. Neither data nor error = not known yet. */
export const githubStatus = createValue<{ data?: GithubStatus; error?: unknown }>({});
export const githubUnread = createValue<GithubUnread | null>(null);
/** The last item that was loaded or changed, so that the list behind the dialog follows. */
export const githubItem = createValue<GithubItem | null>(null);
/** Unsent texts while the app is open, by user and place. */
export const githubDrafts = new Map<string, { text: string; original?: string }>();
/** Ignores the draft of an earlier version of a comment, because saving it would undo the newer one. */
export function githubDraft(key: string, original?: string): string | undefined {
  const draft = githubDrafts.get(key);
  return draft?.original === original ? draft?.text : undefined;
}

// Raised by every request and every known answer: an older answer must not overwrite a newer one.
let statusCall = 0;
let unreadCall = 0;

export function setGithubStatus(data: GithubStatus): void {
  statusCall++;
  githubStatus.set({ data });
}
export async function loadGithubStatus(): Promise<void> {
  const call = ++statusCall;
  const next = await api.get<GithubStatus>('/github').then((data) => ({ data }), (error: unknown) => (
    error instanceof ApiError && error.status === 404 ? { data: NOT_CONNECTED, error: { code: 'unknown_command' } } : { ...githubStatus.get(), error }));
  if (call === statusCall) githubStatus.set(next);
}

/** Every failed call goes through here: it can be the first to notice that the connection is gone. */
export function noteGithubError(e: unknown): void {
  const { data } = githubStatus.get();
  if (!(e instanceof ApiError) || !data) return;
  if (e.code === 'github_reconnect' && !data.needs_reconnect) setGithubStatus({ ...data, needs_reconnect: true });
  else if (e.code === 'conflict' || (e.code === 'github_not_connected' && data.connected)) void loadGithubStatus();
}
/** `conflict` only means here that the connection was changed at the same time. */
export const githubErrorText = (e: unknown) => (e instanceof ApiError && e.code === 'conflict' ? t('github.conflict') : errorText(e));
/** The `onError` of `useAction` for calls to GitHub. */
export function githubFailed(e: unknown): void {
  noteGithubError(e);
  toast(githubErrorText(e), { kind: 'error' });
}

// The server asks GitHub only once a minute, so its next answer can still contain what was just read.
const read = new Map<string, string>();
/** Resolves with the error, if there was one. */
export async function loadGithubUnread(): Promise<unknown> {
  const call = ++unreadCall;
  try {
    const next = await api.get<GithubUnread>('/github/unread');
    if (call !== unreadCall) return undefined;
    const items = next.items.filter((x) => read.get(x.thread_id) !== x.updated_at);
    githubUnread.set({ ...next, items, count: next.count - (next.items.length - items.length) });
    return undefined;
  } catch (e) { // the old number stays until the next attempt
    if (call === unreadCall) noteGithubError(e);
    return call === unreadCall || !githubUnread.get() ? e : undefined; // a newer call already succeeded
  }
}
export const sameRepo = (a: GithubRepoName, b: GithubRepoName) => a.toLowerCase() === b.toLowerCase();
export function markGithubRead(repo: GithubRepoName, number: number): void {
  const unread = githubUnread.get();
  const item = unread?.items.find((x) => x.number === number && sameRepo(x.repo, repo));
  if (!unread || !item) return;
  read.set(item.thread_id, item.updated_at);
  githubUnread.set({ ...unread, count: unread.count - 1, items: unread.items.filter((x) => x !== item) });
  api.post(`/github/unread/${encodeURIComponent(item.thread_id)}/read`).catch(() => { read.delete(item.thread_id); }).finally(() => { void loadGithubUnread(); });
}

export const githubUsable = (status: GithubStatus | undefined) => !!status?.connected && !status.needs_reconnect;

/** Used once, by the shell: it only exists while somebody is logged in. */
export function useGithubConnection(): void {
  const client = getClient();
  const { online } = useSyncStatus();
  const { data } = githubStatus.use();
  const usable = githubUsable(data);
  const login = data?.login;
  useEffect(() => () => { // another account may follow
    statusCall++;
    unreadCall++;
    read.clear();
    githubStatus.set({});
    githubUnread.set(null);
    githubItem.set(null);
  }, [client]);
  useEffect(() => { if (online && !githubStatus.get().data) void loadGithubStatus(); }, [client, online]);
  useEffect(() => {
    if (!usable) return;
    const refresh = () => { if (document.visibilityState === 'visible') void loadGithubUnread(); };
    refresh();
    const timer = setInterval(refresh, REFRESH);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      unreadCall++;
      githubUnread.set(null);
    };
  }, [client, usable, login]);
}
