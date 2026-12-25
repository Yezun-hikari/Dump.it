import { createHmac, randomUUID } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { FileRef, ID } from '@dumpit/shared';
import { knownUsers, type UserRow, visibleScopes } from '../../access.ts';
import type { AppContext } from '../../context.ts';
import { safeEqual } from '../../crypto.ts';
import { now } from '../../db.ts';
import { ApiError, invalid, notFound } from '../../errors.ts';
import { type IdParams, query } from '../../http.ts';
import { publicContent } from '../../routes/sharing.ts';
import { me } from '../../sync.ts';
import { findToken, inHours } from '../../tokens.ts';
import { getUser } from '../../users.ts';

export interface FileRow { id: ID; user_id: ID; name: string; size: number; mime: string; created_at: string; unused_since: string | null }

const MB = 1024 * 1024;
const PICTURE_MB = 4;
const PICTURES = ['image/jpeg', 'image/png', 'image/webp'];
/** Types a browser may show directly. Without a plus sign, so no SVG and no other XML. */
const INLINE = /^(image\/(png|jpeg|gif|webp|avif|bmp)|(audio|video)\/[\w.-]+|application\/pdf)$/;

const folder = (app: AppContext) => join(app.config.dataDir, 'files');
export const filePath = (app: AppContext, id: ID) => join(folder(app), id);

