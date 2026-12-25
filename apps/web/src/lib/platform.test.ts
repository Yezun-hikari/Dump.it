import { expect, it } from 'vitest';
import { deviceName } from './platform.ts';

it('names the device of a login', () => {
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
  expect(deviceName(chrome, false)).toBe('Chrome · Windows');
  expect(deviceName(`${chrome} Edg/140.0.0.0`, false)).toBe('Edge · Windows');
  expect(deviceName('Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36', true)).toBe('Dump.it · Android');
  expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', false)).toBe('Safari · iOS');
  expect(deviceName('', false)).toBe('Browser');
});
