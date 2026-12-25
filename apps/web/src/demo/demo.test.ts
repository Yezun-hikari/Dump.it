import { describe, expect, it } from 'vitest';
import { nowContext, runFilter, type SyncResponse } from '@dumpit/shared';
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
