import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { type ID, LIMITS } from '@dumpit/shared';
import { getVisible } from '../../access.ts';
import type { AppContext } from '../../context.ts';
import { ApiError, statusOf } from '../../errors.ts';
import { body, str } from '../../http.ts';
import { connect } from './account.ts';
import { graphql } from './client.ts';
import { type ItemParams, itemOf, readIssue } from './items.ts';
import { ISSUE_STATES } from './queries.ts';

/** `account_id`: the GitHub account it was made with. Links outlive a disconnect and go on when the same account comes back. */
export const GITHUB_LINK_SQL = `
  CREATE TABLE github_link (
    user_id TEXT NOT NULL, issue_id TEXT NOT NULL, account_id INTEGER NOT NULL, repo TEXT NOT NULL, number INTEGER NOT NULL, task_id TEXT NOT NULL,
    closed INTEGER NOT NULL, -- the last known state of the issue: only a change to closed completes the task
    PRIMARY KEY (user_id, issue_id)
  ) STRICT;
`;
const INTERVAL = 5 * 60_000;
const BATCH = 100; // ids that GitHub accepts at once

/** The task made from an issue, null if there is none or the user no longer sees it. */
export function linkedTask(app: AppContext, user_id: ID, issue_id: string): ID | null {
  const link = app.db.get<{ task_id: ID }>('SELECT task_id FROM github_link WHERE user_id = ? AND issue_id = ?', user_id, issue_id);
  return (link && getVisible(app.db, user_id, 'task', link.task_id)?.id) ?? null;
}

/** Takes note of the state of an issue. When it was closed, its task is completed. */
export function issueState(app: AppContext, user_id: ID, issue_id: string, closed: boolean): void {
  const link = app.db.get<{ task_id: ID; closed: number }>('SELECT task_id, closed FROM github_link WHERE user_id = ? AND issue_id = ?', user_id, issue_id);
  if (!link || Boolean(link.closed) === closed) return;
  const record = () => void app.db.run('UPDATE github_link SET closed = ? WHERE user_id = ? AND issue_id = ?', Number(closed), user_id, issue_id);
  const task = closed ? app.store.get('task', link.task_id) : undefined;
  if (!task || task.checked) return record();
  try {
    app.run(user_id, 'server', [{ uuid: randomUUID(), type: 'task_complete', args: { id: task.id, forever: true } }], record);
  } catch (error) {
    // Refused by the engine, for example because the user left the project. It would be refused again, so that is the end of it.
    if (statusOf((error as { code?: string }).code) === undefined) throw error;
    app.log.info(`Task ${task.id} of a closed issue cannot be completed: ${(error as Error).message}`);
    record();
  }
}

/** The known states, to be taken before asking GitHub. */
export const linkStates = (app: AppContext, user_id: ID) =>
  new Map(app.db.all<{ issue_id: string; closed: number }>('SELECT issue_id, closed FROM github_link WHERE user_id = ?', user_id).map((l) => [l.issue_id, l.closed]));

/** For answers of GitHub. If the link has changed since `before`, whoever did that knew better than this late answer. */
export function sawState(app: AppContext, user_id: ID, before: Map<string, number>, issue_id: string, closed: boolean): void {
  const same = app.db.get('SELECT 1 FROM github_link WHERE user_id = ? AND issue_id = ? AND closed = ?', user_id, issue_id, before.get(issue_id) ?? null);
  if (same) issueState(app, user_id, issue_id, closed);
}

export function taskRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  api.post<ItemParams>('/github/items/:owner/:repo/:number/task', { config: { session: true }, schema: { body: { ...body({}, { project_id: str(300, 1) }).body, type: ['object', 'null'] } } }, async (req, reply) => {
    const item = itemOf(req);
    const user_id = req.user.id;
    const { project_id } = (req.body ?? {}) as { project_id?: ID };
    const issue = await readIssue(await connect(app, user_id), item);
    // No await from here on, so two requests cannot both find nothing.
    const existing = linkedTask(app, user_id, issue.id);
    if (existing) return { task_id: existing };
    const account = app.db.get<{ account_id: number }>('SELECT account_id FROM github_account WHERE user_id = ?', user_id);
    if (!account) throw new ApiError('conflict', 'The connection to GitHub was changed in the meantime');
    // "* " at the beginning would make a task that cannot be completed.
    const title = issue.title.trim().replace(/^(?:\*\s+)+/, '') || `${issue.repo}#${issue.number}`;
    const id = randomUUID();
    const content = title.length > LIMITS.task_content ? `${title.slice(0, LIMITS.task_content - 1)}…` : title;
    app.run(user_id, 'server', [{ uuid: randomUUID(), type: 'task_add', args: { id, content, description: issue.url, ...(project_id && { project_id }) } }], () =>
      app.db.run('INSERT OR REPLACE INTO github_link (user_id, issue_id, account_id, repo, number, task_id, closed) VALUES (?, ?, ?, ?, ?, ?, ?)',
        user_id, issue.id, account.account_id, issue.repo, issue.number, id, Number(issue.closed)));
    return reply.code(201).send({ task_id: id });
  });
}

/** Asks GitHub about the linked issues of everybody who is connected. */
export async function poll(app: AppContext, signal = new AbortController().signal): Promise<void> {
  const users = app.db.all<{ user_id: ID; account_id: number }>('SELECT a.user_id, a.account_id FROM github_account a JOIN user u ON u.id = a.user_id WHERE a.broken = 0 AND u.is_disabled = 0 AND u.is_deleted = 0');
  for (const { user_id, account_id } of users) {
    if (signal.aborted) return;
    // A finished task of a closed issue has nothing left to happen.
    const links = app.db.all<{ issue_id: string }>(
      `SELECT l.issue_id FROM github_link l JOIN entity e ON e.type = 'task' AND e.id = l.task_id AND e.deleted = 0 WHERE l.user_id = ? AND l.account_id = ? AND (l.closed = 0 OR e.checked = 0)`, user_id, account_id);
    try {
      for (let i = 0; i < links.length; i += BATCH) {
        const batch = links.slice(i, i + BATCH);
        const before = linkStates(app, user_id);
        const { nodes } = await graphql<{ nodes: ({ closed?: boolean } | null)[] }>(await connect(app, user_id, signal), ISSUE_STATES, { ids: batch.map((l) => l.issue_id) }, true);
        batch.forEach(({ issue_id }, n) => {
          const now = nodes[n]?.closed; // nothing for issues that were deleted or that the user no longer sees
          if (now !== undefined) sawState(app, user_id, before, issue_id, now);
        });
      }
    } catch (error) {
      if (signal.aborted) return;
      if (!(error instanceof ApiError)) app.log.error(error, 'Linked issues cannot be checked'); // the client has logged the others
    }
  }
}

export function startPolling(app: AppContext): () => Promise<void> {
  const abort = new AbortController();
  let running: Promise<void> | undefined;
  const timer = setInterval(() => {
    running ??= poll(app, abort.signal).catch((error) => app.log.error(error, 'Background job failed')).finally(() => { running = undefined; });
  }, INTERVAL).unref();
  return async () => {
    clearInterval(timer);
    abort.abort();
    await running;
  };
}
