import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configureApi } from './api.ts';
import { watchFile } from './files.ts';

const revoke = vi.spyOn(URL, 'revokeObjectURL');
let answers: (() => Response)[];
let requests: string[];
beforeEach(() => {
  vi.useFakeTimers();
  revoke.mockClear();
  answers = [];
  requests = [];
  configureApi({
    server: 'http://192.168.1.5:8080', token: 'secret',
    fetch: async (url) => { requests.push(url); return answers.shift()!(); },
  });
});
afterEach(() => { vi.useRealTimers(); });

const offline = () => { throw new TypeError('Failed to fetch'); };
const status = (code: number) => () => new Response('{}', { status: code });
const picture = () => new Response('bytes', { headers: { 'content-type': 'image/png' } });

it('loads a picture as a blob and shares it until nobody has used it for a while', async () => {
  answers = [picture, picture];
  const urls: string[] = [];
  const first = watchFile('shared', true, (url) => urls.push(url));
  const second = watchFile('shared', true, (url) => urls.push(url));
  await vi.advanceTimersByTimeAsync(0);
  expect(requests).toEqual(['http://192.168.1.5:8080/api/v1/files/shared']);
  expect(urls[0]).toMatch(/^blob:/);
  expect(urls[1]).toBe(urls[0]);
  first();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(revoke).not.toHaveBeenCalled();
  second();
  await vi.advanceTimersByTimeAsync(60_000);
  const again = watchFile('shared', true, () => {});
  await vi.advanceTimersByTimeAsync(600_000);
  expect(revoke).not.toHaveBeenCalled();
  again();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(revoke).toHaveBeenCalledExactlyOnceWith(urls[0]);
  watchFile('shared', true, () => {})();
  expect(requests).toHaveLength(2);
});

it.each([true, false])('tries again until the server can be reached (blob: %s)', async (asBlob) => {
  answers = [offline, status(502), asBlob ? picture : () => Response.json({ token: 'abc' })];
  const onUrl = vi.fn();
  const stop = watchFile(`late-${asBlob}`, asBlob, onUrl);
  await vi.advanceTimersByTimeAsync(1000);
  expect(onUrl).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(2000);
  expect(onUrl).toHaveBeenCalledExactlyOnceWith(asBlob ? expect.stringMatching(/^blob:/) : 'http://192.168.1.5:8080/api/v1/files/late-false?token=abc');
  stop();
});

it('tries again when the connection breaks in the middle of the picture', async () => {
  answers = [() => new Response(new ReadableStream({ start: (c) => c.error(new TypeError('terminated')) })), picture];
  const onUrl = vi.fn();
  const stop = watchFile('cut', true, onUrl);
  await vi.advanceTimersByTimeAsync(1000);
  expect(onUrl).toHaveBeenCalledOnce();
  stop();
});

it('gives up when the file does not exist and when nobody waits any more', async () => {
  answers = [status(404), offline];
  watchFile('gone', true, () => {});
  const stop = watchFile('left', true, () => {});
  await vi.advanceTimersByTimeAsync(0);
  stop();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(requests).toHaveLength(2);
});
