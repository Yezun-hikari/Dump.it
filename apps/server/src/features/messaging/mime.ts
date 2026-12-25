/** Reads what a task needs from a mail: some headers, the text and the names of the attachments. Input is hostile. */
export interface ParsedMail { headers: Map<string, string[]>; from: { name: string; address: string }; subject: string; text: string; attachments: string[] }

const MAX_DEPTH = 10;
const MAX_PARTS = 200;

function decode(bytes: Buffer, charset = 'utf-8'): string {
  try {
    return new TextDecoder(charset.trim() || 'utf-8').decode(bytes);
  } catch {
    return bytes.toString('latin1');
  }
}
const quotedPrintable = (text: string) => Buffer.from(text.replace(/=([0-9A-F]{2})/gi, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))), 'latin1');

/** RFC 2047. A character may be split between two neighbouring words, so equal ones are joined before decoding. */
export function decodeWords(text: string): string {
  const joined = text.replace(/(=\?[^?\s]{1,40}\?[BQ]\?[^?\s]*\?=)\s+(?==\?[^?\s]{1,40}\?[BQ]\?)/gi, '$1');
  return joined.replace(/(?:=\?[^?\s]{1,40}\?[BQ]\?[^?\s]*\?=)+/gi, (run) => {
    let out = '', pending = Buffer.alloc(0), charset = '';
    for (const [, set, kind, data] of run.matchAll(/=\?([^?\s]{1,40})\?([BQ])\?([^?\s]*)\?=/gi)) {
      const name = set!.split('*')[0]!.toLowerCase();
      if (name !== charset) {
        out += decode(pending, charset);
        [pending, charset] = [Buffer.alloc(0), name];
      }
      pending = Buffer.concat([pending, kind!.toUpperCase() === 'B' ? Buffer.from(data!, 'base64') : quotedPrintable(data!.replaceAll('_', ' '))]);
    }
    return out + decode(pending, charset);
  });
}

/** Header block and body. The text is latin1, one character per byte, until the charset is known. */
function split(raw: string): { headers: Map<string, string[]>; body: string } {
  const gap = /\r?\n\r?\n/.exec(raw);
  const head = /^\r?\n/.test(raw) ? '' : raw.slice(0, gap?.index ?? raw.length);
  const headers = new Map<string, string[]>();
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/).slice(0, 1000)) {
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    headers.set(name, [...(headers.get(name) ?? []), line.slice(colon + 1).trim()]);
  }
  return { headers, body: head === '' ? raw.replace(/^\r?\n/, '') : gap ? raw.slice(gap.index + gap[0].length) : '' };
}

function parameters(value: string): { value: string; params: Map<string, string> } {
  const params = new Map<string, string>();
  for (const [, key, quoted, plain] of value.slice(0, 5000).matchAll(/;\s*([\w*!-]+)\s*=\s*(?:"([^"]*)"|([^;"\s]*))/g)) params.set(key!.toLowerCase(), quoted ?? plain ?? '');
  return { value: value.split(';')[0]!.trim().toLowerCase(), params };
}
/** RFC 2231: name*=utf-8''a%20b, also in pieces name*0=, name*1*=. */
function fileName(params: Map<string, string>, key: string): string | undefined {
  const plain = params.get(key);
  if (plain) return decodeWords(Buffer.from(plain, 'latin1').toString('utf8'));
  let all = params.get(`${key}*`) ?? '';
  for (let i = 0; !params.has(`${key}*`) && i < 20; i++) all += params.get(`${key}*${i}`) ?? params.get(`${key}*${i}*`) ?? '';
  if (!all) return undefined;
  const m = /^([\w-]*)'[^']*'(.*)$/s.exec(all);
  return decode(quotedPrintable((m ? m[2]! : all).replaceAll('%', '=')), m?.[1]);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', auml: 'ä', ouml: 'ö', uuml: 'ü', Auml: 'Ä', Ouml: 'Ö', Uuml: 'Ü', szlig: 'ß', euro: '€', ndash: '–', mdash: '—', hellip: '…' };