// ---------- storing ----------
function sniffPicture(head: Buffer): string | null {
  const text = head.toString('latin1');
  if (text.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (text.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  return text.startsWith('RIFF') && text.slice(8, 12) === 'WEBP' ? 'image/webp' : null;
}

/** Control characters and the marks that reverse text could disguise the real ending. */
const cleanName = (name: string) => name.replace(/[\x00-\x1f\x7f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').split(/[/\\]/).at(-1)!.trim().slice(-200) || 'file';

/** Unused files disappear after 24 hours, so attach it to a comment. */
export async function saveFile(app: AppContext, user_id: ID, source: Readable, meta: { name: string; mime: string }, picture = false): Promise<FileRow> {
  const max = picture ? PICTURE_MB : app.config.maxUploadMb;
  const id = randomUUID();
  const part = `${filePath(app, id)}.part`;
  let size = 0;
  let head = Buffer.alloc(0);
  const check = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (head.length < 12) head = Buffer.concat([head, chunk]).subarray(0, 12);
      // Too much is read but not stored: a request that is cut off would never get its answer.
      if (size > max * MB) done();
      else done(null, chunk);
    },
    flush: (done) => done(size > max * MB ? new ApiError('limit', `The file is larger than ${max} MB`) : null),
  });
  await mkdir(folder(app), { recursive: true });
  let mime = meta.mime.toLowerCase().split(';')[0]!.trim();
  try {
    await pipeline(source, check, createWriteStream(part, { flags: 'wx' }));
    const found = sniffPicture(head);
    if (picture && !found) throw invalid('Only JPG, PNG and WebP pictures are possible');
    if (found) mime = found;
    else if (PICTURES.includes(mime) || !/^[\w.+-]+\/[\w.+-]+$/.test(mime) || mime.length > 200) mime = 'application/octet-stream';
    await rename(part, filePath(app, id));
  } catch (error) {
    await rm(part, { force: true });
    throw broken(error);
  }
  const row: FileRow = { id, user_id, name: cleanName(meta.name), size, mime, created_at: now(), unused_since: now() };
  app.db.run('INSERT INTO file (id, user_id, name, size, mime, created_at, unused_since) VALUES (?, ?, ?, ?, ?, ?, ?)',
    id, user_id, row.name, size, mime, row.created_at, row.unused_since);
  return row;
}

/** The parser reports a request that was cut off as an error without a status. */
const broken = (error: unknown) => (/unexpected end|terminated early|malformed/i.test((error as Error).message) ? invalid('The upload is incomplete') : error);

/** The first file of a multipart request. */
export async function uploaded(req: FastifyRequest, maxBytes: number) {
  // One byte more than allowed is enough to notice that there is too much.
  const part = await req.file({ throwFileSizeLimit: false, limits: { fileSize: maxBytes + 1, files: 1, fields: 20, fieldSize: 10_000 } }).catch((error) => { throw broken(error); });
  if (!part) throw invalid('The file is missing');
  return part;
}
export async function uploadedBuffer(req: FastifyRequest, maxMb: number): Promise<{ name: string; data: Buffer }> {
  const part = await uploaded(req, maxMb * MB);
  const data = await part.toBuffer().catch((error) => { throw broken(error); });
  if (data.length > maxMb * MB) throw new ApiError('limit', `The file is larger than ${maxMb} MB`);
  return { name: part.filename ?? '', data };
}
async function store(app: AppContext, req: FastifyRequest, picture = false): Promise<FileRow> {
  const part = await uploaded(req, (picture ? PICTURE_MB : app.config.maxUploadMb) * MB);
  return saveFile(app, req.user.id, part.file, { name: part.filename ?? '', mime: part.mimetype }, picture);
}

// ---------- access ----------
/** Whoever sees the comment, the person or the team sees the file; an unused one belongs to its uploader. */
export function readableFile(app: AppContext, user_id: ID, id: unknown): FileRow | undefined {
  const { db } = app;
  const file = typeof id === 'string' ? db.get<FileRow>('SELECT * FROM file WHERE id = ?', id) : undefined;
  if (!file) return undefined;
  const scopes = db.all<{ scope: string }>(
    `SELECT scope FROM entity WHERE type = 'comment' AND deleted = 0 AND json_extract(data, '$.file.id') = ?1
     UNION SELECT scope FROM entity WHERE type = 'workspace' AND deleted = 0 AND json_extract(data, '$.logo_file_id') = ?1`, file.id).map((r) => r.scope);
  const owner = db.get<{ id: ID }>('SELECT id FROM user WHERE avatar_file_id = ?', file.id);
  if (!scopes.length && !owner) return file.user_id === user_id ? file : undefined;
  const visible = visibleScopes(db, user_id);
  const seen = scopes.some((s) => visible.full.includes(s) || visible.guest.includes(s)) || (owner && knownUsers(db, user_id).some((u) => u.id === owner.id));
  return seen ? file : undefined;
}

/** What the server knows about a file replaces what the client claims. Only the length of a recording comes from the client. */
export function fileRef(app: AppContext, user_id: ID, claimed: unknown): FileRef {
  const { id, duration_s } = claimed as Partial<FileRef>;
  const file = readableFile(app, user_id, id);
  if (!file) throw notFound('File');
  return { id: file.id, name: file.name, size: file.size, mime: file.mime, ...(duration_s !== undefined && { duration_s }) };
}
export function mayUseLogo(app: AppContext, user_id: ID, id: unknown): boolean {
  const file = readableFile(app, user_id, id);
  return file !== undefined && PICTURES.includes(file.mime) && file.size <= PICTURE_MB * MB;
}

// ---------- signed links ----------
function sign(app: AppContext, subject: string, user_id: ID, expires: string): string {
  const { value } = app.db.get<{ value: string }>(`SELECT value FROM meta WHERE key = 'link_secret'`)!;
  return createHmac('sha256', value).update(JSON.stringify([subject, user_id, expires])).digest('base64url');
}
/** For <img>, <audio> and downloads, which cannot send a header. Long enough to listen to a recording. */
export function signedToken(app: AppContext, subject: string, user_id: ID) {
  const expires_at = inHours(1);
  const expires = String(Date.parse(expires_at));
  return { token: `${expires}.${user_id}.${sign(app, subject, user_id, expires)}`, expires_at };
}
/** Login of a route with config.public, through ?token= or the usual header. */
export function linkUser(req: FastifyRequest, subject: string, adminSession = false): UserRow {
  const { ctx: app } = req.server;
  const signed = query(req, 'token');
  let user: UserRow | undefined;
  if (signed) {
    const [expires = '', user_id = '', mac = ''] = signed.split('.');
    if (Number(expires) > Date.now() && safeEqual(mac, sign(app, subject, user_id, expires))) user = getUser(app, user_id);
  } else {
    const bearer = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    const found = bearer ? findToken(app, bearer) : undefined;
    if (found && (adminSession ? ['session'] : ['session', 'read', 'write']).includes(found.kind)) user = getUser(app, found.user_id);
  }
  if (!user || user.is_disabled) throw new ApiError('unauthorized', 'Please log in');
  if (adminSession && !user.is_admin) throw new ApiError('forbidden', 'Only for server admins');
  return user;
}

// ---------- sending ----------
export const attachment = (name: string, how = 'attachment') =>
  `${how}; filename="${name.replace(/[^\x20-\x7e]|["\\%]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(Buffer.from(name).toString()).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;

async function sendFile(app: AppContext, req: FastifyRequest, reply: FastifyReply, file: Pick<FileRow, 'id' | 'name' | 'mime'>) {
  const handle = await open(filePath(app, file.id)).catch(() => { throw notFound('File'); });
  const { size } = await handle.stat();
  const inline = INLINE.test(file.mime);
  reply.headers({
    'content-type': inline ? file.mime : 'application/octet-stream', 'content-disposition': attachment(file.name, inline ? 'inline' : 'attachment'), 'accept-ranges': 'bytes',
    // Browsers refuse to show a PDF in a sandbox.
    'content-security-policy': file.mime === 'application/pdf' ? "default-src 'none'; object-src 'self'; style-src 'unsafe-inline'" : "default-src 'none'; media-src 'self'; sandbox",
  });
  // The address holds the token, so nobody else can get this copy out of the browser's cache.
  if (query(req, 'token')) reply.header('cache-control', 'private, max-age=3600');
  let start = 0;
  let end = size - 1;
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    if (range[1]) {
      start = Number(range[1]);
      if (range[2]) end = Math.min(end, Number(range[2]));
    } else start = Math.max(0, size - Number(range[2]));
    if (start > end) {
      await handle.close();
      return reply.code(416).header('content-range', `bytes */${size}`).send();
    }
    reply.code(206).header('content-range', `bytes ${start}-${end}/${size}`);
  }
  reply.header('content-length', end - start + 1);
  if (size === 0 || req.method === 'HEAD') {
    await handle.close();
    return reply.send(Readable.from([])); // for a text Fastify would set the length to 0
  }
  return reply.send(handle.createReadStream({ start, end }));
}

// ---------- routes ----------
/** `api` must have the multipart parser. */
export function fileRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const { db } = app;
  // The address contains a secret, which does not belong into the log.
  const link = { config: { public: true }, logLevel: 'warn' } as const;

  api.post('/files', async (req, reply) => {
    const { id, name, size, mime } = await store(app, req);
    return reply.code(201).send({ id, name, size, mime });
  });
  api.get<IdParams>('/files/:id/token', async (req) => {
    if (!readableFile(app, req.user.id, req.params.id)) throw notFound('File');
    return signedToken(app, `file:${req.params.id}`, req.user.id);
  });
  api.get<IdParams>('/files/:id', link, async (req, reply) => {
    const file = readableFile(app, linkUser(req, `file:${req.params.id}`).id, req.params.id);
    if (!file) throw notFound('File');
    return sendFile(app, req, reply, file);
  });
  api.get<{ Params: { token: string; id: ID } }>('/public/:token/files/:id', link, async (req, reply) => {
    const shown = publicContent(app, req.params.token).comments.find((c) => c.file?.id === req.params.id)?.file;
    if (!shown) throw notFound('File');
    return sendFile(app, req, reply, shown);
  });

  // The file that was replaced is unused from now on and cleaned up later.
  const setAvatar = (user_id: ID, id: ID | null) => {
    db.run('UPDATE user SET avatar_file_id = ? WHERE id = ?', id, user_id);
    app.notify(visibleScopes(db, user_id).full);
    return me(app, user_id);
  };
  api.put('/me/avatar', async (req) => setAvatar(req.user.id, (await store(app, req, true)).id));
  api.delete('/me/avatar', async (req) => setAvatar(req.user.id, null));

  api.put<IdParams>('/workspaces/:id/logo', async (req) => {
    const member = app.store.get('workspace_member', `${req.params.id}:${req.user.id}`);
    if (!member) throw notFound('Workspace');
    if (member.role !== 'admin') throw new ApiError('forbidden', 'Your role in this team does not allow this');
    const { id } = await store(app, req, true);
    app.run(req.user.id, req.client, [{ uuid: randomUUID(), type: 'workspace_update', args: { id: req.params.id, logo_file_id: id } }]);
    return app.store.get('workspace', req.params.id);
  });
}

// ---------- cleaning up ----------
const USED = `id IN (SELECT json_extract(data, '$.file.id') FROM entity WHERE type = 'comment' AND deleted = 0 AND json_extract(data, '$.file.id') IS NOT NULL
  UNION SELECT avatar_file_id FROM user WHERE avatar_file_id IS NOT NULL
  UNION SELECT json_extract(data, '$.logo_file_id') FROM entity WHERE type = 'workspace' AND deleted = 0 AND json_extract(data, '$.logo_file_id') IS NOT NULL)`;

/** Deletes what nothing refers to for 24 hours; until then an edit can be undone. */
export async function cleanFiles(app: AppContext): Promise<void> {
  const { db } = app;
  const limit = inHours(-24);
  const unused = db.transaction(() => {
    db.run(`UPDATE file SET unused_since = NULL WHERE unused_since IS NOT NULL AND ${USED}`);
    db.run(`UPDATE file SET unused_since = ? WHERE unused_since IS NULL AND NOT ${USED}`, now());
    return db.all<{ id: ID }>('DELETE FROM file WHERE unused_since < ? RETURNING id', limit);
  });
  for (const { id } of unused) await rm(filePath(app, id), { force: true });
  // Rests of interrupted uploads.
  const known = new Set(db.all<{ id: ID }>('SELECT id FROM file').map((f) => f.id));
  for (const name of await readdir(folder(app)).catch(() => [])) {
    if (known.has(name)) continue;
    const path = join(folder(app), name);
    const info = await stat(path).catch(() => null);
    if (info && info.mtime.toISOString() < limit) await rm(path, { force: true });
  }
}
