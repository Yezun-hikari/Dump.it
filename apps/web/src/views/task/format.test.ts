import { expect, it } from 'vitest';
import { applyFormat, formatOf, type Format } from './format.ts';

/** "[" and "]" mark the selection, "|" a caret. */
const run = (marked: string, format: Format) => {
  const caret = marked.indexOf('|');
  const from = caret < 0 ? marked.indexOf('«') : caret;
  const text = marked.replace(/[«»|]/g, '');
  const to = caret < 0 ? marked.indexOf('»') - 1 : caret;
  const r = applyFormat(text, from, to, format);
  return r.start === r.end ? `${r.text.slice(0, r.start)}|${r.text.slice(r.start)}` : `${r.text.slice(0, r.start)}«${r.text.slice(r.start, r.end)}»${r.text.slice(r.end)}`;
};

it('adds and removes markers around the selection', () => {
  for (const [format, mark] of [['bold', '**'], ['italic', '*'], ['strike', '~~'], ['code', '`']] as const) {
    expect(run('a «b c» d', format)).toBe(`a ${mark}«b c»${mark} d`);
    expect(run(`a ${mark}«b c»${mark} d`, format)).toBe('a «b c» d');
    expect(run(`a «${mark}b c${mark}» d`, format)).toBe('a «b c» d');
    expect(run('a |', format)).toBe(`a ${mark}|${mark}`);
    expect(run(`a ${mark}|${mark}`, format)).toBe('a |');
  }
  expect(run('a« b »c', 'bold')).toBe('a **«b»** c');
});
it('keeps bold and italic apart', () => {
  expect(run('**«b»**', 'italic')).toBe('***«b»***');
  expect(run('***«b»***', 'italic')).toBe('**«b»**');
  expect(run('***«b»***', 'bold')).toBe('*«b»*');
  expect(run('*«b»*', 'bold')).toBe('***«b»***');
});
it('makes links', () => {
  expect(run('see «this»', 'link')).toBe('see [this](«https://»)');
  expect(run('«https://a.de/x»', 'link')).toBe('[|](https://a.de/x)');
  expect(run('|', 'link')).toBe('[|](https://)');
});
it('turns lines into a list and back', () => {
  expect(run('x\na«b\n\n  c»d\ny', 'list')).toBe('x\n«- ab\n\n  - cd»\ny');
  expect(run('«- ab\n- cd»', 'list')).toBe('«ab\ncd»');
  expect(run('«- a\nb\n»c', 'list')).toBe('«- a\n- b»\nc');
  expect(run('ab|c', 'list')).toBe('- ab|c');
  expect(run('- a|b', 'list')).toBe('a|b');
  expect(run('|', 'list')).toBe('- |');
  expect(run('|\na', 'list')).toBe('- |\na');
});
it('reads the keys', () => {
  const key = (k: object) => formatOf({ key: '', code: '', ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, ...k });
  expect(key({ key: 'b' })).toBe('bold');
  expect(key({ key: 'X', shiftKey: true })).toBe('strike');
  expect(key({ key: '(', code: 'Digit8', shiftKey: true })).toBe('list');
  expect(key({ key: '€', altKey: true, code: 'KeyE' })).toBeNull(); // AltGr
  expect(key({ key: 'b', shiftKey: true })).toBeNull();
});
