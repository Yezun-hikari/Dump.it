import type { FastifyInstance, FastifyRequest } from 'fastify';
import {
  GITHUB_FILTERS, GITHUB_LIMITS, GITHUB_REACTIONS, GITHUB_REPO, type GithubComment, type GithubComments, type GithubDetail, type GithubFilter, type GithubItem,
  type GithubItemPatch, type GithubItems, type GithubLabel, type GithubNewIssue, type GithubPreview, type GithubReaction, type GithubReactions, type GithubRepoDetail, type GithubUser, type ID,
} from '@dumpit/shared';
import { ApiError, invalid } from '../../errors.ts';
import { body, bool, type IdParams, oneOf, query, str } from '../../http.ts';
import { connect, repoPath } from './account.ts';
import { githubError, graphql, type Hub, pages, rest, segment } from './client.ts';
import * as Q from './queries.ts';
import { issueState, linkedTask, linkStates, sawState } from './tasks.ts';

const PAGE = 30;
const MAX_RESULTS = 1000; // GitHub gives no more of a search
const MAX_QUERY = 256;
const NODE_ID = /^[\w=-]{1,200}$/;

// ---------- parameters ----------
export type ItemParams = { Params: { owner: string; repo: string; number: string } };
export type RepoParams = { Params: { owner: string; repo: string } };

export function repoOf({ params: { owner, repo } }: FastifyRequest<RepoParams>): { owner: string; name: string } {
  if (!GITHUB_REPO.test(`${owner}/${repo}`)) throw invalid('This is not the name of a repository');
  return { owner, name: repo };
}
export function itemOf(req: FastifyRequest<ItemParams>): { owner: string; name: string; number: number } {
  if (!/^[1-9]\d{0,8}$/.test(req.params.number)) throw invalid('The number must be a positive whole number');
  return { ...repoOf(req as unknown as FastifyRequest<RepoParams>), number: Number(req.params.number) };
}
function commentId({ params: { id } }: FastifyRequest<IdParams>): string {
  if (!NODE_ID.test(id)) throw invalid('This is not the id of a comment');
  return id;
}
function choice<T extends string>(req: FastifyRequest, name: string, values: readonly T[], fallback?: T): T {
  const value = query(req, name) ?? fallback;
  if (!values.includes(value as T)) throw invalid(`${name} must be one of ${values.join(', ')}`);
  return value as T;
}
const isCode = (error: unknown, code: ApiError['code']) => error instanceof ApiError && error.code === code;

// ---------- lists ----------
interface FoundItem {
  repository_url: string; number: number; title: string; html_url: string; state: 'open' | 'closed'; state_reason?: string | null; draft?: boolean | null; user: { login: string } | null;
  labels: GithubLabel[]; assignees?: { login: string }[] | null; comments: number; created_at: string; updated_at: string; pull_request?: { merged_at?: string | null };
}
/** GraphQL leaves out the ending. */
const loginOf = (user: { login: string } | null) => user?.login.replace(/\[bot\]$/, '') ?? null;
const reasonOf = (reason?: string | null) => (['completed', 'not_planned', 'duplicate'] as const).find((r) => r === reason?.toLowerCase()) ?? null;
const labelOf = ({ name, color, description }: GithubLabel): GithubLabel => ({ name, color, description: description || null });

const foundItem = (i: FoundItem): GithubItem => ({
  repo: i.repository_url.split('/').slice(-2).join('/'), number: i.number, title: i.title, url: i.html_url, is_pr: Boolean(i.pull_request),
  state: i.pull_request?.merged_at ? 'merged' : i.state, state_reason: reasonOf(i.state_reason), is_draft: Boolean(i.draft),
  author: loginOf(i.user), labels: i.labels.map(labelOf), assignees: (i.assignees ?? []).map((a) => loginOf(a)!), comment_count: i.comments, created_at: i.created_at, updated_at: i.updated_at,
});

