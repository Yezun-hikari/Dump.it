import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ApiError } from '../../errors.ts';
import { body, str } from '../../http.ts';
import { langOf } from '../../users.ts';
import { request } from './net.ts';

/** Search for an address, see GEOCODER_URL. Only on request of a user, because it sends the text to another service. */
export function geocodeRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  // POST, so that addresses do not end up in the logs of a proxy.
  api.post('/geocode', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute', keyGenerator: (req: FastifyRequest) => req.user.id } }, schema: body({ query: str(200, 1) }),
  }, async (req) => {
    if (!app.config.geocoderUrl) throw new ApiError('not_found', 'The address search is not set up on this server');
    const params = new URLSearchParams({ q: (req.body as { query: string }).query, format: 'jsonv2', limit: '5', 'accept-language': langOf(app, req.user.id) });
    try {
      const { status, body: answer } = await request(app, `${app.config.geocoderUrl}/search?${params}`, { maxBytes: 1024 * 1024 });
      if (status !== 200) throw new Error(`The service answered ${status}`);
      const places = JSON.parse(answer.toString('utf8')) as { display_name: unknown; lat: unknown; lon: unknown }[];
      const results = places.map((p) => ({ name: String(p.display_name).slice(0, 500), lat: Number(p.lat), lng: Number(p.lon) }));
      return { results: results.filter((p) => Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180).slice(0, 5) };
    } catch (error) {
      req.log.warn({ reason: (error as Error).message }, 'Address search failed');
      throw new ApiError('geocoder_unavailable', 'The address search does not answer');
    }
  });
}
