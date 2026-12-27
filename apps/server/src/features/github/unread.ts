import type { FastifyInstance } from 'fastify';
import type { GithubUnread, GithubUnreadItem } from '@dumpit/shared';
import { ApiError, invalid } from '../../errors.ts';
import { connect, stateOf } from './account.ts';
import { type Hub, pages, rest } from './client.ts';

const KEEP = 60_000;
interface Thread { id: string; reason: string; updated_at: string; repository: { full_name: string }; subject: { type: string; title: string; url: string | null } }

async function fetchUnread(hub: Hub): Promise<GithubUnread> {
  try {
    const { rows, more } = await pages<Thread>(hub, 'notifications?all=false', 50, 2);
    const items = rows.flatMap(({ id, reason, updated_at, repository, subject }): GithubUnreadItem[] => {
      const number = Number(/\/(?:issues|pulls)\/(\d+)$/.exec(subject.url ?? '')?.[1]);
      if (!number || !['Issue', 'PullRequest'].includes(subject.type)) return [];
      return [{ thread_id: id, repo: repository.full_name, number, title: subject.title, is_pr: subject.type === 'PullRequest', reason, updated_at }];
    });
    return { supported: true, count: items.length, has_more: more, items };
  } catch (error) {
    // Fine-grained tokens cannot read notifications.
    if (error instanceof ApiError && (error.code === 'github_forbidden' || error.code === 'not_found')) return { supported: false, count: 0, has_more: false, items: [] };
    throw error;
  }
}

export function unreadRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const session = { config: { session: true } };

  api.get('/github/unread', session, async (req) => {
    const hub = await connect(app, req.user.id);
    const state = stateOf(app, req.user.id);
    // Errors are kept as well, otherwise every client would ask again although the limit is used up.
    if (!state.unread || state.unread.at <= Date.now() - KEEP) {
      const entry: NonNullable<typeof state.unread> = { at: Date.now(), answer: fetchUnread(hub).then((u) => { if (!u.supported) entry.at += 60 * KEEP; return u; }) };
      state.unread = entry;
    }
    return state.unread.answer;
  });

  api.post<{ Params: { thread_id: string } }>('/github/unread/:thread_id/read', session, async (req, reply) => {
    const { thread_id } = req.params;
    if (!/^\d{1,30}$/.test(thread_id)) throw invalid('This is not the id of a notification');
    const hub = await connect(app, req.user.id);
    await rest(hub, 'PATCH', `notifications/threads/${thread_id}`);
    const { unread } = stateOf(app, req.user.id);
    if (unread) {
      unread.answer = unread.answer.then((u) => {
        const items = u.items.filter((item) => item.thread_id !== thread_id);
        return { ...u, items, count: items.length };
      });
      unread.answer.catch(() => {}); // whoever asks gets the error, but perhaps nobody does
    }
    return reply.code(204).send();
  });
}
