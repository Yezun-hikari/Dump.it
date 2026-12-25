import type { FastifyInstance } from 'fastify';
import { usersOfScopes } from './access.ts';
import { findToken, isLogin } from './tokens.ts';

interface Socket {
  readonly readyState: number;
  send(data: string): void; ping(): void; terminate(): void; close(code: number, reason: string): void;
  on(event: 'message', listener: (data: unknown) => void): void;
  on(event: 'close' | 'pong' | 'error', listener: () => void): void;
}

/** The client sends {"type":"auth","token"} first, because URLs end up in logs. */
export function registerWebSocket(api: FastifyInstance): void {
  const { ctx } = api;
  const clients = new Map<Socket, { user_id: string; token: string; alive: boolean }>();

  ctx.notify = (scopes) => {
    if (!clients.size || !scopes.length) return;
    const users = new Set(usersOfScopes(ctx.db, scopes));
    for (const [socket, client] of clients) {
      if (!users.has(client.user_id)) continue;
      // The session may have been revoked since the connection was opened.
      if (findToken(ctx, client.token)) socket.send('{"type":"changed"}');
      else socket.close(4401, 'unauthorized');
    }
  };

  // Any request can end sessions (logout, password, account, administration): their devices hear about it at once.
  api.addHook('onResponse', async (req, reply) => {
    if (req.method === 'GET' || reply.statusCode >= 400 || req.routeOptions.url?.endsWith('/sync')) return;
    // One look per login: a client may have opened any number of connections.
    const ended = new Set([...new Set(Array.from(clients.values(), (c) => c.token))].filter((token) => !findToken(ctx, token)));
    for (const [socket, client] of clients) if (ended.has(client.token)) socket.close(4401, 'unauthorized');
  });

  api.get('/ws', { websocket: true, config: { public: true } }, (ws) => {
    const socket = ws as unknown as Socket;
    const timeout = setTimeout(() => socket.close(4401, 'unauthorized'), 10_000);
    socket.on('message', (data) => {
      if (clients.has(socket)) return;
      let token: unknown;
      try {
        const message = JSON.parse(String(data));
        if (message?.type === 'auth') token = message.token;
      } catch { /* treated like a wrong token */ }
      const found = typeof token === 'string' ? findToken(ctx, token) : undefined;
      if (!found || !isLogin(found.kind)) return socket.close(4401, 'unauthorized');
      clearTimeout(timeout);
      clients.set(socket, { user_id: found.user_id, token: token as string, alive: true });
      socket.send('{"type":"ready"}');
    });
    socket.on('pong', () => { const client = clients.get(socket); if (client) client.alive = true; });
    socket.on('error', () => socket.terminate());
    socket.on('close', () => { clearTimeout(timeout); clients.delete(socket); });
  });

  // Keeps connections open through proxies and removes dead ones.
  const timer = setInterval(() => {
    for (const [socket, client] of clients) {
      if (!client.alive) { socket.terminate(); continue; }
      client.alive = false;
      socket.ping();
    }
  }, 30_000);
  timer.unref();
  api.addHook('onClose', async () => clearInterval(timer));
}
