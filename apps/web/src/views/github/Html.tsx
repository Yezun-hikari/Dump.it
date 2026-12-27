import { Fragment, useMemo, useState, type ElementType, type MouseEvent, type ReactNode } from 'react';
import { t } from '../../i18n/index.ts';
import { Icon, Link } from '../../ui/index.ts';
import type { IconName } from '../../ui/icons.ts';
import { safeUrl } from '../../ui/Markdown.tsx';

/** These disappear with their content. Every other tag that is not in TAGS is replaced by its content. */
const DROP = 'script,style,template,noscript,noembed,noframes,iframe,object,embed,applet,svg,math,canvas,audio,dialog,title,colgroup,button,select,textarea,datalist,.sr-only,.email-hidden-toggle';
const TAGS = new Map<string, ElementType>([
  ...'p div br hr ul ol li dl dt dd blockquote pre code samp kbd var strong b em i del s ins sub sup small mark q cite abbr details summary caption thead tbody tfoot tr td th span'.split(' ').map((x) => [x, x] as [string, ElementType]),
  // The page around has its own headings, so these start lower.
  ['h1', 'h3'], ['h2', 'h4'], ['h3', 'h5'], ['h4', 'h6'], ['h5', 'h6'], ['h6', 'h6'],
  ['section', 'div'], ['figure', 'div'], ['figcaption', 'div'], ['tt', 'code'], ['strike', 's'],
]);
const ALERTS = new Map<string, IconName>([['note', 'info'], ['tip', 'lightbulb'], ['important', 'comment'], ['warning', 'warning'], ['caution', 'issue_skipped']]);
/** Classes of GitHub and what they become here, no other class is taken over except the ones of the highlighting. */
const CLASSES = new Map([
  ...[...ALERTS.keys()].map((x) => [`markdown-alert-${x}`, `gh-alert gh-alert-${x}`] as const),
  ['markdown-alert-title', 'gh-alert-title'], ['task-list-item', 'gh-task'], ['footnotes', 'gh-footnotes'], ['email-fragment', 'gh-email'], ['email-quoted-reply', 'gh-email'],
  ['Box', 'gh-box'], ['blob-num', 'gh-num'], ['blob-code', 'gh-line'], // lines of a file that a link points to
]);
const MAX_DEPTH = 100;

interface Place { base?: string; anchors: Set<string>; inLink: boolean; depth: number }

