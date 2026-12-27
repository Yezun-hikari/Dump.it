/**
 * Contract of `/api/v1/github`, see docs/API-GITHUB.md. Nothing here is an entity: the server passes the calls on to GitHub
 * with the token of the user, and only the connection, the chosen repositories and the linked tasks are stored.
 */
import type { ID, ISODateTime } from './types.ts';

/** "owner/name" */
export type GithubRepoName = string;
export const GITHUB_REPO = /^[A-Za-z0-9][A-Za-z0-9_-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;
export const GITHUB_LIMITS = { repos: 30, title: 256, body: 65_536, labels: 100, assignees: 10 } as const;

/** Unread is not among them, it has its own endpoint. A repository is chosen with `repo`. */
export const GITHUB_FILTERS = ['assigned', 'mentioned', 'created', 'pulls', 'repo'] as const;
export type GithubFilter = (typeof GITHUB_FILTERS)[number];

export const GITHUB_REACTIONS = {
  THUMBS_UP: '👍', THUMBS_DOWN: '👎', LAUGH: '😄', HOORAY: '🎉', CONFUSED: '😕', HEART: '❤️', ROCKET: '🚀', EYES: '👀',
} as const;
export type GithubReaction = keyof typeof GITHUB_REACTIONS;

/** GET /github. The token itself never leaves the server. */
export interface GithubStatus {
  connected: boolean;
  /** GitHub refused the stored token, or it cannot be decrypted any more. `connected` stays true. */
  needs_reconnect: boolean;
  login: string | null;
  method: 'oauth' | 'token' | null;
  /** The button for the device flow works, because the server has GITHUB_CLIENT_ID. */
  device_flow: boolean;
  repos: GithubRepoName[];
}
/** POST /github/device */
export interface GithubDevice { user_code: string; verification_uri: string; expires_in: number; interval: number }
/** POST /github/device/poll. Ask again after `interval` seconds, it can grow. */
export type GithubDevicePoll = { state: 'pending'; interval: number } | { state: 'connected'; status: GithubStatus };

export interface GithubUser { login: string; name: string | null }
/** `color`: six hex digits without "#". */
export interface GithubLabel { name: string; color: string; description: string | null }
/** GET /github/repos */
export interface GithubRepo { name: GithubRepoName; description: string | null; is_private: boolean }

/** A row of a list. `state` of a pull request can also be `merged`. */
export interface GithubItem {
  repo: GithubRepoName; number: number; title: string; url: string; is_pr: boolean;
  state: 'open' | 'closed' | 'merged'; state_reason: 'completed' | 'not_planned' | 'duplicate' | null; is_draft: boolean;
  author: string | null; // login, null = deleted account
  labels: GithubLabel[]; assignees: string[]; comment_count: number;
  created_at: ISODateTime; updated_at: ISODateTime;
}
/** GET /github/items */
export interface GithubItems { items: GithubItem[]; total: number; next_cursor: string | null }

export interface GithubReactions { content: GithubReaction; count: number; mine: boolean }
/** `body` is the Markdown for editing, `body_html` the same text rendered by GitHub: only for reading, and never to be inserted unfiltered. */
export interface GithubComment {
  id: string; url: string; author: string | null; body: string; body_html: string; created_at: ISODateTime; updated_at: ISODateTime;
  is_edited: boolean; is_mine: boolean; can_edit: boolean; can_delete: boolean; // the last two only for own comments
  reactions: GithubReactions[];
}
/** Oldest first. `older_cursor` leads to the ones before, null = this is the beginning. */
export interface GithubComments { comments: GithubComment[]; older_cursor: string | null }

/** GET /github/items/:owner/:repo/:number */
export interface GithubDetail extends GithubItem, GithubComments {
  id: string; // global node id, the `subject_id` for comments and reactions
  body: string; body_html: string; reactions: GithubReactions[]; is_locked: boolean;
  /** What GitHub allows. Pull requests never have can_close, can_reopen, can_label, can_assign. */
  can: { comment: boolean; react: boolean; close: boolean; reopen: boolean; label: boolean; assign: boolean };
  task_id: ID | null; // the task that was made from this issue, if it still exists
}

/** PATCH /github/items/:owner/:repo/:number, issues only. Differences, so that changes of other people survive. */
export interface GithubItemPatch {
  state?: 'open' | 'closed'; state_reason?: 'completed' | 'not_planned'; // the reason only together with `closed`
  add_labels?: string[]; remove_labels?: string[]; add_assignees?: string[]; remove_assignees?: string[];
}
/** POST /github/items */
export interface GithubNewIssue { repo: GithubRepoName; title: string; body?: string; labels?: string[]; assignees?: string[] }

/** POST /github/preview. `repo` gives short references like "#1" their target. */
export interface GithubPreview { text: string; repo?: GithubRepoName }

/** GET /github/repos/:owner/:repo */
export interface GithubRepoDetail { name: GithubRepoName; can_create: boolean; can_triage: boolean; labels: GithubLabel[] }

/** GET /github/unread: notifications about issues and pull requests. `supported` false = this kind of token cannot read them, hide the counter. */
export interface GithubUnread { supported: boolean; count: number; has_more: boolean; items: GithubUnreadItem[] }
export interface GithubUnreadItem {
  thread_id: string; repo: GithubRepoName; number: number; title: string; is_pr: boolean; reason: string; updated_at: ISODateTime;
}
