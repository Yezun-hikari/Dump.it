import { describe, expect, it, vi } from 'vitest';
import { normalizeServerUrl } from './api.ts';
import { hashRouteOf, parseDeepLink, parseRoute, routePath, viewPath } from './router.ts';
import { eventKeys, register, runShortcut, SHORTCUTS } from './shortcuts.ts';

describe('server address', () => {
  it.each([
    ['todo.example.org', 'https://todo.example.org'], ['http://192.168.1.5:8080/', 'http://192.168.1.5:8080'],
    ['localhost:8080', 'http://localhost:8080'], ['192.168.1.5:8080', 'http://192.168.1.5:8080'], ['nas:8080', 'http://nas:8080'], ['nas.local/todo', 'http://nas.local/todo'], ['10.example.org', 'https://10.example.org'], ['home.example.org', 'https://home.example.org'],
    [' https://example.org/todo/ ', 'https://example.org/todo'], ['ftp://example.org', null], ['javascript:alert(1)', null], ['', null],
  ])('%s', (input, expected) => expect(normalizeServerUrl(input)).toBe(expected));
});

describe('routes', () => {
  it('survives special characters', () => {
    expect(parseRoute(viewPath('label:a/b ü%?'))).toEqual({ name: 'label', id: 'a/b ü%?', query: {} });
    expect(parseRoute(routePath('today', '', { task: 'x&y', settings: undefined }))).toEqual({ name: 'today', id: '', query: { task: 'x&y' } });
  });
  it('handles home, tasks and nonsense', () => {
    expect(parseRoute('/').name).toBe('home');
    expect(parseRoute('/task/1')).toEqual({ name: 'home', id: '', query: { task: '1' } });
    for (const p of ['/nope', '/project', '/__proto__']) expect(parseRoute(p).name).toBe('not-found');
  });
  it('converts links of the server', () => {
    const link = hashRouteOf({ pathname: '/invite/42', search: '', hash: '#s3+/cret' })!;
    expect(parseRoute(link.slice(2))).toEqual({ name: 'invite', id: '42', query: { token: 's3+/cret' } });
    expect(hashRouteOf({ pathname: '/', search: '', hash: '#/today' })).toBeNull();
  });
  it('deep links', () => {
    expect(parseDeepLink('dumpit://today')).toEqual({ path: '/today' });
    expect(parseDeepLink('dumpit://task?id=1')).toEqual({ path: '/task/1' });
    expect(parseDeepLink('dumpit://label?name=a%20b')).toEqual({ path: '/label/a%20b' });
    expect(parseDeepLink('dumpit://addtask?content=Milk&priority=1')?.quickAdd).toMatchObject({ content: 'Milk', priority: '1' });
    expect(parseDeepLink('dumpit://nope')).toBeNull();
    expect(parseDeepLink('https://example.org')).toBeNull();
  });
});

describe('shortcuts', () => {
  const press = (key: string, code: string, mods: Partial<KeyboardEvent> = {}) =>
    eventKeys({ key, code, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });
  it('works on English and German keyboards', () => {
    expect(press('/', 'Slash')).toContain('/');
    expect(press('/', 'Digit7', { shiftKey: true })).toContain('/');
    expect(press('?', 'Minus', { shiftKey: true })).toContain('?');
    expect(press('Q', 'KeyQ', { shiftKey: true })).toEqual(['shift+q']);
    expect(press('}', 'Digit0', { ctrlKey: true, altKey: true })).toContain('ctrl+alt+0');
    expect(press('π', 'KeyP', { altKey: true })).toContain('alt+p');
    expect(press('ArrowRight', 'ArrowRight', { shiftKey: true })).toEqual(['shift+arrowright']);
  });
  it('asks the newest handler first and only those of the top layer', () => {
    const e = {} as KeyboardEvent;
    const view = vi.fn();
    const task = vi.fn<() => boolean>(() => false);
    const off = [register('calendar_today', view), register('set_date', task)];
    expect(runShortcut('t', e, 0)).toBe(true);
    expect([task.mock.calls.length, view.mock.calls.length]).toEqual([1, 1]);
    task.mockReturnValue(true);
    runShortcut('t', e, 0);
    expect(view).toHaveBeenCalledTimes(1);
    expect(runShortcut('t', e, 1)).toBe(false);
    off.forEach((f) => f());
    expect(runShortcut('t', e, 0)).toBe(false);
  });
  it('has no sequence whose first key is a shortcut itself', () => {
    const all = Object.values(SHORTCUTS).flatMap((s) => [...s.keys] as string[]);
    for (const k of all) if (k.includes(' ')) expect(all).not.toContain(k.split(' ')[0]);
  });
});
