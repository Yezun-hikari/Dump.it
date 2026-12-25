import { expect, test } from 'vitest';
import { parseFilter } from '@dumpit/shared';
import { FILTER_EXAMPLES, FILTER_HELP } from '../../i18n/search.ts';
import { linkPath, rank, score } from './find.ts';
import { assignedQuery } from './query.ts';

test('all examples in the help are valid queries', () => {
  for (const lang of ['en', 'de'] as const) {
    expect(FILTER_HELP[lang].map((g) => g.rows.length)).toEqual(FILTER_HELP.en.map((g) => g.rows.length));
    for (const [query] of [...FILTER_EXAMPLES[lang], ...FILTER_HELP[lang].flatMap((g) => g.rows)]) expect(() => parseFilter(query, lang), query).not.toThrow();
    expect(() => parseFilter(assignedQuery('a.b+c@example.org', 'R&D (new), !', true, lang), lang)).not.toThrow();
  }
});

test('search: exact, start, start of words, inside; accents do not matter', () => {
  expect(['Milk', 'Milk and bread', 'Buy milk', 'Buttermilk', 'Bread'].map((x) => score(x, 'milk'))).toEqual([0, 1, 2, 3, null]);
  expect(score('Café in town', 'town cafe')).toBe(2);
  expect(rank(['Buttermilk', 'Milk', 'Soy milk'], (x) => x, 'milk', 2)).toEqual(['Milk', 'Soy milk']);
});

test('pasted links and ids', () => {
  const id = '0b5b7f0e-3c0e-4b52-9c1e-0a4f0e9f7a11';
  const find = (x: string) => (x === id ? '/project/p' : null);
  const path = (x: string) => linkPath(x, 'https://todo.example.org/app', find);
  expect(path(` ${id} `)).toBe('/project/p');
  expect(path(`https://todo.example.org/app/#/project/${id}?task=x`)).toBe(`/project/${id}?task=x`);
  expect(path('https://todo.example.org/app/public/abc')).toBe('/public/abc');
  expect(path('dumpit://project?id=7')).toBe('/project/7');
  for (const x of ['https://elsewhere.example/app/#/today', 'https://todo.example.org/app/#/nonsense', 'https://todo.example.org/apple', 'javascript:alert(1)', 'milk']) expect(path(x), x).toBeNull();
});