const FILTERS: Record<Exclude<GithubFilter, 'repo'>, string> = {
  assigned: 'is:issue assignee:@me', mentioned: 'is:issue mentions:@me', created: 'is:issue author:@me', pulls: 'is:pr (involves:@me OR review-requested:@me)',
};
/** Adds what the user typed as plain words. In quotes GitHub takes nothing for a qualifier, an operator or a parenthesis. */
export function searchQuery(filter: string, text: string): string {
  let result = filter;
  for (const word of text.replace(/["\\\p{C}]/gu, ' ').split(/\s+/)) {
    // A longer search is an error for GitHub. A few words less only find more.
    const room = MAX_QUERY - result.length - 3;
    if (/[\p{L}\p{N}]/u.test(word) && room > 0) result += ` "${word.slice(0, room)}"`;
  }
  return result;
}

async function search(hub: Hub, filter: string, text: string, page: number, advanced: boolean): Promise<GithubItems> {
  const params = new URLSearchParams({ q: searchQuery(filter, text), sort: 'updated', order: 'desc', per_page: String(PAGE), page: String(page), ...(advanced && { advanced_search: 'true' }) });
  const { items, total_count } = await rest<{ items: FoundItem[]; total_count: number }>(hub, 'GET', `search/issues?${params}`);
  return { items: items.map(foundItem), total: total_count, next_cursor: page * PAGE < Math.min(total_count, MAX_RESULTS) ? String(page + 1) : null };
}

// ---------- one issue or pull request ----------
interface Nodes<T> { nodes: T[] }
interface ReactionGroup { content: GithubReaction; viewerHasReacted: boolean; reactors: { totalCount: number } }
interface CommentNode {
  id: string; url: string; author: { login: string } | null; body: string; bodyHTML: string; createdAt: string; updatedAt: string; lastEditedAt: string | null;
  viewerDidAuthor: boolean; viewerCanUpdate: boolean; viewerCanDelete: boolean; reactionGroups: ReactionGroup[] | null;
}
interface CommentPage extends Nodes<CommentNode> { totalCount: number; pageInfo: { hasPreviousPage: boolean; startCursor: string | null } }
interface SubjectNode {
  __typename: 'Issue' | 'PullRequest'; id: string; number: number; title: string; url: string; body: string; bodyHTML: string; createdAt: string; updatedAt: string; locked: boolean; viewerCanReact: boolean;
  author: { login: string } | null; labels: Nodes<GithubLabel> | null; assignees: Nodes<{ login: string }>; reactionGroups: ReactionGroup[] | null; comments: CommentPage;
  state?: string; stateReason?: string | null; viewerCanClose?: boolean; viewerCanReopen?: boolean; viewerCanLabel?: boolean; viewerCanAssign?: boolean; prState?: string; isDraft?: boolean;
}

const reactionsOf = (groups: ReactionGroup[] | null): GithubReactions[] =>
  (groups ?? []).filter((g) => g.reactors.totalCount > 0 && Object.hasOwn(GITHUB_REACTIONS, g.content)).map((g) => ({ content: g.content, count: g.reactors.totalCount, mine: g.viewerHasReacted }));
const commentOf = (c: CommentNode): GithubComment => ({
  id: c.id, url: c.url, author: c.author?.login ?? null, body: c.body, body_html: c.bodyHTML, created_at: c.createdAt, updated_at: c.updatedAt, is_edited: c.lastEditedAt !== null,
  is_mine: c.viewerDidAuthor, can_edit: c.viewerDidAuthor && c.viewerCanUpdate, can_delete: c.viewerDidAuthor && c.viewerCanDelete, reactions: reactionsOf(c.reactionGroups),
});
const commentsOf = ({ nodes, pageInfo }: CommentPage): GithubComments => ({ comments: nodes.map(commentOf), older_cursor: pageInfo.hasPreviousPage ? pageInfo.startCursor : null });

async function readDetail(hub: Hub, user_id: ID, item: { owner: string; name: string; number: number }): Promise<GithubDetail> {
  const { repository: repo } = await graphql<{ repository: { nameWithOwner: string; isArchived: boolean; viewerPermission: string | null; issueOrPullRequest: SubjectNode } }>(hub, Q.DETAIL, item);
  const s = repo.issueOrPullRequest;
  const is_pr = s.__typename === 'PullRequest';
  const state = (s.state ?? s.prState)!.toLowerCase() as GithubItem['state'];
  const writer = ['WRITE', 'MAINTAIN', 'ADMIN'].includes(repo.viewerPermission ?? '');
  return {
    id: s.id, repo: repo.nameWithOwner, number: s.number, title: s.title, url: s.url, is_pr, state, state_reason: reasonOf(s.stateReason), is_draft: Boolean(s.isDraft),
    author: s.author?.login ?? null, labels: (s.labels?.nodes ?? []).map(labelOf), assignees: s.assignees.nodes.map((a) => a.login), comment_count: s.comments.totalCount,
    created_at: s.createdAt, updated_at: s.updatedAt, body: s.body, body_html: s.bodyHTML, reactions: reactionsOf(s.reactionGroups), is_locked: s.locked, ...commentsOf(s.comments),
    can: {
      comment: !repo.isArchived && (!s.locked || writer), react: s.viewerCanReact, close: state === 'open' && Boolean(s.viewerCanClose), reopen: state === 'closed' && Boolean(s.viewerCanReopen),
      label: Boolean(s.viewerCanLabel), assign: Boolean(s.viewerCanAssign),
    },
    task_id: is_pr ? null : linkedTask(hub.app, user_id, s.id),
  };
}

export interface IssueNode { id: string; number: number; title: string; url: string; closed: boolean; repo: string }
/** Also finds the current name of a renamed repository, because writing under the old one only gives a redirect. */
export async function readIssue(hub: Hub, item: { owner: string; name: string; number: number }): Promise<IssueNode> {
  const { repository } = await graphql<{ repository: { nameWithOwner: string; issueOrPullRequest: IssueNode & { __typename: string } } }>(hub, Q.ISSUE, item);
  const { __typename, ...issue } = repository.issueOrPullRequest;
  if (__typename !== 'Issue') throw invalid('This only works for issues, not for pull requests');
  return { ...issue, repo: repository.nameWithOwner };
}

const names = (max: number): Record<string, unknown> => ({ type: 'array', maxItems: max, items: str(256, 1) });
const labels = names(GITHUB_LIMITS.labels);
const assignees = names(GITHUB_LIMITS.assignees);
const text = str(GITHUB_LIMITS.body, 1);
const nodeId = { type: 'string', pattern: NODE_ID.source };

export function itemRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const session = { config: { session: true } };

  api.get('/github/items', session, async (req): Promise<GithubItems> => {
    const filter = choice(req, 'filter', GITHUB_FILTERS);
    const [repo, type, q, cursor] = ['repo', 'type', 'q', 'cursor'].map((name) => query(req, name));
    if ((filter === 'repo') !== (repo !== undefined)) throw invalid('repo belongs to filter=repo');
    if (filter !== 'repo' && type !== undefined) throw invalid('type belongs to filter=repo');
    if (repo !== undefined && !GITHUB_REPO.test(repo)) throw invalid('This is not the name of a repository');
    if (q !== undefined && q.length > MAX_QUERY) throw invalid(`q is longer than ${MAX_QUERY} characters`);
    if (cursor !== undefined && !(/^[1-9]\d?$/.test(cursor) && (Number(cursor) - 1) * PAGE < MAX_RESULTS)) throw invalid('Invalid cursor');
    const kind = choice(req, 'type', ['issue', 'pr'], 'issue');
    const state = choice(req, 'state', ['open', 'closed'], 'open');
    const hub = await connect(app, req.user.id);
    const list = (scope: string) => search(hub, `${scope} is:${state}`, q ?? '', Number(cursor ?? 1), filter === 'pulls');
    if (filter !== 'repo') return list(FILTERS[filter]);
    const inRepo = (name: string) => list(`is:${kind} repo:${name}`);
    try {
      return await inRepo(repo!);
    } catch (error) {
      if (!isCode(error, 'github_rejected')) throw error;
      // The search does not know old names and does not say what is missing. This finds the new name or ends with 404.
      const { full_name } = await rest<{ full_name: string }>(hub, 'GET', repoPath(repo!));
      if (full_name === repo) throw error;
      return inRepo(full_name);
    }
  });

  const newIssue = body({ repo: { type: 'string', pattern: GITHUB_REPO.source }, title: { ...str(GITHUB_LIMITS.title, 1), pattern: '\\S' } }, { body: str(GITHUB_LIMITS.body), labels, assignees });
  api.post('/github/items', { ...session, schema: newIssue }, async (req, reply) => {
    const { repo, ...issue } = req.body as GithubNewIssue;
    const hub = await connect(app, req.user.id);
    const { full_name } = await rest<{ full_name: string }>(hub, 'GET', repoPath(repo)); // see readIssue()
    const { number } = await rest<{ number: number }>(hub, 'POST', `${repoPath(full_name)}/issues`, issue);
    return reply.code(201).send({ repo: full_name, number });
  });

  api.get<ItemParams>('/github/items/:owner/:repo/:number', session, async (req) => {
    const item = itemOf(req);
    const before = linkStates(app, req.user.id);
    const detail = await readDetail(await connect(app, req.user.id), req.user.id, item);
    if (!detail.is_pr) sawState(app, req.user.id, before, detail.id, detail.state === 'closed');
    return detail;
  });

  api.get<ItemParams>('/github/items/:owner/:repo/:number/comments', session, async (req) => {
    const item = itemOf(req);
    const cursor = query(req, 'cursor');
    if (!cursor || !/^[\w+/=:-]{1,200}$/.test(cursor)) throw invalid('Invalid cursor');
    const { repository } = await graphql<{ repository: { issueOrPullRequest: { comments: CommentPage } } }>(await connect(app, req.user.id), Q.OLDER_COMMENTS, { ...item, cursor });
    return commentsOf(repository.issueOrPullRequest.comments);
  });

  const patch = body({}, {
    state: oneOf('open', 'closed'), state_reason: oneOf('completed', 'not_planned'), add_labels: labels, remove_labels: labels, add_assignees: assignees, remove_assignees: assignees,
  });
  api.patch<ItemParams>('/github/items/:owner/:repo/:number', { ...session, schema: patch }, async (req) => {
    const item = itemOf(req);
    const { state, state_reason, ...p } = req.body as GithubItemPatch;
    if (state_reason && state !== 'closed') throw invalid('state_reason belongs to state=closed');
    const removed = (p.remove_labels ?? []).map(segment);
    const hub = await connect(app, req.user.id);
    const issue = await readIssue(hub, item);
    const path = `${repoPath(issue.repo)}/issues/${issue.number}`;
    if (p.add_labels?.length) await rest(hub, 'POST', `${path}/labels`, { labels: p.add_labels });
    for (const label of removed) await rest(hub, 'DELETE', `${path}/labels/${label}`).catch((error) => { if (!isCode(error, 'not_found')) throw error; }); // already gone
    if (p.add_assignees?.length) await rest(hub, 'POST', `${path}/assignees`, { assignees: p.add_assignees });
    if (p.remove_assignees?.length) await rest(hub, 'DELETE', `${path}/assignees`, { assignees: p.remove_assignees });
    if (state) {
      await rest(hub, 'PATCH', path, { state, ...(state_reason && { state_reason }) });
      issueState(app, req.user.id, issue.id, state === 'closed');
    }
    const [owner, name] = issue.repo.split('/') as [string, string];
    return readDetail(hub, req.user.id, { owner, name, number: issue.number });
  });

  api.get<RepoParams>('/github/repos/:owner/:repo', session, async (req): Promise<GithubRepoDetail> => {
    const repo = repoOf(req);
    const hub = await connect(app, req.user.id);
    // shortcut: 300 labels, more would need a search in the list of labels.
    const [{ repository: r }, { rows }] = await Promise.all([
      graphql<{ repository: { nameWithOwner: string; isArchived: boolean; hasIssuesEnabled: boolean; viewerCanCreateIssues: boolean; viewerPermission: string | null } }>(hub, Q.REPOSITORY, repo),
      pages<GithubLabel>(hub, `${repoPath(`${repo.owner}/${repo.name}`)}/labels?`, 100, 3),
    ]);
    return {
      name: r.nameWithOwner, can_create: !r.isArchived && r.hasIssuesEnabled && r.viewerCanCreateIssues, can_triage: !r.isArchived && r.viewerPermission !== null && r.viewerPermission !== 'READ',
      labels: rows.map(labelOf),
    };
  });

  api.get<RepoParams>('/github/repos/:owner/:repo/people', session, async (req) => {
    const repo = repoOf(req);
    const document = choice(req, 'for', ['mention', 'assign'], 'mention') === 'mention' ? Q.MENTIONABLE : Q.ASSIGNABLE;
    const q = query(req, 'q')?.slice(0, 100) ?? '';
    const { repository } = await graphql<{ repository: { users: Nodes<GithubUser> } }>(await connect(app, req.user.id), document, { ...repo, q });
    return { results: repository.users.nodes.map(({ login, name }) => ({ login, name: name || null })) };
  });

  api.post('/github/preview', { ...session, schema: body({ text }, { repo: { type: 'string', pattern: GITHUB_REPO.source } }) }, async (req) => {
    const { text, repo } = req.body as GithubPreview;
    return { html: await rest<string>(await connect(app, req.user.id), 'POST', 'markdown', { text, mode: 'gfm', context: repo }, true) };
  });

  // ---------- comments and reactions ----------
  api.post('/github/comments', { ...session, schema: body({ subject_id: nodeId, body: text }) }, async (req, reply) => {
    const b = req.body as { subject_id: string; body: string };
    const { addComment } = await graphql<{ addComment: { commentEdge: { node: CommentNode } } }>(await connect(app, req.user.id), Q.ADD_COMMENT, { id: b.subject_id, body: b.body });
    return reply.code(201).send(commentOf(addComment.commentEdge.node));
  });

  /** Whoever may write in a repository can also change comments of others on GitHub, but not here. */
  async function own(req: FastifyRequest<IdParams>): Promise<{ hub: Hub; id: string }> {
    const id = commentId(req);
    const hub = await connect(app, req.user.id);
    const { node } = await graphql<{ node: { __typename: string; viewerDidAuthor?: boolean } | null }>(hub, Q.COMMENT_AUTHOR, { id });
    if (!node) throw githubError('not_found');
    if (node.__typename !== 'IssueComment' || !node.viewerDidAuthor) throw new ApiError('github_forbidden', 'Only own comments can be changed');
    return { hub, id };
  }
  api.patch<IdParams>('/github/comments/:id', { ...session, schema: body({ body: text }) }, async (req) => {
    const { hub, id } = await own(req);
    const { updateIssueComment } = await graphql<{ updateIssueComment: { issueComment: CommentNode } }>(hub, Q.UPDATE_COMMENT, { id, body: (req.body as { body: string }).body });
    return commentOf(updateIssueComment.issueComment);
  });
  api.delete<IdParams>('/github/comments/:id', session, async (req, reply) => {
    const { hub, id } = await own(req);
    await graphql(hub, Q.DELETE_COMMENT, { id });
    return reply.code(204).send();
  });

  api.post('/github/reactions', { ...session, schema: body({ subject_id: nodeId, content: oneOf(...Object.keys(GITHUB_REACTIONS)), on: bool }) }, async (req) => {
    const b = req.body as { subject_id: string; content: GithubReaction; on: boolean };
    const { change } = await graphql<{ change: { reactionGroups: ReactionGroup[] | null } }>(await connect(app, req.user.id), b.on ? Q.ADD_REACTION : Q.REMOVE_REACTION, { id: b.subject_id, content: b.content });
    return { reactions: reactionsOf(change.reactionGroups) };
  });
}
