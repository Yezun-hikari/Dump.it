import { Fragment, type ReactNode } from 'react';
import { t } from '../i18n/index.ts';
import { platform } from '../lib/platform.ts';
import { publicUrl } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';

/** Builds React nodes, never HTML strings, so text cannot become markup. Lengths are limited to keep the regex linear. */
const INLINE = new RegExp([
  String.raw`\\([\\\x60*_~[\]()#>+\-.!])`, // 1 escape
  String.raw`(\x60{1,2})(?!\x60)([^]{1,2000}?)(?<!\x60)\2(?!\x60)`, // 2-3 code
  String.raw`\[([^[\]\n]{1,500})\]\(([^\s()<>]{1,2000}(?:\([^\s()<>]{0,200}\)[^\s()<>]{0,500})?)\)`, // 4-5 link
  String.raw`\b(https?:\/\/[^\s<>"'\x60]{1,2000}|www\.[^\s<>"'\x60]{1,500})`, // 6 bare address
  String.raw`\b([\w.+\-]{1,64}@[\w\-]{1,63}(?:\.[\w\-]{1,63}){1,5})\b`, // 7 mail address
  String.raw`(\*\*|__)(?=\S)([^]{0,2000}?\S)\8`, // 8-9 bold
  String.raw`~~(?=\S)([^]{0,2000}?\S)~~`, // 10 strike
  String.raw`\*(?=[^\s*])([^*]{0,2000}[^\s*])\*(?!\*)`, // 11 italic
  String.raw`(?<![\p{L}\p{N}_])_(?=[^\s_])([^_]{0,2000}[^\s_])_(?![\p{L}\p{N}_])`, // 12 italic
].join('|'), 'gu');

export function safeUrl(url: string): string | null {
  const full = /^www\./i.test(url) ? `https://${url}` : url;
  return /^(https?:\/\/|mailto:|tel:)/i.test(full) && URL.canParse(full) ? full : null;
}

export function Link({ url, children }: { url: string; children: ReactNode }) {
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" onClick={(e) => {
      e.stopPropagation();
      if (e.button || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      const own = `${publicUrl()}/#/`;
      if (url.startsWith(own)) navigate(url.slice(own.length - 1));
      else platform.openExternal(url);
    }}>{children}<span className="sr-only"> ({t('common.external_link')})</span></a>
  );
}

function inline(text: string, inLink = false, depth = 0): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  const nested = (s: string) => (depth < 6 ? inline(s, inLink, depth + 1) : s);
  for (const m of text.matchAll(INLINE)) {
    const at = m.index;
    let length = m[0].length;
    let node: ReactNode;
    if (m[1] !== undefined) node = m[1];
    else if (m[3] !== undefined) node = <code>{m[3].trim() || m[3]}</code>;
    else if (m[4] !== undefined) {
      const url = !inLink && safeUrl(m[5]!);
      node = url ? <Link url={url}>{inline(m[4], true, depth + 1)}</Link> : m[0];
    } else if (m[6] !== undefined) {
      // Punctuation at the end belongs to the sentence, a closing bracket only without an opening one.
      let address = m[6].replace(/[.,;:!?*_~]+$/, '');
      if (address.endsWith(')') && !address.includes('(')) address = address.slice(0, -1);
      length = address.length;
      const url = !inLink && safeUrl(address);
      node = url ? <Link url={url}>{address}</Link> : address;
    } else if (m[7] !== undefined) node = inLink ? m[7] : <Link url={`mailto:${m[7]}`}>{m[7]}</Link>;
    else if (m[9] !== undefined) node = <strong>{nested(m[9])}</strong>;
    else if (m[10] !== undefined) node = <del>{nested(m[10])}</del>;
    else node = <em>{nested((m[11] ?? m[12])!)}</em>;
    if (at > last) out.push(text.slice(last, at));
    out.push(<Fragment key={at}>{node}</Fragment>);
    last = at + length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const indentOf = (line: string) => /^\s*/.exec(line)![0].replaceAll('\t', '    ').length;

function blocks(lines: string[], depth = 0): ReactNode[] {
  const out: ReactNode[] = [];
  let i = 0;
  const push = (node: ReactNode) => out.push(<Fragment key={out.length}>{node}</Fragment>);
  while (i < lines.length) {
    const line = lines[i]!;
    if (!line.trim()) { i++; continue; }
    const fence = /^\s*(```+|~~~+)/.exec(line)?.[1];
    if (fence) {
      const end = lines.findIndex((l, n) => n > i && l.trim().startsWith(fence));
      push(<pre><code>{lines.slice(i + 1, end < 0 ? undefined : end).join('\n')}</code></pre>);
      i = end < 0 ? lines.length : end + 1;
      continue;
    }
    const heading = /^(#{1,6})\s+(\S.*)$/.exec(line);
    if (heading) {
      // The page around has its own headings, so these start lower.
      const Tag = (['h3', 'h4', 'h5', 'h6', 'h6', 'h6'] as const)[heading[1]!.length - 1]!;
      push(<Tag>{inline(heading[2]!.trimEnd().replace(/(?<!#)#+$/, '').trimEnd())}</Tag>);
      i++;
      continue;
    }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) { push(<hr />); i++; continue; }
    if (depth < 8 && /^\s*>/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i]!)) quote.push(lines[i++]!.replace(/^\s*>\s?/, ''));
      push(<blockquote>{blocks(quote, depth + 1)}</blockquote>);
      continue;
    }
    const first = depth < 8 ? ITEM.exec(line) : null;
    if (first) {
      const ordered = /\d/.test(first[2]!);
      const indent = indentOf(line);
      const items: string[][] = [];
      while (i < lines.length) {
        const m = ITEM.exec(lines[i]!);
        if (m && indentOf(lines[i]!) <= indent + 1) {
          if (/\d/.test(m[2]!) !== ordered || indentOf(lines[i]!) < indent - 1) break;
          items.push([m[3]!]);
        } else if (lines[i]!.trim() && indentOf(lines[i]!) > indent) items.at(-1)!.push(lines[i]!.replace(/^(\t| {1,2})/, ''));
        else if (!lines[i]!.trim() && lines[i + 1] && indentOf(lines[i + 1]!) > indent) items.at(-1)!.push('');
        else break;
        i++;
      }
      const list = items.map((x, n) => <li key={n}>{x.length === 1 ? inline(x[0]!) : blocks(x, depth + 1)}</li>);
      push(ordered ? <ol start={parseInt(first[2]!, 10)}>{list}</ol> : <ul>{list}</ul>);
      continue;
    }
    const start = i++;
    while (i < lines.length && lines[i]!.trim() && !/^\s*(#{1,6}\s|>|```|~~~)/.test(lines[i]!) && !(depth < 8 && ITEM.test(lines[i]!))) i++;
    push(<p>{inline(lines.slice(start, i).join('\n'))}</p>); // CSS shows the line breaks
  }
  return out;
}

/** Descriptions and comments. */
export const Markdown = ({ text }: { text: string }) => <div className="markdown">{blocks(text.replace(/\r\n?/g, '\n').split('\n'))}</div>;
/** Task names and other single lines. */
export const InlineMarkdown = ({ text }: { text: string }) => <>{inline(text)}</>;
