import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PROJECT_ICONS } from './icons.ts';

vi.stubGlobal('location', { origin: 'https://todo.example.org' });
const { InlineMarkdown, Markdown, safeUrl } = await import('./Markdown.tsx');
const line = (text: string) => renderToStaticMarkup(<InlineMarkdown text={text} />).replace(/<span class="sr-only">.*?<\/span>/g, '');
const block = (text: string) => renderToStaticMarkup(<Markdown text={text} />).replace(/^<div class="markdown">|<\/div>$/g, '');

describe('inline', () => {
  it.each([
    ['a **b _c_** d', 'a <strong>b <em>c</em></strong> d'],
    ['~~x~~ `**y**`', '<del>x</del> <code>**y**</code>'],
    ['2 * 3 * 4 and snake_case_name', '2 * 3 * 4 and snake_case_name'],
    ['\\*no\\*', '*no*'],
    ['* task', '* task'],
    ['***', '***'],
  ])('%s', (text, html) => expect(line(text)).toBe(html));
  it('links', () => {
    expect(line('[a *b*](https://x.org/a_(b))')).toContain('href="https://x.org/a_(b)"');
    expect(line('see https://x.org/a?b=1.')).toMatch(/href="https:\/\/x\.org\/a\?b=1".*<\/a>\.$/);
    expect(line('(www.x.org)')).toMatch(/^\(<a href="https:\/\/www\.x\.org".*\)$/);
    expect(line('me@x.org')).toContain('href="mailto:me@x.org"');
  });
  it('never creates markup or dangerous addresses', () => {
    expect(line('<img src=x onerror=alert(1)>')).toBe('&lt;img src=x onerror=alert(1)&gt;');
    for (const url of ['javascript:alert(1)', 'data:text/html,x', 'vbscript:x', ' javascript:x', '//evil.org']) {
      expect(safeUrl(url)).toBeNull();
      expect(line(`[x](${url})`)).not.toContain('<a');
    }
    expect(line('[x](https://a.org"onclick="x)')).not.toMatch(/"onclick=/);
  });
  it('stays fast with hostile text', () => {
    const start = performance.now();
    for (const s of ['[', '**', '*a', '_', '`', '~~a ', 'a@', '__a']) line(s.repeat(8000));
    expect(performance.now() - start).toBeLessThan(4000);
  });
});

describe('block', () => {
  it('lists', () => {
    expect(block('- a\n  - b\n  - c\n- d')).toBe('<ul><li><p>a</p><ul><li>b</li><li>c</li></ul></li><li>d</li></ul>');
    expect(block('3. a\n4. b')).toBe('<ol start="3"><li>a</li><li>b</li></ol>');
  });
  it('other blocks', () => {
    expect(block('# T\ntext\nmore\n\n> q\n> r\n\n---\n```js\n<b>\n```')).toBe(
      '<h3>T</h3><p>text\nmore</p><blockquote><p>q\nr</p></blockquote><hr/><pre><code>&lt;b&gt;</code></pre>');
  });
  it('survives deep nesting', () => {
    expect(() => block('>'.repeat(5000))).not.toThrow();
    expect(() => block(Array.from({ length: 200 }, (_, i) => `${' '.repeat(i * 2)}- x`).join('\n'))).not.toThrow();
  });
});

it('has an icon for every project icon name', () => expect(new Set(PROJECT_ICONS).size).toBe(49));

it('headings: closing marks are dropped, hostile spaces cost nothing', () => {
  expect(block('# Title ##')).toBe('<h3>Title</h3>');
  expect(block('## C# and F#')).toBe('<h4>C# and F</h4>');
  const started = Date.now();
  block(`# a${' '.repeat(50_000)}b`);
  expect(Date.now() - started).toBeLessThan(300);
});
