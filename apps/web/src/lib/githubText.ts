/** Everything has a limited length or cannot fail, so that hostile text costs linear time. */
const TOKEN = new RegExp([
  String.raw`^[ \t>]*(?:[-*+] |\d{1,9}[.)] )?(\x60{3,}|~{3,})[^\n]*(?:\n[^]*?)??(?:\n[ \t>]*\1|(?![^]))`, // 1 code block
  String.raw`(?<!\x60)(\x60+)(?!\x60)(?:[^\n]|\n(?![ \t]*\n)){1,2000}?(?<!\x60)\2(?!\x60)`, // 2 code
  String.raw`\\[!-/:-@[-\x60{-~]`, // escape
  '(<!--)', // 3
  String.raw`\[(?<=^[ \t>]{0,40}(?:[-*+]|\d{1,9}[.)])[ \t]{1,4}\[)([ xX])\](?=[ \t])`, // 4 task
  String.raw`\[!\[([^[\]\n]{0,500})\]\([^()\n]{0,2000}\)\](?=\()`, // 5 image in a link
  String.raw`!\[([^[\]\n]{0,500})\]\([ \t]{0,9}<?([^\s()<>]{1,2000}(?:\([^\s()<>]{0,200}\)[^\s()<>]{0,500})?)>?(?:[ \t]{1,9}["'][^\n]{0,300}?["'])?[ \t]{0,9}\)`, // 6-7 image
  String.raw`<a(\s[^<>]{0,2000})>([^<>[\]\n]{1,500})<\/a>`, // 8-9 link
  String.raw`<(\/?)(img|br|hr|li|p|div|details|summary|h[1-6]|ul|ol|blockquote|a|span|center|picture|source|sub|sup|kbd|b|strong|i|em|u|s|del|ins|small)(?=[\s/>])([^<>]{0,2000})>`, // 10-12
  String.raw`(?:(^[ \t]{0,9})|)&(nbsp|lt|gt|quot|#39|amp);`, // 13-14 entity, 13 at the start of a line
].join('|'), 'gim');
const BLOCK = /^(p|div|details|summary|h[1-6]|ul|ol|blockquote)$/;

const ENTITIES: Record<string, string> = { nbsp: '\u00a0', lt: '<', gt: '>', quot: '"', '#39': "'", amp: '&' };
/** In one pass, so that "&amp;lt;" becomes "&lt;". */
const decode = (text: string) => text.replace(/&(nbsp|lt|gt|quot|#39|amp);/g, (_, name: string) => ENTITIES[name]!);
function attribute(name: 'src' | 'alt' | 'href', text: string): string {
  const m = new RegExp(String.raw`(?:^|\s)${name}\s{0,9}=\s{0,9}(?:"([^"]*)"|'([^']*)'|([^\s"']+))`, 'i').exec(text);
  return decode(m?.[1] ?? m?.[2] ?? m?.[3] ?? '');
}
/** Relative addresses mean nothing here, then only the text is left. */
function link(label: string, url: string): string {
  const text = label.replace(/[[\]\n]/g, ' ').trim() || url;
  const encoded: Record<string, string> = { '(': '%28', ')': '%29', '<': '%3C', '>': '%3E' };
  return /^https?:\/\//i.test(url) ? `[${text}](${url.trim().replace(/[()<>]/g, (c) => encoded[c]!).replace(/\s/g, '%20')})` : text;
}

/**
 * Makes a text of GitHub presentable for ui/Markdown.tsx, which knows no HTML: comments of templates disappear, images become
 * links, simple tags are dropped. Code stays as it is. Only for reading, never for editing.
 */
export function githubText(body: string, image: string): string {
  const text = body.replace(/\r\n?/g, '\n');
  const out: string[] = [];
  let at = 0;
  let closing = 0; // of comments; -1 = there is none any more
  TOKEN.lastIndex = 0;
  for (let m = TOKEN.exec(text); m; m = TOKEN.exec(text)) {
    let node = m[0];
    let end = TOKEN.lastIndex;
    if (m[3]) {
      closing = closing < 0 ? closing : text.indexOf('-->', end);
      if (closing >= 0) { node = ''; end = closing + 3; }
    } else if (m[4]) node = m[4] === ' ' ? '☐' : '☑';
    else if (m[5] !== undefined) node = `[${decode(m[5]).trim() || image}]`;
    else if (m[7]) node = link(decode(m[6]!).trim() || image, decode(m[7]));
    else if (m[9]) node = link(decode(m[9]), attribute('href', m[8]!));
    else if (m[11]) {
      const tag = m[11].toLowerCase();
      if (tag === 'img') node = link(attribute('alt', m[12]!).trim() || image, attribute('src', m[12]!));
      else if (tag === 'br') node = '\n';
      else if (tag === 'hr') node = '\n---\n';
      else if (tag === 'li') node = m[10] ? '' : '\n- ';
      else node = BLOCK.test(tag) ? '\n' : '';
    } else if (m[14]) {
      const name = m[14].toLowerCase();
      node = (m[13] ?? '') + (m[13] !== undefined && name === 'gt' ? '\\>' : ENTITIES[name]!); // no quote
    }
    out.push(text.slice(at, m.index), node);
    at = TOKEN.lastIndex = end;
  }
  out.push(text.slice(at));
  return out.join('').trim();
}
