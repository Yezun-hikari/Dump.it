import { describe, expect, it } from 'vitest';
import css from './theme.css?raw';

const vars = (selector: string) => {
  const start = css.indexOf(`${selector} {`);
  return Object.fromEntries([...css.slice(start, css.indexOf('}', start)).matchAll(/--([\w-]+): (#[\da-f]{6});/g)].map((m) => [m[1]!, m[2]!]));
};
const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};

const THEMES = ['dumpit', 'moonstone', 'tangerine', 'kale', 'blueberry', 'lavender', 'raspberry', 'gold', 'aquamarine'];
describe.each(THEMES.flatMap((t) => [[t, 'light'], [t, 'dark']]))('%s %s', (theme, mode) => {
  const v = { ...vars(`\n[data-mode='${mode}']`), ...vars(`[data-theme='${theme}'][data-mode='${mode}']`) } as Record<string, string>;
  const surfaces = ['bg', 'sidebar', 'raised', 'hover', 'selected'];
  it.each(['text', 'text-2', 'accent-text', 'p1', 'p2', 'p3', 'danger', 'success', 'warning'])('%s is readable on every surface', (name) => {
    for (const s of surfaces) expect(contrast(v[name]!, v[s]!), s).toBeGreaterThanOrEqual(4.5);
  });
  it('buttons and control borders', () => {
    for (const a of ['accent', 'accent-hover']) expect(contrast(v['on-accent']!, v[a]!)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(v['on-danger']!, v.danger!)).toBeGreaterThanOrEqual(4.5);
    for (const s of surfaces) expect(contrast(v['border-strong']!, v[s]!)).toBeGreaterThanOrEqual(3);
    expect(contrast(v.accent!, v.bg!)).toBeGreaterThanOrEqual(3);
  });
});
