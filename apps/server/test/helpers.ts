import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Entity, EntityType, SyncResponse } from '@dumpit/shared';
import { expect } from 'vitest';
import { buildApp } from '../src/app.ts';
import { type Config, loadConfig } from '../src/config.ts';

export const PASSWORD = 'correct horse battery';

export async function startServer(overrides: Partial<Config> = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'dumpit-'));
  const config: Config = { ...loadConfig({}), dataDir, registration: 'open', scryptN: 1024, authRateLimit: 10_000, logLevel: process.env.LOG ?? 'silent', webDist: join(dataDir, 'web'), ...overrides };
  const app = buildApp(config);
  await app.ready();
  return { app, config, stop: async () => { await app.close(); rmSync(dataDir, { recursive: true, force: true }); } };
}

export async function call(app: FastifyInstance, token: string | null, method: string, path: string, payload?: unknown, headers: Record<string, string> = {}) {
  const res = await app.inject({
    method: method as 'GET', url: `/api/v1${path}`, headers: { ...(token && { authorization: `Bearer ${token}` }), ...headers },
    ...(payload !== undefined && { payload: payload as object }),
  });
  const type = String(res.headers['content-type'] ?? '');
  return { status: res.statusCode, body: res.body && type.includes('json') ? res.json() : res.body };
}

/** Keeps a copy of the data like a real client. */
export class Client {
  sync_token = '*';
  readonly data = new Map<string, Entity>();
  last!: SyncResponse;
  readonly app: FastifyInstance;
  readonly token: string;
  readonly id: string;
  readonly email: string;
  constructor(app: FastifyInstance, token: string, id: string, email: string) {
    this.app = app; this.token = token; this.id = id; this.email = email;
  }
  static async register(app: FastifyInstance, name: string, extra: object = {}): Promise<Client> {
    const email = `${name.toLowerCase()}.${randomUUID().slice(0, 6)}@example.org`;
    const res = await call(app, null, 'POST', '/auth/register', { email, name, password: PASSWORD, timezone: 'Europe/Berlin', ...extra });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const client = new Client(app, res.body.token, res.body.user.id, email);
    await client.sync();
    return client;
  }
  /** The same user on another device. */
  device = () => new Client(this.app, this.token, this.id, this.email);
  api = (method: string, path: string, payload?: unknown) => call(this.app, this.token, method, path, payload);
  async sync(...commands: { type: string; args: object; uuid?: string; at?: string }[]): Promise<SyncResponse> {
    const res = await this.api('POST', '/sync', { sync_token: this.sync_token, commands: commands.map((c) => ({ uuid: randomUUID(), ...c })) });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    this.last = res.body as SyncResponse;
    if (this.last.full_sync) this.data.clear();
    for (const { type, id, data } of this.last.changes) {
      if (data) this.data.set(`${type} ${id}`, data);
      else this.data.delete(`${type} ${id}`);
    }
    this.sync_token = this.last.sync_token;
    return this.last;
  }
  /** Runs one command and expects success. */
  async do(type: string, args: object): Promise<void> {
    const { results } = await this.sync({ type, args });
    expect(Object.values(results)).toEqual([{ ok: true }]);
  }
  // Tests read all kinds of fields.
  all = (type: EntityType): any[] => [...this.data].filter(([key]) => key.startsWith(`${type} `)).map(([, e]) => e);
  get = (type: EntityType, id: string): any => this.data.get(`${type} ${id}`);
  get inbox(): string { return this.all('project').find((p) => p.is_inbox && p.owner_id === this.id).id; }
  async project(name = 'Project', extra: object = {}): Promise<string> {
    const id = randomUUID();
    await this.do('project_add', { id, name, ...extra });
    return id;
  }
  async task(content: string, extra: object = {}): Promise<string> {
    const id = randomUUID();
    await this.do('task_add', { id, content, ...extra });
    return id;
  }
}

export async function share(owner: Client, project_id: string, guest: Client, role?: string): Promise<void> {
  const res = await owner.api('POST', `/projects/${project_id}/invite`, { emails: [guest.email], role });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  expect((await guest.api('POST', `/invitations/${res.body.results[0].id}/accept`)).status).toBe(200);
}
export const secretOf = (link: string) => link.slice(link.indexOf('#') + 1);
