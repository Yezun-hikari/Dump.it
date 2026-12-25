import { copyFile, link, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { backup, DatabaseSync } from 'node:sqlite';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../../context.ts';
import { MIGRATION_COUNT, now } from '../../db.ts';
import { notFound } from '../../errors.ts';
import type { IdParams } from '../../http.ts';
import { attachment, filePath, linkUser, signedToken } from './files.ts';
import { writeZip, type ZipInput, ZipReader } from './zip.ts';

const KEEP = 21;
const DB_FILE = 'dumpit.db';
const ID = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z$/;
const FILE_ID = /^[0-9a-f-]{36}$/;

interface Info { id: string; created_at: string; size: number; files: number }

const root = (app: AppContext) => join(app.config.dataDir, 'backups');
const revision = (app: AppContext) => app.db.get<{ value: number }>(`SELECT value FROM meta WHERE key = 'rev'`)!.value;

/** Files never change, so a second name for the same data is enough and needs no space. */
async function linkOrCopy(from: string, to: string): Promise<void> {
  await link(from, to).catch((error) => {
    if (error.code === 'ENOENT') throw error;
    return copyFile(from, to);
  });
}

// ---------- creating ----------
export async function createBackup(app: AppContext): Promise<Info> {
  const created_at = now();
  const id = created_at.replace(/[:.]/g, '-');
  const target = join(root(app), id);
  const part = `${target}.part`; // renamed at the end, so an interrupted backup never looks complete
  const rev = revision(app);
  await mkdir(join(part, 'files'), { recursive: true });
  try {
    await backup(app.db.raw, join(part, DB_FILE));
    const copy = new DatabaseSync(join(part, DB_FILE));
    let files: { id: string; size: number }[];
    try {
      copy.exec('PRAGMA journal_mode = DELETE'); // one file, without -wal and -shm next to it
      files = copy.prepare('SELECT id, size FROM file').all() as typeof files;
    } finally {
      copy.close();
    }
    let size = statSync(join(part, DB_FILE)).size;
    for (const file of files) {
      try {
        await linkOrCopy(filePath(app, file.id), join(part, 'files', file.id));
        size += file.size;
      } catch (error) {
        // Only unused files are ever deleted, so the backup does not need it.
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        app.log.warn(`Backup: file ${file.id} is missing`);
      }
    }
    const info: Info = { id, created_at, size, files: files.length };
    await writeFile(join(part, 'backup.json'), JSON.stringify(info));
    await rename(part, target);
    app.db.run(`INSERT INTO meta VALUES ('backup_rev', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, rev);
    for (const old of (await list(app)).slice(KEEP)) await rm(join(root(app), old.id), { recursive: true, force: true });
    return info;
  } catch (error) {
    await rm(part, { recursive: true, force: true });
    throw error;
  }
}

/** Newest first. */
async function list(app: AppContext): Promise<Info[]> {
  const names = (await readdir(root(app)).catch(() => [])).filter((name) => ID.test(name)).sort().reverse();
  return Promise.all(names.map(async (id) => JSON.parse(await readFile(join(root(app), id, 'backup.json'), 'utf8')) as Info));
}

export async function dailyBackup(app: AppContext): Promise<void> {
  const [newest] = await list(app);
  if (newest && newest.created_at.slice(0, 10) >= now().slice(0, 10)) return;
  const done = app.db.get<{ value: number }>(`SELECT value FROM meta WHERE key = 'backup_rev'`)?.value ?? 0;
  if (revision(app) !== done) await createBackup(app);
}
/** What a crash left behind. */
export async function removeUnfinished(app: AppContext): Promise<void> {
  for (const name of await readdir(root(app)).catch(() => [])) if (name.endsWith('.part')) await rm(join(root(app), name), { recursive: true, force: true });
}

export function backupRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const admin = { config: { admin: true } };
  const find = (id: string) => {
    if (!ID.test(id) || !existsSync(join(root(app), id))) throw notFound('Backup');
    return join(root(app), id);
  };
  api.get('/backups', admin, async () => ({ results: await list(app) }));
  api.post('/backups', admin, async (_req, reply) => reply.code(201).send(await createBackup(app)));
  api.get<IdParams>('/backups/:id/token', admin, async (req) => {
    find(req.params.id);
    return signedToken(app, `backup:${req.params.id}`, req.user.id);
  });
  api.get<IdParams>('/backups/:id', { config: { public: true }, logLevel: 'warn' }, async (req, reply) => {
    linkUser(req, `backup:${req.params.id}`, true);
    const folder = find(req.params.id);
    const files = await readdir(join(folder, 'files'));
    const inputs: ZipInput[] = [
      ...['backup.json', DB_FILE].map((name) => ({ name, path: join(folder, name) })), ...files.map((name) => ({ name: `files/${name}`, path: join(folder, 'files', name) })),
    ];
    return reply.headers({ 'content-type': 'application/zip', 'content-disposition': attachment(`dumpit-${req.params.id}.zip`) }).send(Readable.from(writeZip(inputs)));
  });
}

// ---------- restoring ----------
const USAGE = `Usage: node src/main.ts restore <backup.zip or folder in backups> [--force]`;

/** Fails while a server has the database open, and leaves everything in one file. */
function lockCheck(path: string): void {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA busy_timeout = 0; PRAGMA journal_mode = DELETE');
  } catch (error) {
    // A damaged database is a good reason to restore, so only "busy" counts.
    if (((error as { errcode?: number }).errcode ?? 0) % 256 === 5) throw new Error('The server is still running. Stop it first.');
  } finally {
    db.close();
  }
}

/** Replaces the data in `dataDir` by a backup. Returns what to tell the user. */
export async function restore(dataDir: string, source: string | undefined, force: boolean): Promise<string> {
  if (!source || !existsSync(source)) throw new Error(source ? `${source} does not exist` : USAGE);
  const current = join(dataDir, DB_FILE);
  const hasData = existsSync(current);
  if (hasData && !force) throw new Error(`${resolve(dataDir)} already contains data. Repeat with --force to replace it; the old data is kept in a separate folder.`);
  if (hasData) lockCheck(current);

  const stamp = now().replace(/[:.]/g, '-');
  const part = join(dataDir, `restore-${stamp}.part`);
  await mkdir(join(part, 'files'), { recursive: true });
  try {
    if (statSync(source).isDirectory()) {
      await copyFile(join(source, DB_FILE), join(part, DB_FILE));
      for (const name of await readdir(join(source, 'files'))) if (FILE_ID.test(name)) await linkOrCopy(join(source, 'files', name), join(part, 'files', name));
    } else {
      const zip = new ZipReader(source, 10_000_000);
      try {
        for (const entry of zip.entries) {
          const id = /^files\/(.*)$/.exec(entry.name)?.[1];
          if (entry.name === DB_FILE) await zip.extract(entry, join(part, DB_FILE));
          else if (id !== undefined && FILE_ID.test(id)) await zip.extract(entry, join(part, 'files', id));
          else if (entry.name !== 'backup.json') throw new Error(`This is not a backup of Dump.it, it contains ${JSON.stringify(entry.name.slice(0, 200))}`);
        }
      } finally {
        zip.close();
      }
    }
    if (!existsSync(join(part, DB_FILE))) throw new Error('This is not a backup of Dump.it, the database is missing');
    checkDatabase(join(part, DB_FILE));

    const old = join(dataDir, `before-restore-${stamp}`);
    const replaced = [DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`, 'files'].filter((name) => existsSync(join(dataDir, name)));
    if (replaced.length) await mkdir(old);
    try {
      for (const name of replaced) await rename(join(dataDir, name), join(old, name));
      await rename(join(part, 'files'), join(dataDir, 'files'));
      await rename(join(part, DB_FILE), current);
    } catch (error) {
      throw new Error(`The backup could not be put in place: ${(error as Error).message}. ${replaced.length ? `The old data is in ${resolve(old)}.` : ''}`);
    }
    return `Restored. Everybody has to log in again.${replaced.length ? ` The old data is in ${resolve(old)}, delete it when everything works.` : ''}`;
  } finally {
    await rm(part, { recursive: true, force: true });
  }
}

function checkDatabase(path: string): void {
  const db = new DatabaseSync(path);
  try {
    const { user_version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
    const { integrity_check } = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
    if (integrity_check !== 'ok') throw new Error(integrity_check);
    if (user_version > MIGRATION_COUNT) throw new Error('it was created by a newer version of Dump.it');
    // Clients know changes that no longer exist. Tokens from before this number make them load everything again.
    const { value } = db.prepare(`UPDATE meta SET value = value + 1000000000 WHERE key = 'rev' RETURNING value`).get() as { value: number };
    db.prepare(`INSERT INTO meta VALUES ('min_sync_token', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`).run(value);
    // The backup still knows sessions and API tokens that were revoked since.
    db.exec('DELETE FROM token');
    db.exec('PRAGMA journal_mode = DELETE');
  } catch (error) {
    throw new Error(`The database in the backup cannot be used: ${(error as Error).message}`);
  } finally {
    db.close();
  }
}
