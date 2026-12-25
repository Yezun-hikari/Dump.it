import { afterEach, expect, it } from 'vitest';
import { call, Client } from './helpers.ts';
import { httpStub, startMessaging } from './messaging-helpers.ts';

const open: (() => unknown)[] = [];
afterEach(async () => { for (const close of open.splice(0)) await close(); });
async function start(config: Parameters<typeof startMessaging>[0]) {
  const s = await startMessaging(config);
  open.push(s.stop);
  return { s, ann: await Client.register(s.app, 'Ann'), flag: async () => (await call(s.app, null, 'GET', '/info')).body.features.geocoder };
}

it('is off without GEOCODER_URL', async () => {
  const { ann, flag } = await start({});
  expect(await flag()).toBe(false);
  expect((await ann.api('POST', '/geocode', { query: 'Berlin' })).status).toBe(404);
});

it('searches for signed-in users and limits how often', async () => {
  const hub = await httpStub(() => ({ body: JSON.stringify([
    { display_name: 'Berlin, Germany', lat: '52.52', lon: '13.405', licence: 'x' }, { display_name: 'Nowhere', lat: 'x', lon: '1' },
  ]) }));
  open.push(hub.close);
  const { s, ann, flag } = await start({ geocoderUrl: `${hub.url}/osm` });
  expect(await flag()).toBe(true);
  expect((await call(s.app, null, 'POST', '/geocode', { query: 'Berlin' })).status).toBe(401);
  expect((await ann.api('POST', '/geocode', { query: '' })).status).toBe(400);
  expect(hub.requests).toHaveLength(0);
  expect((await ann.api('POST', '/geocode', { query: 'Straße & 1' })).body).toEqual({ results: [{ name: 'Berlin, Germany', lat: 52.52, lng: 13.405 }] });
  const url = new URL(hub.requests[0]!.path, hub.url);
  expect(url.pathname).toBe('/osm/search');
  expect(url.searchParams.get('q')).toBe('Straße & 1');
  expect(JSON.stringify(hub.requests[0]!.headers)).not.toContain(ann.email);

  hub.answer = () => ({ body: '{"error":"x"}' });
  expect(await ann.api('POST', '/geocode', { query: 'x' })).toMatchObject({ status: 502, body: { error: { code: 'geocoder_unavailable' } } });
  hub.answer = () => ({ status: 500 });
  expect((await ann.api('POST', '/geocode', { query: 'x' })).status).toBe(502);
  const states = [];
  for (let i = 0; i < 20; i++) states.push((await ann.api('POST', '/geocode', { query: 'x' })).status);
  expect(states.at(-1)).toBe(429);
});

it('does not reach private addresses unless allowed', async () => {
  const hub = await httpStub(() => ({ body: '[]' }));
  open.push(hub.close);
  const { ann } = await start({ geocoderUrl: hub.url, allowPrivateUrls: false });
  expect((await ann.api('POST', '/geocode', { query: 'x' })).status).toBe(502);
  expect(hub.requests).toHaveLength(0);
});
