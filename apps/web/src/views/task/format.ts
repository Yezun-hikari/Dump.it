/** Markdown for the selected part of a text field. */
export const FORMATS = [
  { id: 'bold', keys: 'Ctrl+B', mark: '**' }, { id: 'italic', keys: 'Ctrl+I', mark: '*' }, { id: 'strike', keys: 'Ctrl+Shift+X', mark: '~~' },
  { id: 'code', keys: 'Ctrl+E', mark: '`' }, { id: 'link', keys: 'Ctrl+K' }, { id: 'list', keys: 'Ctrl+Shift+8' },
] as const;
export type Format = (typeof FORMATS)[number]['id'];
export interface Edit { text: string; start: number; end: number }

export function formatOf(e: Pick<KeyboardEvent, 'key' | 'code' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>): Format | null {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return null;
  // Shift turns the 8 into another character on every keyboard.
  const key = e.code === 'Digit8' ? '8' : e.key.toUpperCase();
  return FORMATS.find((f) => f.keys === `Ctrl+${e.shiftKey ? 'Shift+' : ''}${key}`)?.id ?? null;
}

const URL = /^https?:\/\/\S+$/i;

/** Applies a format to the selection, or removes it if it is already there. The result says what is selected afterwards. */
export function applyFormat(text: string, from: number, to: number, format: Format): Edit {
  if (format === 'list') return toggleList(text, from, to);
  // Markers next to a space would be plain text.
  const picked = text.slice(from, to);
  const start = picked.trim() ? from + picked.length - picked.trimStart().length : from;
  const end = picked.trim() ? to - picked.length + picked.trimEnd().length : from;
  const inner = text.slice(start, end);
  const put = (a: number, b: number, middle: string, left: number, right: number): Edit =>
    ({ text: text.slice(0, a) + middle + text.slice(b), start: a + left, end: a + right });

  if (format === 'link') {
    return URL.test(inner) ? put(start, end, `[](${inner})`, 1, 1) : put(start, end, `[${inner}](https://)`, inner ? inner.length + 3 : 1, inner ? inner.length + 11 : 1);
  }
  // shortcut: one pair of markers for the whole selection, which Markdown does not join across paragraphs; upgrade to a pair per line if somebody misses it.
  const { mark } = FORMATS.find((f) => f.id === format) as { mark: string };
  const n = mark.length;
  const char = mark[0]!;
  const run = (at: number, step: 1 | -1, limit: number) => { let k = 0; while (k < limit && text[at + k * step] === char) k++; return k; };
  // "***" is bold and italic, "**" only bold.
  const has = (count: number) => (mark === '*' ? count % 2 === 1 : count >= n);
  const inside = Math.min(run(start, 1, inner.length), run(end - 1, -1, inner.length));
  if (inner.length > 2 * inside && has(inside)) return put(start, end, inner.slice(n, -n), 0, inner.length - 2 * n);
  const outside = Math.min(run(start - 1, -1, start), run(end, 1, text.length - end));
  if (has(outside)) return put(start - n, end + n, inner, 0, inner.length);
  return put(start, end, mark + inner + mark, n, n + inner.length);
}

function toggleList(text: string, from: number, to: number): Edit {
  const start = from ? text.lastIndexOf('\n', from - 1) + 1 : 0;
  // A selection that ends at the start of a line does not include that line.
  const last = to > from && text[to - 1] === '\n' ? to - 1 : to;
  const next = text.indexOf('\n', last);
  const end = next < 0 ? text.length : next;
  const lines = text.slice(start, end).split('\n');
  const item = /^(\s*)[-*+] /;
  const all = lines.every((l) => !l.trim() || item.test(l)) && lines.some((l) => l.trim());
  const changed = lines.map((l) => (all ? l.replace(item, '$1') : (l.trim() || lines.length === 1) && !item.test(l) ? l.replace(/^\s*/, '$&- ') : l)).join('\n');
  const result = text.slice(0, start) + changed + text.slice(end);
  const caret = Math.max(start, from + changed.length - (end - start));
  return from === to ? { text: result, start: caret, end: caret } : { text: result, start, end: start + changed.length };
}

/** Changes the field as if the text had been typed, so that undo in the browser keeps working. */
export function editField(field: HTMLTextAreaElement, { text, start, end }: Edit): void {
  const old = field.value;
  let head = 0;
  while (head < old.length && head < text.length && old[head] === text[head]) head++;
  let tail = 0;
  while (tail < old.length - head && tail < text.length - head && old.at(-1 - tail) === text.at(-1 - tail)) tail++;
  field.focus();
  field.setSelectionRange(head, old.length - tail);
  const fresh = text.slice(head, text.length - tail);
  if (old !== text && !document.execCommand(fresh ? 'insertText' : 'delete', false, fresh)) {
    field.setRangeText(fresh);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }
  field.setSelectionRange(start, end);
}
