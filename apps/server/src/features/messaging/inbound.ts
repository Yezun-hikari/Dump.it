import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { can, type Command, type ID, LIMITS, nowContext, parseQuickAdd, projectRole, type Task } from '@dumpit/shared';
import { getVisible, knownUsers } from '../../access.ts';
import type { AppContext } from '../../context.ts';
import { sha256 } from '../../crypto.ts';
import { now } from '../../db.ts';
import { ApiError, invalid, notFound, statusOf } from '../../errors.ts';
import { type IdParams, str } from '../../http.ts';
import { quickAddCommands } from '../../routes/rest.ts';
import { recipient } from './deliver.ts';
import { cleanUpMail } from '../assistant/capture.ts';
import { readMailbox } from './imap.ts';
import { addresses, type ParsedMail, parseMail } from './mime.ts';

export const MAIL_ADDRESS_SQL = `
  CREATE TABLE mail_address (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, project_id TEXT, task_id TEXT, token_hash TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, last_used_at TEXT,
    hour INTEGER NOT NULL DEFAULT 0, used INTEGER NOT NULL DEFAULT 0, -- mails within the hour with this number
    CHECK ((project_id IS NULL) <> (task_id IS NULL))
  ) STRICT;
  CREATE INDEX mail_address_user ON mail_address (user_id);
`;
interface MailAddress { id: ID; user_id: ID; project_id: ID | null; task_id: ID | null; created_at: string; last_used_at: string | null; hour: number; used: number }

const MAX_ADDRESSES = 200;
const PER_HOUR = 60;

export const mailInEnabled = ({ config }: AppContext) => Boolean(config.imapUrl && config.mailAddress);
/** Lower-case hex: some mail servers change the case of an address. */
const withToken = (base: string, token: string) => base.replace(/@/, `+${token}@`);

/** Answers of machines, among them our own mails, would otherwise go round in circles. */
function isAutomatic(app: AppContext, { headers, from }: ParsedMail): boolean {
  const first = (name: string) => headers.get(name)?.[0]?.trim().toLowerCase();
  const submitted = first('auto-submitted');
  return (submitted !== undefined && !/^no\b/.test(submitted)) || first('return-path') === '<>' || first('precedence') === 'auto_reply' || headers.has('x-autoreply')
    || [...addresses(app.config.mailFrom), app.config.mailAddress!.toLowerCase()].includes(from.address);
}

/** Everything the envelope or the headers say about the recipient. */
function addressesOf(app: AppContext, mail: ParsedMail): MailAddress[] {
  const [local, domain] = app.config.mailAddress!.toLowerCase().split('@') as [string, string];
  const tokens = new Set<string>();
  for (const name of ['delivered-to', 'x-original-to', 'envelope-to', 'to', 'cc']) {
    for (const address of (mail.headers.get(name) ?? []).slice(0, 20).flatMap(addresses)) {
      if (address.startsWith(`${local}+`) && address.endsWith(`@${domain}`)) tokens.add(address.slice(local.length + 1, -domain.length - 1));
    }
  }
  return [...tokens].slice(0, 20).flatMap((token) => app.db.get<MailAddress>('SELECT * FROM mail_address WHERE token_hash = ?', sha256(token)) ?? []);
}

async function commandsFor(app: AppContext, a: MailAddress, mail: ParsedMail, id: ID): Promise<Command[]> {
  const { store } = app;
  const settings = store.get('user_settings', a.user_id)!;
  const de = settings.lang === 'de';
  const owner = recipient(app, a.user_id)!;
  // The sender can be forged. The secret address is what counts; the name only shows where the text comes from.
  const sender = mail.from.address && mail.from.address !== owner.email.toLowerCase() ? `${de ? 'Von' : 'From'}: ${[mail.from.name, `<${mail.from.address}>`].filter(Boolean).join(' ')}` : '';
  const files = mail.attachments.length ? `${de ? 'Anhänge (nicht gespeichert)' : 'Attachments (not stored)'}: ${mail.attachments.slice(0, 20).join(', ')}` : '';
  const text = mail.text.replace(/\n-- ?\n[^]*$/, '').trimEnd();
  const compose = (max: number, ...parts: string[]) => [...parts, files].filter(Boolean).join('\n\n').slice(0, max);
  const subject = mail.subject.replace(/^(?:\s*(?:fwd?|wg)\s*:)+/i, '').trim();
  if (a.task_id) {
    const content = compose(LIMITS.comment, sender, text) || subject;
    return content ? [{ uuid: randomUUID(), type: 'comment_add', args: { id, task_id: a.task_id, content } }] : [];
  }

  const ctx = nowContext(now(), settings);
  const project = store.get('project', a.project_id!);
  if (!project) throw notFound('Project');
  const members = new Set(store.list('project_member', { project_id: project.id }).map((m) => m.user_id));
  const labels = store.list('label', { user_id: a.user_id });
  // Whoever knows the address reaches this project only, and cannot create labels.
  const options = {
    lang: settings.lang, ctx, smart_date: settings.smart_date, projects: [], sections: store.list('section', { project_id: project.id, is_archived: false }), labels,
    users: members.size > 1 || project.workspace_id ? knownUsers(app.db, a.user_id).filter((u) => members.has(u.id)) : [], default_project_id: project.id,
  };
  const known = new Set(labels.map((l) => l.name));
  const strange = parseQuickAdd(subject, options).tokens.filter((t) => t.kind === 'label' && !known.has(t.text.replace(/^[@＠]/, '').replace(/\\(.)/g, '$1'))).map((t) => t.text);
  const q = parseQuickAdd(subject, { ...options, ignored: strange });
  const name = q.content || subject || (de ? '(kein Betreff)' : '(no subject)');
  const draft = await cleanUpMail(app, a.user_id, { subject, text });
  if (draft) {
    // The text of a stranger must not reach another project, whatever it told the model.
    const here = draft.project_id === project.id;
    return quickAddCommands({
      ...q, content: draft.content, description: compose(LIMITS.task_description, draft.description || text, sender), project: project.id,
      section: (here ? draft.section_id : null) ?? q.section, assignee: (here ? draft.assignee_id : null) ?? q.assignee,
      due: draft.due ?? q.due ?? null, deadline: draft.deadline ?? q.deadline, duration: draft.duration ?? q.duration,
      labels: [...new Set([...q.labels.filter((l) => known.has(l)), ...draft.labels])], priority: q.priority ?? draft.priority,
    }, id, [...known]);
  }
  const long = name.length > LIMITS.task_content;
  return quickAddCommands({
    ...q, labels: q.labels.filter((l) => known.has(l)), project: project.id,
    content: long ? `${name.slice(0, LIMITS.task_content - 1)}…` : name, description: compose(LIMITS.task_description, long ? name : '', q.description, sender, text),
  }, id, [...known]);
}

