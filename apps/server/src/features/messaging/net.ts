import { lookup } from 'node:dns';
import http, { type IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import type { AppContext } from '../../context.ts';
import { invalid } from '../../errors.ts';

/** Object, so that tests can replace it. */
export const resolver = { lookup: lookup as (host: string, options: { all: true }, done: (error: Error | null, addresses: { address: string; family: number }[]) => void) => void };

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) blocked.addSubnet(net, prefix, 'ipv4');
// 6to4, Teredo and documentation, the first two can carry a private IPv4 address.
for (const [net, prefix] of [['2002::', 16], ['2001::', 23], ['2001:db8::', 32]] as const) blocked.addSubnet(net, prefix, 'ipv6');
const globalIPv6 = new BlockList();
globalIPv6.addSubnet('2000::', 3, 'ipv6');

export const isPublic = (address: string) =>
  isIP(address) === 4 ? !blocked.check(address, 'ipv4') : isIP(address) === 6 && globalIPv6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');

const refused = () => new Error('The address is in a private network');

/** The connection uses exactly the addresses that were checked, so a second DNS answer cannot change the target. */
const guardedLookup: LookupFunction = (host, options, done) =>
  resolver.lookup(host, { ...options, all: true }, (error, addresses) => {
    const allowed = error ? [] : addresses.filter((a) => isPublic(a.address));
    if (!allowed.length) return done(error ?? refused(), '', 0);
    if (options.all) return done(null, allowed);
    done(null, allowed[0]!.address, allowed[0]!.family);
  });

export function checkUrl(app: AppContext, text: string): URL {
  const url = URL.parse(text);
  if (!url || !['http:', 'https:'].includes(url.protocol)) throw invalid('The address must start with http:// or https://');
  // Node does not call lookup for IP addresses. URL has already normalised forms such as 0x7f.1.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!app.config.allowPrivateUrls && isIP(host) && !isPublic(host)) throw invalid(refused().message);
  return url;
}

interface Options {
  method?: string; headers?: Record<string, string | number>; body?: string | Buffer; signal?: AbortSignal;
  /** 0: the body does not matter and is not read. More than that is an error. */
  maxBytes?: number;
  redirects?: number;
}
export interface Answer { status: number; headers: IncomingHttpHeaders; body: Buffer }

/** For addresses given by users. */
export function request(app: AppContext, address: string, options: Options = {}): Promise<Answer> {
  const signal = options.signal ? AbortSignal.any([options.signal, AbortSignal.timeout(10_000)]) : AbortSignal.timeout(10_000);
  return send(app, address, { ...options, signal });
}

async function send(app: AppContext, address: string, options: Options): Promise<Answer> {
  const { method = 'GET', headers = {}, body, signal, maxBytes = 0, redirects = 0 } = options;
  const url = checkUrl(app, address);
  const answer = await new Promise<Answer>((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).request(url, {
      method, signal, agent: false, headers: { 'user-agent': 'Dumpit', ...headers, ...(body !== undefined && { 'content-length': Buffer.byteLength(body) }) },
      ...(!app.config.allowPrivateUrls && { lookup: guardedLookup }),
    }, (res) => {
      const done = (data: Buffer) => resolve({ status: res.statusCode!, headers: res.headers, body: data });
      const redirect = redirects > 0 && res.statusCode! >= 300 && res.statusCode! < 400;
      if (maxBytes === 0 || redirect) {
        done(Buffer.alloc(0));
        return void res.destroy();
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        if ((size += chunk.length) > maxBytes) res.destroy(new Error('The answer is too large'));
      });
      res.on('end', () => done(Buffer.concat(chunks)));
      res.on('error', reject);
      res.on('close', () => reject(new Error('The connection was closed')));
    });
    req.on('error', (error) => reject(signal?.aborted ? new Error('No answer in time') : error));
    req.end(body);
  });
  const { location } = answer.headers;
  if (redirects > 0 && [301, 302, 303, 307, 308].includes(answer.status) && location) {
    const next = URL.parse(location, url);
    if (!next) throw new Error('Invalid redirect');
    return send(app, next.href, { ...options, redirects: redirects - 1 });
  }
  return answer;
}
