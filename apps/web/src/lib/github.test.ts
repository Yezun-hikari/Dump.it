import { describe, expect, it } from 'vitest';
import type { GithubComment, GithubDetail, GithubItem } from '@dumpit/shared';
import { mergeDetail, mergeItem, parseIssue } from '../views/github/data.ts';
import { githubDraft, githubDrafts } from './github.ts';
import { githubText } from './githubText.ts';
import { parseRoute, routePath, viewPath } from './router.ts';

const text = (s: string) => githubText(s, 'Image');

describe('texts of GitHub', () => {
  it.each([
    ['a\r\nb', 'a\nb'],
    ['<!-- hint\nof the template -->\nText', 'Text'],
    ['a <!-- never closed', 'a <!-- never closed'],
    ['`<!-- a -->` and <!-- b -->c', '`<!-- a -->` and c'],
    ['```html\n<br><!-- x -->\n![a](https://x.org/a.png)\n```\n<br>x', '```html\n<br><!-- x -->\n![a](https://x.org/a.png)\n```\n\nx'],
    ['> ```\n> <b>\n> ```\n<b>x</b>', '> ```\n> <b>\n> ```\nx'],
    ['~~~\n<b>', '~~~\n<b>'],
    ['a ` b\n\n<b>c</b> `', 'a ` b\n\nc `'],
    ['![A \\[b](https://x.org/a.png)', '![A \\[b](https://x.org/a.png)'],
    ['![](https://x.org/a_(1).png "t")', '[Image](https://x.org/a_%281%29.png)'],
    ['<img width="1" src="https://x.org/a.png?b=1&amp;c=2" alt="A [b]">', '[A  b](https://x.org/a.png?b=1&c=2)'],
    ['<IMG src=\'/local.png\' alt=Local />', 'Local'],
    ['<img data-src="https://x.org/no.png" alt="No">', 'No'],
    ['[![Build](https://x.org/b.svg)](https://x.org)', '[Build](https://x.org)'],
    ['<a href="https://x.org">y</a> <a href="javascript:alert(1)">z</a>', '[y](https://x.org) z'],
    ['1<br>2<br/>3', '1\n2\n3'],
    ['<details><summary>More</summary>\n\ntext\n</details>', 'More\n\n\ntext'],
    ['- [ ] a\n  1. [x] b\n[x] c', '- ☐ a\n  1. ☑ b\n[x] c'],
    ['\\<br> List<String> <name> a < b', '\\<br> List<String> <name> a < b'],
    ['| a | b |\n|---|---|', '| a | b |\n|---|---|'],
    ['a&nbsp;b &lt;b&gt; &quot;c&quot; &#39;d&#39; &amp; &copy;', 'a\u00a0b <b> "c" \'d\' & &copy;'],
    ['&amp;lt; &amp;amp;lt; &amp;nbsp;', '&lt; &amp;lt; &nbsp;'],
    ['&lt;br&gt; &lt;!-- a --&gt; <!-- b -->c', '<br> <!-- a --> c'],
    ['<!-- &lt; --&gt; -->a', 'a'],
    ['`&lt;` &lt;\n```\n&amp;\n```', '`&lt;` <\n```\n&amp;\n```'],
    ['&gt; a\n  &gt; b &gt; c', '\\> a\n  \\> b > c'],
    ['![a &amp; b](https://x.org/a.png?b=1&amp;c=2) [d &lt; e](https://x.org/?b=1&amp;c=2)', '[a & b](https://x.org/a.png?b=1&c=2) [d < e](https://x.org/?b=1&c=2)'],
    ['<a href="https://x.org/?a=&quot;">b &gt; c</a><img alt="&lt;d&gt;" src="/e.png">', '[b > c](https://x.org/?a=")<d>'],
    ['<a href="java&amp;script:x">y</a>', 'y'],
  ])('%j', (from, to) => expect(text(from)).toBe(to));

  it('stays fast with hostile text', () => {
    const start = performance.now();
    for (const s of ['<!--', '`', '` ', '``` ', '```\n', '~~~~\n```\n', '![', '![](', '[![](', '<img ', '<a ', '<a href="x">', '<br', '- [', '- [ ] ', ' ', '>', '\\', '\n    ', '<!-- -->', '`a\n', '![](a"', '1. ', '<p src=', '&', '&amp;', '&lt;', '\n         ']) {
      text(s.repeat(Math.ceil(65_536 / s.length)));
      text(`x${s.repeat(Math.ceil(65_536 / s.length))}!`);
    }
    text(Array.from({ length: 360 }, (_, i) => '`'.repeat(i + 1)).join(' '));
    text(`<img ${'src '.repeat(16_000)}>`);
    text(`![](${'a'.repeat(65_000)}`);
    expect(performance.now() - start).toBeLessThan(4000);
  });
});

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
