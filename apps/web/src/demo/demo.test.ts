import { describe, expect, it } from 'vitest';
import { nowContext, runFilter, type GithubComment, type GithubComments, type GithubDetail, type GithubItems, type GithubReactions, type GithubStatus, type GithubUnread, type SyncResponse } from '@dumpit/shared';
import { DemoServer } from './server.ts';

describe.each(['en', 'de'] as const)('demo in %s', (lang) => {
  const server = new DemoServer(lang, 'Europe/Berlin');
  const call = async <T>(method: string, path: string, body?: unknown) => {
    const res = await server.fetch(`/api/v1${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, data: (await res.json()) as T };
  };

  it('fills every page', async () => {
    const { data } = await call<SyncResponse>('POST', '/sync', { sync_token: '*' });
    const today = nowContext(new Date().toISOString(), server.store.get('user_settings', server.me)!);
    const env = { store: server.store, user_id: server.me, users: server.users, ctx: today };
    for (const f of server.store.list('filter', {})) expect(runFilter(f.query, f.lang, server.store.list('task', {}), env).flatMap((l) => l.tasks).length, f.name).toBeGreaterThan(0);
    expect(data.changes.filter((c) => c.type === 'project')).toHaveLength(5);
    const { data: p } = await call<{ completed_total: number; daily: { bars: { total: number }[] } }>('GET', '/productivity');
    expect(p.completed_total).toBeGreaterThan(80);
    expect(p.daily.bars.slice(0, 6).every((b) => b.total > 0)).toBe(true);
    expect((await call<{ results: unknown[] }>('GET', '/activity?preset=all')).data.results.length).toBeGreaterThan(100);
  });

  it('answers a change with only this change, and refuses invalid ones', async () => {
    const { data: { sync_token } } = await call<SyncResponse>('POST', '/sync', { sync_token: '*' });
    const { data } = await call<SyncResponse>('POST', '/sync', { sync_token, commands: [
      { uuid: 'test-0001', type: 'task_complete', args: { id: 'inbox-1' } }, { uuid: 'test-0002', type: 'task_complete', args: { id: 'nothing' } },
    ] });
    expect(data.results).toMatchObject({ 'test-0001': { ok: true }, 'test-0002': { ok: false, code: 'not_found' } });
    expect(data.changes.find((c) => c.id === 'inbox-1')?.data).toMatchObject({ checked: true });
    expect(data.changes.some((c) => c.id === 'inbox-2')).toBe(false);
  });

  it('uses a template, and says when something needs a real server', async () => {
    const { data } = await call<{ projects: { project_id: string; tasks: number }[] }>('POST', '/templates/use', { gallery_id: 'moving', lang });
    expect(server.store.list('task', { project_id: data.projects[0]!.project_id })).toHaveLength(data.projects[0]!.tasks);
    expect(await call('POST', '/projects/website/invite', {})).toMatchObject({ status: 501, data: { error: { code: 'demo' } } });
  });
});

describe.each(['en', 'de'] as const)('GitHub in the demo in %s', (lang) => {
  const server = new DemoServer(lang, 'Europe/Berlin');
  const call = async <T>(method: string, path: string, body?: unknown) => {
    const res = await server.fetch(`/api/v1/github${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: res.status, data: (res.status === 204 ? undefined : await res.json()) as T };
  };
  const list = async (query: string) => (await call<GithubItems>('GET', `/items?${query}`)).data.items;
  const item = '/items/example-bakery/website/42';

  it('fills every list and finds words', async () => {
    for (const filter of ['assigned', 'mentioned', 'created', 'pulls']) for (const state of ['open', 'closed']) {
      if (filter === 'mentioned' && state === 'closed') continue;
      expect((await list(`filter=${filter}&state=${state}`)).length, `${filter} ${state}`).toBeGreaterThan(0);
    }
    expect((await list('filter=repo&repo=example-bakery/website&type=pr')).every((x) => x.is_pr)).toBe(true);
    expect(await list('filter=created&q=no-such-word')).toEqual([]);
    expect((await call('GET', '/items?filter=repo&repo=nobody/nothing')).status).toBe(404);
  });

  it('answers, changes and deletes comments, reacts, loads older ones', async () => {
    const { data } = await call<GithubDetail>('GET', item);
    const older = await call<GithubComments>('GET', `${item}/comments?cursor=${data.older_cursor}`);
    expect(older.data.comments.length + data.comments.length).toBe(data.comment_count);
    const { data: made } = await call<GithubComment>('POST', '/comments', { subject_id: data.id, body: 'Hi' });
    expect((await call<GithubComment>('PATCH', `/comments/${made.id}`, { body: 'Ho' })).data).toMatchObject({ body: 'Ho', is_edited: true });
    expect((await call('DELETE', `/comments/${made.id}`)).status).toBe(204);
    expect((await call('PATCH', `/comments/${data.comments[0]!.id}`, { body: 'x' })).status).toBe(403);
    const react = (on: boolean) => call<{ reactions: GithubReactions[] }>('POST', '/reactions', { subject_id: data.id, content: 'HEART', on });
    expect((await react(true)).data.reactions).toContainEqual({ content: 'HEART', count: 1, mine: true });
    expect((await react(false)).data.reactions.some((r) => r.content === 'HEART')).toBe(false);
  });

  it('renders texts like GitHub', async () => {
    const preview = async (text: string) => (await call<{ html: string }>('POST', '/preview', { text })).data.html;
    expect(await preview('| a | b |\n|---|:-:|\n| **c** | |')).toBe('<table><thead><tr><th>a</th><th>b</th></tr></thead><tbody><tr><td><strong>c</strong></td><td></td></tr></tbody></table>');
    expect(await preview('### T\n\n- [x] a\n- [ ] b\n\n```\n<b>\n\n|\n```')).toBe('<h3>T</h3>\n<ul><li class="task-list-item"><input type="checkbox" checked> a</li><li class="task-list-item"><input type="checkbox"> b</li></ul>\n<pre><code>&lt;b&gt;\n\n|</code></pre>');
    expect(await preview('<!-- x -->\n## a\n\nb\nc')).toBe('<h2>a</h2>\n<p>b<br>c</p>');
    const { data } = await call<GithubDetail>('GET', item);
    expect(data.body_html).toMatch(/<details>.*<pre>.*&lt;br&gt;.*<\/details>/s);
    expect(data.comments[0]!.body_html).toMatch(/^<p>/);
  });

  it('completes the linked task when the issue is closed, but does not reopen it', async () => {
    const { data: { task_id } } = await call<{ task_id: string }>('POST', `${item}/task`);
    expect((await call<{ task_id: string }>('POST', `${item}/task`)).data.task_id).toBe(task_id);
    const closed = await call<GithubDetail>('PATCH', item, { state: 'closed', state_reason: 'not_planned', add_labels: ['documentation'], remove_labels: ['bug'] });
    expect(closed.data).toMatchObject({ state: 'closed', state_reason: 'not_planned', task_id, can: { close: false, reopen: true } });
    expect(closed.data.labels.map((l) => l.name)).not.toContain('bug');
    expect(server.store.get('task', task_id)?.checked).toBe(true);
    await call('PATCH', item, { state: 'open' });
    expect(server.store.get('task', task_id)?.checked).toBe(true);
  });

  it('creates issues, counts unread ones and connects again', async () => {
    const { data: made } = await call<{ repo: string; number: number }>('POST', '/items', { repo: 'example-bakery/website', title: 'New', labels: ['bug'] });
    expect((await list('filter=created'))[0]).toMatchObject({ number: made.number, labels: [{ name: 'bug' }] });
    const { data: before } = await call<GithubUnread>('GET', '/unread');
    await call('POST', `/unread/${before.items[0]!.thread_id}/read`);
    expect((await call<GithubUnread>('GET', '/unread')).data.count).toBe(before.count - 1);
    expect((await call<GithubStatus>('PUT', '/repos', { repos: ['example-bakery/orders'] })).data.repos).toEqual(['example-bakery/orders']);
    await call('DELETE', '');
    expect(await call('GET', '/unread')).toMatchObject({ status: 409, data: { error: { code: 'github_not_connected' } } });
    expect((await call<GithubStatus>('POST', '/token', { token: 'x' })).data).toMatchObject({ connected: true, method: 'token' });
  });
});
