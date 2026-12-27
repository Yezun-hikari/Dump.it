import { createServer, type IncomingHttpHeaders } from 'node:http';
import net, { type AddressInfo } from 'node:net';
import type { FastifyInstance } from 'fastify';
import { vi } from 'vitest';
import type { Config } from '../src/config.ts';
import { settle } from '../src/features/messaging/jobs.ts';
import { type Mail, transportFactory } from '../src/mail.ts';
import { startServer } from './helpers.ts';

export interface Received { method: string; path: string; headers: IncomingHttpHeaders; body: Buffer }
export type Answer = { status?: number; headers?: Record<string, string>; body?: string };

/** Local HTTP server that remembers all requests. */
export async function httpStub(answer: (req: Received) => Answer | null | Promise<Answer | null> = () => ({})) {
  const requests: Received[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c)).on('end', async () => {
      const received = { method: req.method!, path: req.url!, headers: req.headers, body: Buffer.concat(chunks) };
      requests.push(received);
      const { status = 200, headers = {}, body = '' } = (await stub.answer(received)) ?? {};
      res.writeHead(status, headers).end(body);
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const stub = { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests, answer, close: () => { server.closeAllConnections(); server.close(); } };
  return stub;
}

/** Only the date is faked, sockets and timers stay real. The date stands still until setTime or pass. */
export const setTime = (iso: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)); };
export const pass = (minutes: number) => vi.setSystemTime(Date.now() + minutes * 60_000);

let servers = 0;
/** Server with mail (collected in `mails`) that may reach the stubs. */
export async function startMessaging(overrides: Partial<Config> = {}) {
  const mails: (Mail & { html: string; headers: Record<string, string> })[] = [];
  const mailbox = { fail: false };
  const sendMail = async (m: (typeof mails)[number]) => { if (mailbox.fail) throw new Error('down'); mails.push(m); };
  vi.spyOn(transportFactory, 'create').mockReturnValue({ sendMail } as never);
  const server = await startServer({ allowPrivateUrls: true, smtpUrl: `smtp://127.0.0.1:1/${++servers}`, publicUrl: 'https://todo.example.org', ...overrides });
  const { ctx } = server.app;
  return { ...server, ctx, mails, mailbox, settle: () => settle(ctx), verify: (id: string) => ctx.db.run('UPDATE user SET email_verified = 1 WHERE id = ?', id) };
}
export const useDevice = (app: FastifyInstance, token: string, endpoint: string, extra: object = {}) =>
  app.inject({ method: 'POST', url: '/api/v1/push/subscriptions', headers: { authorization: `Bearer ${token}` }, payload: { endpoint, kind: 'unifiedpush', ...extra } });

/** A server that talks line by line. `reply` gets each line and writes to the socket itself. */
export async function lineServer(greeting: string, reply: (line: string, socket: net.Socket) => void, create: (listener: (s: net.Socket) => void) => net.Server = net.createServer) {
  const server = create((socket) => {
    let rest = '';
    socket.on('error', () => {}).on('data', (chunk) => {
      const lines = (rest + chunk.toString('latin1')).split('\r\n');
      rest = lines.pop()!;
      for (const line of lines) reply(line, socket);
    });
    socket.write(`${greeting}\r\n`);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  return { port: (server.address() as AddressInfo).port, close: () => server.close() };
}