/** GitHub signs the addresses of uploads for five minutes, but the text can be open for longer. This is the permanent one. */
const UPLOAD = /^https:\/\/private-user-images\.githubusercontent\.com\/\d+\/\d+-([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\.\w+\?.*$/;
const lasting = (url: string) => url.replace(UPLOAD, 'https://github.com/user-attachments/assets/$1');
/** Only GitHub, which hides the reader from other hosts. The header of the server allows the same ones, but the apps are less strict. */
const PICTURE = /^https:\/\/(github\.com|[\w-]+\.githubusercontent\.com|github\.githubassets\.com)\//;
function address(url: string | null, base?: string): string | null {
  const full = url && URL.canParse(url, base) ? safeUrl(new URL(url, base).href) : null;
  return full?.startsWith('tel:') ? null : full;
}
const anchorOf = (el: Element) => /^user-content-(.+)$/.exec(el.id || el.getAttribute('name') || '')?.[1];
/** Within the same text, because comments can have the same anchors. The address stays, it belongs to the router. */
function jump(e: MouseEvent<HTMLElement>, anchor: string) {
  const target = [...e.currentTarget.closest('.gh-html')!.querySelectorAll<HTMLElement>('[data-anchor]')].find((x) => x.dataset.anchor === anchor);
  if (!target) return;
  for (let d = target.closest('details'); d; d = d.parentElement!.closest('details')) d.open = true;
  target.tabIndex = -1;
  target.focus();
}
const oneOf = (el: Element, name: string, values: RegExp) => { const v = el.getAttribute(name)?.toLowerCase(); return v && values.test(v) ? v : undefined; };
const number = (el: Element, name: string, max = 1e9) => { const v = oneOf(el, name, /^-?\d{1,9}$/); return v ? Math.min(Number(v), max) : undefined; };

function nodes(parent: Element, place: Place): ReactNode[] {
  if (place.depth > MAX_DEPTH) return [parent.textContent];
  const layout = /^(table|thead|tbody|tfoot|tr|ul|ol|dl)$/.test(parent.localName); // React warns about spaces in tables
  return Array.from(parent.childNodes, (node, i) => {
    if (node.nodeType === 3) return layout && !node.nodeValue!.trim() ? null : node.nodeValue;
    return node.nodeType === 1 ? <Fragment key={i}>{element(node as Element, { ...place, depth: place.depth + 1 })}</Fragment> : null;
  });
}

/** Shows the text when the picture does not load, for example because its address has expired. */
function Picture({ el, src, name }: { el: Element; src: string; name: string }) {
  const [failed, setFailed] = useState(false);
  const size = (key: string) => oneOf(el, key, /^\d{1,4}%?$/);
  return failed ? name : <img src={src} alt={name} width={size('width')} height={size('height')} className={el.classList.contains('emoji') ? 'gh-emoji' : undefined} onError={() => setFailed(true)} />;
}

function element(el: Element, place: Place): ReactNode {
  const tag = el.localName;
  const anchor = anchorOf(el);
  if (tag === 'img' || tag === 'video') {
    const alt = el.getAttribute('alt')?.trim();
    const name = alt || t(tag === 'img' ? 'github.image' : 'github.video');
    const src = address(el.getAttribute('src'), place.base);
    const shown = tag === 'img' && src && PICTURE.test(src) ? <Picture key={src} el={el} src={src} name={name} /> : name;
    return src && !place.inLink && !el.classList.contains('emoji') ? <Link url={lasting(src)}>{shown}</Link> : shown;
  }
  if (tag === 'input') return el.getAttribute('type')?.toLowerCase() === 'checkbox' ? <input type="checkbox" disabled checked={el.hasAttribute('checked')} aria-label={el.getAttribute('aria-label') ?? undefined} /> : null;
  if (tag === 'a') {
    const href = el.getAttribute('href') ?? '';
    const target = /^#(?:user-content-)?(.+)$/.exec(href)?.[1];
    const full = place.inLink || href.startsWith('#') ? null : address(href, place.base);
    const url = full && lasting(full);
    const jumps = !place.inLink && !!target && place.anchors.has(target);
    const inner = nodes(el, { ...place, inLink: place.inLink || !!url || jumps });
    const link = url ? <Link url={url}>{inner}</Link>
      : jumps ? <button type="button" className="gh-jump" aria-label={el.getAttribute('aria-label') ?? undefined} onClick={(e) => jump(e, target)}>{inner}</button> : inner;
    return anchor ? <span data-anchor={anchor}>{link}</span> : link;
  }
  const dir = oneOf(el, 'dir', /^(auto|ltr|rtl)$/);
  if (tag === 'table') return <div className="gh-table" role="group" aria-label={t('github.table')} tabIndex={0}><table data-anchor={anchor} dir={dir}>{nodes(el, place)}</table></div>;

  const Tag = el.classList.contains('email-quoted-reply') ? 'blockquote' : TAGS.get(tag);
  const align = oneOf(el, 'align', /^(left|center|right)$/);
  const className = [
    /^h[1-6]$/.test(tag) && `gh-${tag}`, align && `gh-${align}`,
    ...Array.from(el.classList, (c) => CLASSES.get(c) ?? (/^pl-[a-z0-9]+$/.test(c) && c)),
  ].filter(Boolean).join(' ') || undefined;
  if (!Tag || (tag === 'span' && !className && !anchor)) return nodes(el, place);
  if (tag === 'br' || tag === 'hr') return <Tag />;
  const alert = className === 'gh-alert-title' && [...ALERTS].find(([kind]) => el.parentElement!.classList.contains(`markdown-alert-${kind}`));
  return (
    <Tag className={className} data-anchor={anchor} dir={dir}
      {...(tag === 'td' || tag === 'th' ? { colSpan: number(el, 'colspan', 100), rowSpan: number(el, 'rowspan', 1000) }
        : tag === 'ol' ? { start: number(el, 'start'), reversed: el.hasAttribute('reversed') }
          : tag === 'li' ? { value: number(el, 'value') }
            : tag === 'details' ? { open: el.hasAttribute('open') }
              : tag === 'abbr' && { title: el.getAttribute('title') ?? undefined })}>
      {alert && <Icon name={alert[1]} size={16} />}
      {className === 'gh-num' ? number(el, 'data-line-number') : nodes(el, place)}
    </Tag>
  );
}

/** Shows a text that GitHub rendered. Anyone can write one, so React nodes are built from what is allowed and nothing is inserted as HTML. */
export function Html({ html, base }: { html: string; base?: string }) {
  const content = useMemo(() => {
    const { body } = new DOMParser().parseFromString(`<!DOCTYPE html>${html}`, 'text/html'); // inert: runs and loads nothing
    for (const el of body.querySelectorAll(DROP)) el.remove();
    if (!body.textContent.trim() && !body.querySelector('img,video,input,hr')) return null;
    const anchors = new Set(Array.from(body.querySelectorAll('[id],[name]'), anchorOf).filter((x) => x !== undefined));
    return nodes(body, { base, anchors, inLink: false, depth: 0 });
  }, [html, base]);
  return content ? <div className="gh-html">{content}</div> : <p className="hint">{t('github.no_text')}</p>;
}
