import { describe, expect, it } from 'vitest';
import type { GithubComment, GithubDetail, GithubItem } from '@dumpit/shared';
import { mergeDetail, mergeItem, parseIssue } from '../views/github/data.ts';
import { githubDraft, githubDrafts } from './github.ts';
import { parseRoute, routePath, viewPath } from './router.ts';

it('ignores the draft of an earlier version of a comment', () => {
  githubDrafts.set('a', { text: 'new', original: 'old' }).set('b', { text: 'answer' });
  expect([githubDraft('a', 'old'), githubDraft('a', 'changed elsewhere'), githubDraft('b'), githubDraft('c'), githubDraft('c', 'x')]).toEqual(['new', undefined, 'answer', undefined, undefined]);
  githubDrafts.clear();
});

it('addresses', () => {
  expect(viewPath('github:a-b/c.d')).toBe('/github/a-b%2Fc.d');
  expect(parseRoute(routePath('github', 'a-b/c.d', { issue: 'a-b/c.d/12' }))).toEqual({ name: 'github', id: 'a-b/c.d', query: { issue: 'a-b/c.d/12' } });
  expect(parseIssue('a-b/c.d/12')).toEqual({ repo: 'a-b/c.d', number: 12 });
  for (const s of ['a/b', 'a/b/0', 'a/b/1x', '../a/b/1', 'a/b/c/1', 'a/b?x/1']) expect(parseIssue(s)).toBeNull();
});

describe('merging', () => {
  const detail = (ids: number[], older_cursor: string | null) => ({ comments: ids.map((id) => ({ id: String(id) }) as GithubComment), older_cursor }) as GithubDetail;
  const ids = (d: GithubDetail) => d.comments.map((c) => Number(c.id));
  it('keeps older comments that are loaded', () => {
    const merged = mergeDetail(detail([1, 2, 3, 4], 'a'), detail([3, 4, 5], 'b'));
    expect([ids(merged), merged.older_cursor]).toEqual([[1, 2, 3, 4, 5], 'a']);
    expect(ids(mergeDetail(detail([1, 2], 'a'), detail([8, 9], 'b')))).toEqual([8, 9]);
    expect(mergeDetail(detail([3, 4], 'b'), detail([3, 4], 'c')).older_cursor).toBe('c');
    expect(ids(mergeDetail(detail([1], null), detail([], null)))).toEqual([]);
  });
  it('updates the list behind the dialog', () => {
    const item = (number: number, more: Partial<GithubItem> = {}) => ({ repo: 'a/b', number, state: 'open', is_pr: false, author: 'me', assignees: ['me'], updated_at: `2026-01-0${number}`, ...more }) as GithubItem;
    const list = [item(2), item(1)];
    const numbers = (x: GithubItem, params: Parameters<typeof mergeItem>[2]) => mergeItem(list, x, params, 'me').map((y) => y.number);
    expect(numbers(item(1, { state: 'closed' }), { filter: 'created', state: 'open' })).toEqual([2]);
    expect(numbers(item(1, { assignees: [] }), { filter: 'assigned', state: 'open' })).toEqual([2]);
    expect(numbers(item(3), { filter: 'created', state: 'open' })).toEqual([3, 2, 1]);
    expect(numbers(item(3), { filter: 'created', state: 'open', q: 'x' })).toEqual([2, 1]);
    expect(numbers(item(3), { filter: 'repo', repo: 'A/B', type: 'issue', state: 'open' })).toEqual([3, 2, 1]);
    expect(numbers(item(3), { filter: 'repo', repo: 'a/c', type: 'issue', state: 'open' })).toEqual([2, 1]);
    expect(numbers(item(3), { filter: 'mentioned', state: 'open' })).toEqual([2, 1]);
  });
});
