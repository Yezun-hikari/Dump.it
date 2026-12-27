import type { GithubDetail, GithubItem, GithubStatus } from '@dumpit/shared';
import { sameRepo } from '../../lib/github.ts';

/** `<owner>/<name>/<number>` in the address. */
export function parseIssue(text: string): { repo: string; number: number } | null {
  const m = /^([\w-]+\/[\w.-]+)\/([1-9]\d{0,9})$/.exec(text);
  return m && { repo: m[1]!, number: Number(m[2]) };
}

/** An answer only has the latest comments. Older ones that are loaded already stay in front of them. */
export function mergeDetail(old: GithubDetail | null, next: GithubDetail): GithubDetail {
  const first = next.comments[0];
  const at = old && first ? old.comments.findIndex((c) => c.id === first.id) : -1;
  return at <= 0 ? next : { ...next, comments: [...old!.comments.slice(0, at), ...next.comments], older_cursor: old!.older_cursor };
}

export interface ListParams { filter: 'assigned' | 'mentioned' | 'created' | 'pulls' | 'repo'; repo?: string; type?: 'issue' | 'pr'; state: 'open' | 'closed'; q?: string }
/** Puts a loaded or changed item into the list. The search of GitHub knows changes and new issues only after a while. */
export function mergeItem(items: GithubItem[], item: GithubItem, { filter, repo, type, state, q }: ListParams, login: GithubStatus['login']): GithubItem[] {
  const at = items.findIndex((x) => x.number === item.number && sameRepo(x.repo, item.repo));
  const fits = (state === 'open') === (item.state === 'open') && (filter !== 'assigned' || (!!login && item.assignees.includes(login)));
  if (at >= 0) return fits ? items.with(at, item) : items.toSpliced(at, 1);
  const mine = filter === 'repo' ? !!repo && sameRepo(repo, item.repo) && (type === 'pr') === item.is_pr : filter === 'created' ? !item.is_pr && item.author === login : filter === 'assigned' && !item.is_pr;
  return fits && mine && !q && (!items[0] || item.updated_at > items[0].updated_at) ? [item, ...items] : items;
}
