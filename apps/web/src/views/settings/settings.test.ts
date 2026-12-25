import { describe, expect, test } from 'vitest';
import type { Completion } from '@dumpit/shared';
import { hasPassed } from '../../lib/alerts.ts';
import { seriesOf, ticks } from '../productivity/data.ts';
import { justReached } from '../productivity/goal.ts';
import { accelerator } from './accelerator.ts';
import { qrCode } from './qr.ts';

const hash = async (text: string) => {
  const rows = qrCode(text)!.map((row) => row.map(Number).join(''));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(rows.join('\n'))));
  return [rows.length, [...digest.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('')];
};
// These patterns were read back with the decoder of OpenCV.
test('QR code', async () => {
  expect(await hash('HELLO')).toEqual([21, 'c346c75add569873']);
  expect(await hash('otpauth://totp/Dump.it%3Atim%40example.org?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Dump.it')).toEqual([41, 'af6c7bfe74f39360']);
  expect(await hash('ü'.repeat(60))).toEqual([45, '6090adee54a8d40a']);
  expect(qrCode('x'.repeat(667))).toBeNull();
});

test('global shortcuts', () => {
  type Modifier = 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey';
  const pressOn = (mac: boolean) => (code: string, key: string, ...modifiers: Modifier[]) =>
    accelerator({ code, key, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...Object.fromEntries(modifiers.map((m) => [m, true])) }, mac);
  const press = pressOn(false);
  expect(press('KeyA', 'A', 'ctrlKey', 'shiftKey')).toBe('CommandOrControl+Shift+A');
  expect(press('KeyY', 'z', 'ctrlKey')).toBe('CommandOrControl+Z'); // German keyboard
  expect(press('KeyQ', '@', 'ctrlKey', 'altKey')).toBe('CommandOrControl+Alt+Q');
  expect(press('F9', 'F9')).toBe('F9');
  expect(press('KeyA', 'a')).toBeNull();
  expect(press('KeyA', 'A', 'shiftKey')).toBeNull();
  expect(press('ControlLeft', 'Control', 'ctrlKey')).toBeNull();
  const pressMac = pressOn(true); // Command and Control are two different keys there
  expect(pressMac('KeyK', 'k', 'ctrlKey', 'metaKey')).toBe('Command+Control+K');
  expect(pressMac('Space', ' ', 'ctrlKey')).toBe('Control+Space');
  expect(pressMac('KeyR', '®', 'altKey', 'metaKey')).toBe('Command+Alt+R');
});

test('morning and evening', () => {
  expect(hasPassed('08:00', '2026-01-05T07:59:50', '2026-01-05T08:00:10')).toBe(true);
  expect(hasPassed('08:00', '2026-01-05T08:00:00', '2026-01-05T08:00:30')).toBe(false);
  expect(hasPassed('08:00', '2026-01-04T22:00:00', '2026-01-05T08:20:00')).toBe(true);
  expect(hasPassed('08:00', '2026-01-04T22:00:00', '2026-01-05T11:00:00')).toBe(false);
  expect(hasPassed(null, '2026-01-04T22:00:00', '2026-01-05T08:20:00')).toBe(false);
});

describe('productivity', () => {
  const now = Date.parse('2026-01-05T12:00:00Z');
  const done = (id: string, ago = 1000) => ({ id, completed_at: new Date(now - ago).toISOString() }) as Completion;
  test('goal is reached by a new completion only', () => {
    expect(justReached([done('a')], [done('a'), done('b')], 2, now)).toBe(true);
    expect(justReached([], [done('a', 3_600_000), done('b', 3_600_000)], 2, now)).toBe(false); // first load
    expect(justReached([done('a'), done('b')], [done('a'), done('b'), done('c')], 2, now)).toBe(false);
    expect(justReached([], [done('a')], 0, now)).toBe(false);
  });
  test('small projects are added up', () => {
    const projects = Array.from({ length: 8 }, (_, i) => ({ project_id: `p${i}`, name: `P${i}`, color: 'red' as const, count: 8 - i }));
    const { series, rows } = seriesOf([{ from: '2026-01-05', to: '2026-01-05', total: 36, projects }]);
    expect(series.map((s) => s.id)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
    expect(rows[0]).toMatchObject({ counts: [8, 7, 6, 5, 4, 3], other: 3 });
  });
  test('axis', () => {
    expect(ticks(0, 0)).toEqual([0, 1]);
    expect(ticks(103, 187)).toEqual([100, 150, 200]);
    expect(ticks(-3, 4)).toEqual([-4, -2, 0, 2, 4]);
  });
});
