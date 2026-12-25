import type { Client } from './helpers.ts';

const BOUNDARY = 'x-test-boundary';
export const form = (data: Buffer | string, name = 'file.txt', mime = 'text/plain') => ({
  headers: { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` },
  payload: Buffer.concat([
    Buffer.from(`--${BOUNDARY}\r\ncontent-disposition: form-data; name="file"; filename="${name}"\r\ncontent-type: ${mime}\r\n\r\n`), Buffer.from(data), Buffer.from(`\r\n--${BOUNDARY}--\r\n`),
  ]),
});

/** Like Client.api, but with raw bodies and answers. */
export async function raw(client: Client | null, method: string, path: string, options: { headers?: Record<string, string>; payload?: Buffer } = {}, app = client!.app) {
  const res = await app.inject({
    method: method as 'GET', url: `/api/v1${path}`, headers: { ...(client && { authorization: `Bearer ${client.token}` }), ...options.headers }, ...(options.payload && { payload: options.payload }),
  });
  const json = String(res.headers['content-type']).includes('application/json');
  return { status: res.statusCode, headers: res.headers, bytes: res.rawPayload, text: res.body, body: json ? res.json() : undefined };
}
export const send = (client: Client, path: string, data: Buffer | string, name?: string, mime?: string, method = 'POST') => raw(client, method, path, form(data, name, mime));

export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
