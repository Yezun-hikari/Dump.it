import { expect, it } from 'vitest';
import { EMOJI, searchEmoji, singleEmoji } from './emoji.ts';
import { emojiAt } from './logic.ts';

it('has only valid and different emojis', () => {
  expect(EMOJI.filter((e) => singleEmoji(e.emoji) !== e.emoji)).toEqual([]);
  expect(new Set(EMOJI.map((e) => e.emoji)).size).toBe(EMOJI.length);
});
it('finds them in both languages', () => {
  const first = (q: string) => searchEmoji(q)[0]?.emoji;
  expect(first('smile')).toBe('😄');
  expect(first('+1')).toBe('👍');
  expect(first('daumen_hoch')).toBe('👍');
  expect(first('glühbirne')).toBe('💡');
  expect(first('bug')).toBe('🐛');
  expect(searchEmoji('zzzz')).toEqual([]);
  expect(searchEmoji('')).toHaveLength(EMOJI.length);
});
it('starts after a colon and two characters', () => {
  expect(emojiAt('Hi :smi', 7)).toEqual({ kind: 'emoji', start: 3, query: 'smi' });
  expect(emojiAt(':lä', 3)).toEqual({ kind: 'emoji', start: 0, query: 'lä' });
  for (const text of ['at 10:30', 'x :', 'x :s', 'x :)', 'https://a', 'Note: ab', 'a:bc', ':smile: x']) expect(emojiAt(text, text.length), text).toBeNull();
});