/** One raw mail. Everything that does not fit is dropped silently: an answer would help spammers and could start a loop. */
export async function receiveMail(app: AppContext, raw: Buffer, signal?: AbortSignal): Promise<void> {
  const mail = parseMail(raw);
  if (isAutomatic(app, mail)) return;
  for (const a of addressesOf(app, mail)) {
    if (!recipient(app, a.user_id)) continue;
    const hour = Math.floor(Date.now() / 3_600_000);
    if (a.hour === hour && a.used >= PER_HOUR) {
      app.log.warn(`Mail address ${a.id} received more than ${PER_HOUR} mails in an hour`);
      continue;
    }
    // The same mail always gets the same id. If the connection broke before it was marked as read, the second attempt ends in a conflict.
    const id = `mail-${createHash('sha256').update(a.id).update(raw).digest('hex').slice(0, 40)}`;
    if (app.store.get(a.task_id ? 'comment' : 'task', id)) continue;
    try {
      const commands = await commandsFor(app, a, mail, id);
      if (signal?.aborted) return; // the database is closed, the mail stays unread
      app.run(a.user_id, 'email', commands, () =>
        app.db.run('UPDATE mail_address SET last_used_at = ?, hour = ?, used = ? WHERE id = ?', now(), hour, a.hour === hour ? a.used + 1 : 1, a.id));
    } catch (error) {
      if (statusOf((error as { code?: string }).code) === undefined) throw error;
      app.log.info(`Mail to address ${a.id} not accepted: ${(error as Error).message}`);
    }
  }
}

export const pollMailbox = (app: AppContext, signal: AbortSignal) => readMailbox(app.config.imapUrl!, async (raw) => {
  try {
    await receiveMail(app, raw, signal);
  } catch (error) {
    // A mail that breaks something would do so again: log it and go on. Trouble with the database is another matter, then it stays unread.
    if ((error as { errcode?: number }).errcode !== undefined) throw error;
    app.log.error(error, 'A mail could not be processed');
  }
}, signal);

export function mailAddressRoutes(api: FastifyInstance): void {
  const { ctx: app } = api;
  const { db, store } = app;

  api.get('/mail-addresses', async (req) => ({ results: db.all('SELECT id, project_id, task_id, created_at, last_used_at FROM mail_address WHERE user_id = ? ORDER BY created_at', req.user.id) }));

  const id = str(200, 1);
  api.post('/mail-addresses', { schema: { body: { type: 'object', properties: { project_id: id, task_id: id }, additionalProperties: false, minProperties: 1, maxProperties: 1 } } }, async (req, reply) => {
    if (!mailInEnabled(app)) throw new ApiError('not_found', 'Tasks by mail are not set up on this server');
    const { project_id = null, task_id = null } = req.body as { project_id?: ID; task_id?: ID };
    const target = task_id ? (getVisible(db, req.user.id, 'task', task_id) as Task | undefined)?.project_id : project_id;
    const role = target && projectRole(store, target, req.user.id);
    if (!role) throw notFound(task_id ? 'Task' : 'Project');
    if (!can(role, task_id ? 'comment' : 'add_task')) throw new ApiError('forbidden', 'Your role in this project does not allow this');
    if (db.get<{ n: number }>('SELECT count(*) AS n FROM mail_address WHERE user_id = ?', req.user.id)!.n >= MAX_ADDRESSES) throw invalid(`At most ${MAX_ADDRESSES} mail addresses`);
    const [row, token] = [randomUUID(), randomBytes(16).toString('hex')];
    db.run('INSERT INTO mail_address (id, user_id, project_id, task_id, token_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)', row, req.user.id, project_id, task_id, sha256(token), now());
    return reply.code(201).send({ id: row, project_id, task_id, address: withToken(app.config.mailAddress!, token) });
  });

  api.delete<IdParams>('/mail-addresses/:id', async (req, reply) => {
    if (!db.run('DELETE FROM mail_address WHERE id = ? AND user_id = ?', req.params.id, req.user.id)) throw notFound('Mail address');
    return reply.code(204).send();
  });
}