/** One pass from left to right, so that no input takes long. */
export function htmlToText(html: string): string {
  let out = '';
  for (let at = 0; at < html.length;) {
    const open = html.indexOf('<', at);
    if (open < 0) { out += html.slice(at).replace(/\s+/g, ' '); break; }
    out += html.slice(at, open).replace(/\s+/g, ' ');
    if (html.startsWith('<!--', open)) {
      const end = html.indexOf('-->', open);
      if (end < 0) break;
      at = end + 3;
      continue;
    }
    const close = html.indexOf('>', open);
    if (close < 0) break;
    const tag = /^<\/?([a-z][a-z0-9]*)/i.exec(html.slice(open, open + 20))?.[1]?.toLowerCase();
    at = close + 1;
    if (tag === 'script' || tag === 'style' || tag === 'title') {
      if (html[open + 1] === '/') continue;
      const end = new RegExp(`</${tag}`, 'gi');
      end.lastIndex = at;
      const found = end.exec(html);
      if (!found) break;
      at = found.index;
    } else if (tag === 'br' || tag === 'tr') out += '\n';
    else if (tag === 'li') out += html[open + 1] === '/' ? '' : '\n- ';
    else if (tag && /^(p|div|h[1-6]|ul|ol|table|blockquote)$/.test(tag)) out += '\n';
  }
  return out.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{1,10}));/gi, (whole, dec: string, hex: string, name: string) => {
    if (name) return ENTITIES[name] ?? whole;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

interface Found { plain: string[]; html: string[]; attachments: string[]; parts: number }

function walk(raw: string, depth: number, found: Found, fallback = 'text/plain'): void {
  if (depth > MAX_DEPTH || ++found.parts > MAX_PARTS) return;
  const { headers, body } = split(raw);
  const type = parameters(headers.get('content-type')?.[0] ?? fallback);
  const disposition = parameters(headers.get('content-disposition')?.[0] ?? '');
  const boundary = type.params.get('boundary');
  if (type.value.startsWith('multipart/') && boundary) {
    // Text before the first boundary and after the last one is not part of the mail.
    const lines = `\n${body}`.split(`\n--${boundary}`).slice(1);
    const sub: Found = { ...found, plain: [], html: [] };
    for (const part of lines) {
      if (part.startsWith('--')) break;
      walk(part.replace(/^[ \t]*\r?\n/, ''), depth + 1, sub, type.value === 'multipart/digest' ? 'message/rfc822' : 'text/plain');
    }
    found.parts = sub.parts;
    // The same text twice: the plain version is enough. In other multiparts both kinds follow each other.
    if (type.value === 'multipart/alternative' && sub.plain.some((t) => t.trim())) sub.html = [];
    found.plain.push(...sub.plain);
    found.html.push(...sub.html);
    return;
  }
  const name = fileName(disposition.params, 'filename') ?? fileName(type.params, 'name');
  if (disposition.value === 'attachment' || name || !['text/plain', 'text/html'].includes(type.value)) {
    if (name) found.attachments.push(name.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 200));
    return;
  }
  const encoding = headers.get('content-transfer-encoding')?.[0]?.toLowerCase().trim();
  const bytes = encoding === 'base64' ? Buffer.from(body, 'base64')
    : encoding === 'quoted-printable' ? quotedPrintable(body.replace(/=[ \t]*\r?\n/g, ''))
    : Buffer.from(body, 'latin1');
  const text = decode(bytes, type.params.get('charset'));
  if (type.value === 'text/html') found.html.push(htmlToText(text));
  else found.plain.push(text);
}

/** All addresses in headers such as To; display names are dropped. */
export const addresses = (value: string) => [...value.slice(0, 50_000).matchAll(/[^\s<>,;:"'()\\@]{1,200}@[^\s<>,;:"'()\\@]{1,250}/g)].map((m) => m[0].toLowerCase());

export function parseMail(raw: Buffer): ParsedMail {
  const source = raw.toString('latin1');
  const { headers } = split(source);
  // Without encoding only UTF-8 is common (RFC 6532).
  const header = (name: string) => decodeWords(Buffer.from(headers.get(name)?.[0]?.slice(0, 2000) ?? '', 'latin1').toString('utf8')).replace(/[\x00-\x1f\x7f]+/g, ' ').trim();
  const found: Found = { plain: [], html: [], attachments: [], parts: 0 };
  walk(source, 0, found);
  const from = header('from');
  return {
    headers, subject: header('subject'), attachments: found.attachments,
    from: { address: addresses(from.replace(/^.*</, '')).at(-1) ?? '', name: from.replace(/<[^>]*>/, '').replaceAll('"', '').trim() },
    text: [...found.plain, ...found.html].join('\n').replace(/\r\n?/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '').split('\n').map((line) => line.trimEnd()).join('\n').replace(/\n{3,}/g, '\n\n').trim(),
  };
}
