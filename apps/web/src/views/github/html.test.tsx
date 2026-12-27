import { JSDOM } from 'jsdom';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('location', { origin: 'https://todo.example.org' });
vi.stubGlobal('DOMParser', new JSDOM().window.DOMParser);
const { Html } = await import('./Html.tsx');
const BASE = 'https://github.com/o/r/issues/7';
const raw = (html: string, base?: string) => renderToStaticMarkup(<Html html={html} base={base} />).replace(/^(<link rel="preload"[^>]*>)+/, ''); // hints for a server that renders
/** Without the parts that every link has, and without the container. */
const show = (html: string, base: string | undefined = BASE) => raw(html, base).replace(/<span class="sr-only">.*?<\/span>/g, '').replaceAll(' target="_blank" rel="noopener noreferrer"', '').replace(/^<div class="gh-html">|<\/div>$/g, '');
const NO_TEXT = '<p class="hint">No description</p>';

describe('looks like GitHub', () => {
  it.each([
    ['<h1 dir="auto">A</h1><h2>B</h2><h6>C</h6>', '<h3 class="gh-h1" dir="auto">A</h3><h4 class="gh-h2">B</h4><h6 class="gh-h6">C</h6>'],
    ['<p>a<br>\nb <em>c</em> <del>d</del> H<sub>2</sub>O <kbd>K</kbd> <tt>t</tt></p><hr>', '<p>a<br/>\nb <em>c</em> <del>d</del> H<sub>2</sub>O <kbd>K</kbd> <code>t</code></p><hr/>'],
    ['<ol start="3" reversed>\n<li value="9">a</li>\n</ol>', '<ol start="3" reversed=""><li value="9">a</li></ol>'],
    ['<ul class="contains-task-list">\n<li class="task-list-item"><input type="checkbox" id="" class="x" aria-label="Completed task" checked=""> a</li>\n</ul>', '<ul><li class="gh-task"><input type="checkbox" disabled="" aria-label="Completed task" checked=""/> a</li></ul>'],
    ['<details open><summary>S</summary><p>x</p></details>', '<details open=""><summary>S</summary><p>x</p></details>'],
    ['<pre class="notranslate"><span class="pl-k evil">a</span>\n  <span class="PL-x">b</span></pre>', '<pre><span class="pl-k">a</span>\n  b</pre>'],
    ['<p align="center">a</p><div align="right">b</div><p align="x">c</p>', '<p class="gh-center">a</p><div class="gh-right">b</div><p>c</p>'],
    ['<p><g-emoji alias="x">⚠️</g-emoji> <img class="emoji" alt=":octocat:" src="https://x.org/a.png"> <math-renderer style="x">$x^2$</math-renderer></p>', '<p>⚠️ :octocat: $x^2$</p>'],
    ['<h2 class="sr-only">Footnotes</h2><p>a</p>', '<p>a</p>'],
    ['<code>#ff0000<span class="ml-1" style="background:red"></span></code>', '<code>#ff0000</code>'],
    ['&lt;script&gt; &amp;lt;', '&lt;script&gt; &amp;lt;'],
    ['<!-- hint -->a', 'a'],
  ])('%s', (from, to) => expect(show(from)).toBe(to));

  it('tables scroll in their own container', () => {
    expect(show('<markdown-accessiblity-table><table role="table">\n<thead>\n<tr>\n<th align="right">A</th>\n</tr>\n</thead>\n<tbody>\n<tr>\n<td colspan="2" rowspan="99999">a | b</td>\n</tr>\n</tbody>\n</table></markdown-accessiblity-table>'))
      .toBe('<div class="gh-table" role="group" aria-label="Table" tabindex="0"><table><thead><tr><th class="gh-right">A</th></tr></thead><tbody><tr><td colSpan="2" rowSpan="1000">a | b</td></tr></tbody></table></div>');
  });
  it('uploads get their permanent address', () => {
    const signed = 'https://private-user-images.githubusercontent.com/1/2-01234567-89ab-cdef-0123-456789abcdef.png?jwt=x';
    const html = show(`<a href="${signed}"><img src="${signed}" alt="A"></a><video src="${signed}"></video>`);
    expect(html.match(/href="[^"]*"/g)).toEqual(Array(2).fill('href="https://github.com/user-attachments/assets/01234567-89ab-cdef-0123-456789abcdef"'));
  });
  it('pictures of GitHub are shown, others are links', () => {
    const src = 'https://camo.githubusercontent.com/a/b';
    expect(show(`<img src="${src}" alt="A" width="50%" height="9" style="x" onerror="evil()" srcset="https://x.org/a.png">`)).toBe(`<a href="${src}"><img src="${src}" alt="A" width="50%" height="9"/></a>`);
    expect(show(`<a href="https://x.org"><img src="${src}" width="1e9"></a>`)).toBe(`<a href="https://x.org/"><img src="${src}" alt="Image"/></a>`);
    expect(show('<img class="emoji" alt=":octocat:" src="https://github.githubassets.com/o.png" width="20">')).toBe('<img src="https://github.githubassets.com/o.png" alt=":octocat:" width="20" class="gh-emoji"/>');
    for (const url of ['https://camo.githubusercontent.com.x.org/a', 'https://x.org/github.com/a', 'https://github.com@x.org/a', 'http://github.com/a', 'https://githubusercontent.com.x.org/']) expect(show(`<img src="${url}">`), url).not.toContain('<img');
  });
  it('right-to-left tables', () => expect(show('<table dir="rtl"><tr><td>a</td></tr></table>')).toContain('<table dir="rtl">'));
  it('alerts', () => {
    for (const kind of ['note', 'tip', 'important', 'warning', 'caution']) {
      const html = show(`<div class="markdown-alert markdown-alert-${kind}"><p class="markdown-alert-title"><svg><path d="M0"></path></svg>Title</p><p>x</p></div>`);
      expect(html).toMatch(new RegExp(`^<div class="gh-alert gh-alert-${kind}"><p class="gh-alert-title"><svg class="icon .*</svg>Title</p><p>x</p></div>$`));
    }
  });
  it('mermaid shows its source', () => {
    expect(show('<section class="x"><div data-plain="g"><pre lang="mermaid">graph TD</pre></div><span class="l"><span><svg></svg><span class="sr-only">Loading</span></span></span></section>')).toBe('<div><div><pre>graph TD</pre></div></div>');
  });
  it('lines of a file', () => {
    expect(show('<div class="Box my-2"><table class="highlight"><tbody><tr><td id="L5" class="blob-num" data-line-number="5"></td><td class="blob-code"> x </td></tr></tbody></table></div>')).toContain('<td class="gh-num">5</td><td class="gh-line"> x </td>');
  });
  it('links', () => {
    expect(show('<a class="issue-link" id="x" href="https://github.com/o/r/issues/1">#1</a>')).toBe('<a href="https://github.com/o/r/issues/1">#1</a>');
    expect(show('<a href="mailto:me@x.org">m</a>')).toBe('<a href="mailto:me@x.org">m</a>');
    expect(show('<a href="README.md">a</a><a href="/x/y">b</a>')).toBe('<a href="https://github.com/o/r/issues/README.md">a</a><a href="https://github.com/x/y">b</a>');
    expect(raw('<a href="README.md">a</a><a href="/x/y">b</a><a href="">c</a>')).toBe('<div class="gh-html">abc</div>');
  });
  it('pictures and videos become links, but never within a link', () => {
    expect(show('<img src="https://x.org/a.png" alt="A">')).toBe('<a href="https://x.org/a.png">A</a>');
    expect(show('<a href="https://x.org"><img src="https://x.org/a.png" alt=""></a>')).toBe('<a href="https://x.org/">Image</a>');
    expect(show('<img alt="A"><img src="data:image/png,x">')).toBe('AImage');
    expect(show('<video src="https://x.org/a.mp4" controls>no video</video>')).toBe('<a href="https://x.org/a.mp4">Video</a>');
    expect(show('<a href="https://x.org">a<table><tr><td><a href="https://y.org">b</a></td></tr></table></a>').match(/<a /g)).toHaveLength(1);
  });
  it('footnotes jump within the text', () => {
    const html = show('<sup><a href="#user-content-fn-1" id="user-content-fnref-1">1</a></sup><section class="footnotes"><ol><li id="user-content-fn-1">note <a href="#user-content-fnref-1" aria-label="Back">↩</a></li></ol></section>');
    expect(html).toBe('<sup><span data-anchor="fnref-1"><button type="button" class="gh-jump">1</button></span></sup><div class="gh-footnotes"><ol><li data-anchor="fn-1">note <button type="button" class="gh-jump" aria-label="Back">↩</button></li></ol></div>');
    expect(show('<a href="#nowhere">x</a>')).toBe('x');
  });
  it('empty texts', () => {
    for (const html of ['', ' \n', '<p></p>', '<!-- x -->', '<script>x</script>']) expect(raw(html)).toBe(NO_TEXT);
    expect(show('<img src="https://x.org/a.png">')).toContain('Image');
  });
});

describe('hostile HTML', () => {
  it.each([
    '<script>evil()</script>', '<style>evil{}</style>', '<template><p>evil</p></template>', '<noscript><p title="</noscript><img src=x onerror=evil()>"></noscript>',
    '<iframe srcdoc="evil"></iframe>', '<object data="evil"><p>evil</p></object>', '<embed src="evil">', '<svg onload="evil()"><style><img src=x onerror=evil()></style><a href="javascript:evil()"><text>x</text></a></svg>',
    '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=evil()&gt;"></table></mtext></math>', '<button formaction="javascript:evil()">evil</button>', '<select><option>evil</select>', '<textarea>evil</textarea>',
    '<input value="evil">', '<input type="image" src="evil">', '<link rel="stylesheet" href="evil">', '<meta http-equiv="refresh" content="0;url=evil">', '<base href="https://evil.org/">', '<body onload="evil()" class="evil">', '<title>evil</title>',
  ])('%s disappears', (html) => expect(show(`<p>a</p>${html}`)).not.toMatch(/evil|onerror/));

  it.each(['javascript:alert(1)', ' javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java&#9;script:alert(1)', 'java&#10;script:alert(1)', '&#x6A;avascript&colon;alert(1)', '&#1;javascript:alert(1)', 'data:text/html,x', 'vbscript:x', 'blob:https://x.org/1', 'file:///c:/x', 'tel:1', 'https://', 'javascript://x.org/%0aalert(1)'])('no link to %s', (url) => {
    expect(show(`<a href="${url}">a</a><img src="${url}" alt="b"><video src="${url}"></video>`)).toBe('abVideo');
  });
  it('takes over no attributes', () => {
    expect(show('<form action="https://evil.org"><p style="position:fixed" class="sidebar gh-alert" id="root" onclick="evil()" data-anchor="x" title="t" tabindex="1">a</p></form>')).toBe('<p>a</p>');
    expect(show('<abbr title="&quot; onclick=&quot;x">a</abbr><td onclick="x">b')).toBe('<abbr title="&quot; onclick=&quot;x">a</abbr>b');
    expect(show('<constructor>a</constructor><__proto__>b</__proto__><x-y onclick="z">c</x-y>')).not.toMatch(/<(constructor|x-y)/);
  });
  it('survives deep nesting and keeps the text', () => {
    // Deeper takes minutes, because the parser of jsdom needs quadratic time. Browsers stop at 512 levels themselves.
    for (const tag of ['div', 'x-y']) {
      const html = raw(`${`<${tag}>`.repeat(5000)}deep<script>evil()</script>`);
      expect(html).toContain('deep');
      expect(html).not.toContain('evil');
      expect(html.length).toBeLessThan(2000);
    }
  });
  it('stays fast with a large text', () => {
    const start = performance.now();
    for (const s of ['<p>a <b>b</b></p>', '<a href="#user-content-a" id="user-content-a">x</a>', '<img src=x>', '<br>', '<a href=x>']) raw(s.repeat(Math.ceil(200_000 / s.length)), BASE);
    expect(performance.now() - start).toBeLessThan(15_000);
  });
});
