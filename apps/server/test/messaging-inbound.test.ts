import tls from 'node:tls';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, share, startServer } from './helpers.ts';
import { httpStub, lineServer } from './messaging-helpers.ts';
import { cert, key } from './messaging-cert.ts';
import { pollMailbox, receiveMail } from '../src/features/messaging/inbound.ts';
import { readMailbox } from '../src/features/messaging/imap.ts';
import { decodeWords, htmlToText, parseMail } from '../src/features/messaging/mime.ts';

const raw = (headers: Record<string, string>, body = '') => Buffer.from(`${Object.entries(headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n${body}`);

describe('MIME', () => {
  it('decodes headers', () => {
    expect(decodeWords('=?utf-8?Q?Gr=C3=BC=C3?= =?UTF-8?Q?=9Fe_aus?= =?iso-8859-1?B?S/ZsbiE=?= x')).toBe('Grüße ausKöln! x');
    expect(decodeWords('=?nonsense?Q?a=FF?= =?utf-8?X?b?=')).toMatch(/^aÿ /);
    const m = parseMail(raw({ From: '"Müller, Eva" <Eva@Example.org>', Subject: 'a\r\n b' }));
    expect(m).toMatchObject({ from: { name: 'Müller, Eva', address: 'eva@example.org' }, subject: 'a b', text: '' });
  });
  it('finds the text in nested parts and names the attachments', () => {
    const m = parseMail(raw({ 'Content-Type': 'multipart/mixed; boundary="a b"' }, [
      'preamble', '--a b', 'Content-Type: multipart/alternative; boundary=in', '', '--in', 'Content-Type: text/plain; charset=iso-8859-1', 'Content-Transfer-Encoding: quoted-printable', '', 'K=F6ln ist sch=', '=F6n', '--in',
      'Content-Type: text/html', '', '<p>other</p>', '--in--', '--a b', "Content-Disposition: attachment; filename*=utf-8''R%C3%A4t.pdf", 'Content-Transfer-Encoding: base64', '', 'AAAA', '--a b', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '', Buffer.from('Fuß').toString('base64'), '--a b--', 'epilogue',
    ].join('\r\n')));
    expect(m.text).toBe('Köln ist schön\nFuß');
    expect(m.attachments).toEqual(['Rät.pdf']);
  });
  it('turns HTML into text', () => {
    expect(htmlToText('<style>p{}</style><p>Hi &amp; <b>you</b> &#228;&#x1F600;</p><script>alert("<p>")</script><ul><li>a<li>b</ul><!-- x > y -->end').trim()).toBe('Hi & you ä😀\n\n\n- a\n- b\nend');
  });
  it('is quick with hostile input', () => {
    const started = performance.now();
    const mb = 1_000_000;
    for (const body of [' '.repeat(2 * mb), '<style>'.repeat(mb / 4), '<'.repeat(2 * mb), '=?a?Q?'.repeat(mb / 4), '='.repeat(mb), '\n--x'.repeat(mb / 4)]) {
      for (const type of ['text/html', 'text/plain', 'multipart/mixed; boundary=x']) parseMail(raw({ 'Content-Type': type, 'Content-Transfer-Encoding': 'quoted-printable' }, body));
      parseMail(raw({ From: body.replaceAll('\n', ' '), Subject: body.replaceAll('\n', ' '), To: body.replaceAll('\n', ' ') }));
    }
    let nested = 'x';
    for (let i = 0; i < 50; i++) nested = `Content-Type: multipart/mixed; boundary=b${i}\r\n\r\n--b${i}\r\n${nested}\r\n--b${i}--`;
    parseMail(Buffer.from(nested));
    expect(performance.now() - started).toBeLessThan(5000);
  });
});

describe('tasks by mail', () => {
  let s: Awaited<ReturnType<typeof startServer>>;
  let ann: Client, bob: Client, project: string, address: string;
  // The mailbox itself is not polled: port 1 is closed.
  beforeAll(async () => {
    s = await startServer({ imapUrl: 'imap://u:p@127.0.0.1:1', mailAddress: 'Todo@Example.org' });
    [ann, bob] = [await Client.register(s.app, 'Ann'), await Client.register(s.app, 'Bob')];
    project = await ann.project('Mail');
    await share(ann, project, bob);
    await ann.do('label_add', { id: 'l1', name: 'work' });
    ({ body: { address } } = await ann.api('POST', '/mail-addresses', { project_id: project }));
  });
  afterAll(() => s.stop());
  const send = (headers: Record<string, string>, body = 'Body') => receiveMail(s.app.ctx, raw({ From: 'Eve <eve@example.net>', To: address, ...headers }, body));
  const tasks = async () => { await ann.sync(); return ann.all('task'); };

  it('makes a task from subject and text', async () => {
    expect(address).toMatch(/^Todo\+[0-9a-f]{32}@Example\.org$/);
    await send({ Subject: 'Fwd: Offer p1 @work @unknown 2027-03-01 #Inbox +Bob' }, 'Line 1\r\n\r\n-- \r\nSignature');
    const [task] = await tasks();
    expect(task).toMatchObject({ project_id: project, priority: 1, labels: ['work'], due: { date: '2027-03-01' }, assignee_id: bob.id, description: 'From: Eve <eve@example.net>\n\nLine 1' });
    expect(task.content).toBe('Offer @unknown #Inbox');
  });
  it('works with Delivered-To, without subject, with a very long subject, and once per mail', async () => {
    const before = (await tasks()).length;
    const mail = { To: 'list@example.org', 'Delivered-To': address.toUpperCase(), Subject: '' };
    await send(mail);
    await send(mail);
    await send({ Subject: 'x'.repeat(900) });
    const fresh = (await tasks()).slice(before);
    expect(fresh.map((t) => t.content.length)).toEqual(['(no subject)'.length, 500]);
    expect(fresh[1].description.startsWith('x'.repeat(900))).toBe(true);
  });
  it('drops answers of machines, own mails, wrong and revoked addresses', async () => {
    const before = (await tasks()).length;
    await send({ 'Auto-Submitted': 'auto-replied', Subject: 'a' });
    await send({ 'Return-Path': '<>', Subject: 'b' });
    await send({ From: 'todo@example.org', Subject: 'c' });
    await send({ From: 'Dump.it <dumpit@localhost>', Subject: 'd' });
    await send({ To: `todo+${'0'.repeat(32)}@example.org`, Subject: 'e' });
    await send({ To: address.replace('Example.org', 'example.com'), Subject: 'f' });
    const { id, address: old } = (await ann.api('POST', '/mail-addresses', { project_id: project })).body;
    expect((await bob.api('DELETE', `/mail-addresses/${id}`)).status).toBe(404);
    expect((await ann.api('DELETE', `/mail-addresses/${id}`)).status).toBe(204);
    await send({ To: old, Subject: 'g' });
    expect((await tasks()).length).toBe(before);
    expect(JSON.stringify([s.app.ctx.db.all('SELECT * FROM mail_address'), (await ann.api('GET', '/mail-addresses')).body])).not.toContain(address.slice(5, 37));
  });
  it('comments on a task and stops with the membership', async () => {
    const task = await ann.task('T', { project_id: project });
    const { address: to } = (await bob.api('POST', '/mail-addresses', { task_id: task })).body;
    await send({ To: to, From: bob.email, Subject: 'Re: T' }, 'My answer');
    await ann.sync();
    expect(ann.all('comment')).toMatchObject([{ task_id: task, author_id: bob.id, content: 'My answer' }]);
    await ann.do('project_member_remove', { id: project, user_id: bob.id });
    await send({ To: to, Subject: 'Re: T' }, 'Second');
    await ann.sync();
    expect(ann.all('comment')).toHaveLength(1);
    expect((await bob.api('POST', '/mail-addresses', { task_id: task })).status).toBe(404);
    expect((await bob.api('POST', '/mail-addresses', { project_id: project })).status).toBe(404);
  });
  it('limits the number per hour', async () => {
    const { address: to } = (await ann.api('POST', '/mail-addresses', { project_id: project })).body;
    const before = (await tasks()).length;
    for (let i = 0; i < 65; i++) await send({ To: to, Subject: `n${i}` });
    expect((await tasks()).length - before).toBe(60);
  });
  it('lets the AI tidy up, but only inside the project of the address', async () => {
    const other = await ann.project('Other');
    let draft: object | null = { content: 'Send the offer', description: 'Until noon', project: 'Other', labels: ['work'] };
    const ai = await httpStub(() => (draft ? { body: JSON.stringify({ choices: [{ message: { content: JSON.stringify({ tasks: [draft] }) } }] }) } : { status: 500 }));
    Object.assign(s.config, { aiBaseUrl: ai.url, aiModel: 'm' });
    try {
      await send({ Subject: 'Offer?? p2' });
      expect((await tasks()).at(-1)).toMatchObject({ content: 'Send the offer', project_id: project, priority: 2, labels: ['work'], description: 'Until noon\n\nFrom: Eve <eve@example.net>' });
      draft = null;
      await send({ Subject: 'Fallback' });
      expect((await tasks()).at(-1)).toMatchObject({ content: 'Fallback', project_id: project });
      expect((await tasks()).some((t) => t.project_id === other)).toBe(false);
    } finally {
      Object.assign(s.config, { aiBaseUrl: null, aiModel: null });
      ai.close();
    }
  });
  it('is off without a mailbox', async () => {
    const plain = await startServer();
    const c = await Client.register(plain.app, 'C');
    expect((await c.api('POST', '/mail-addresses', { project_id: c.inbox })).status).toBe(404);
    await plain.stop();
  });

  describe('IMAP', () => {
    /** Two mails; the second one stays unread until it is stored as read. */
    const mailbox = (mails: Buffer[], capability = 'IMAP4rev1') => {
      const seen = new Set<number>();
      const commands: string[] = [];
      const reply = (line: string, socket: { write(data: string | Buffer): unknown }) => {
        const [tag, command, ...rest] = line.split(' ');
        commands.push(line.slice(tag!.length + 1));
        if (command === 'CAPABILITY') socket.write(`* CAPABILITY ${capability}\r\n`);
        if (command === 'LOGIN' && line.slice(tag!.length + 1) !== 'LOGIN "us\\"er" "p@ss"') return void socket.write(`${tag} NO wrong\r\n`);
        if (rest[0] === 'SEARCH') socket.write(`* SEARCH ${mails.map((_, i) => i + 1).filter((i) => !seen.has(i)).join(' ')}\r\n`);
        const uid = Number(rest[1]);
        if (rest[0] === 'FETCH') { socket.write(`* ${uid} FETCH (UID ${uid} BODY[]<0> {${mails[uid - 1]!.length}}\r\n`); socket.write(mails[uid - 1]!); socket.write(')\r\n'); }
        if (rest[0] === 'STORE') seen.add(uid);
        socket.write(`${tag} OK done\r\n`);
      };
      return { seen, commands, reply };
    };
    const signal = new AbortController().signal;

    it('reads unread mails and marks them', async () => {
      const box = mailbox([raw({ To: address, Subject: 'By IMAP' }, 'a1 OK {5}\r\nü'), raw({ Subject: 'spam' })]);
      const server = await lineServer('* OK hi', box.reply);
      const config = { ...s.config, imapUrl: `imap://us%22er:p%40ss@127.0.0.1:${server.port}` };
      const app = Object.assign(Object.create(s.app.ctx), { config });
      await pollMailbox(app, signal);
      expect([...box.seen]).toEqual([1, 2]);
      expect((await tasks()).at(-1)).toMatchObject({ content: 'By IMAP', description: 'a1 OK {5}\nü' });
      await pollMailbox(app, signal);
      expect(box.commands.filter((c) => c.startsWith('UID FETCH'))).toHaveLength(2);
      app.config = { ...config, imapUrl: `imap://x:secret@127.0.0.1:${server.port}` };
      await expect(pollMailbox(app, signal)).rejects.toThrow(/^LOGIN refused: NO wrong$/);
      server.close();
    });
    it('speaks TLS from the start and by STARTTLS, and refuses a wrong certificate', async () => {
      const box = mailbox([]);
      const server = await lineServer('* OK hi', box.reply, (listener) => tls.createServer({ key, cert }, listener) as never);
      const url = `imaps://us%22er:p%40ss@localhost:${server.port}/Todo%20box`;
      await readMailbox(url, async () => {}, signal, { ca: cert });
      expect(box.commands).toContain('SELECT "Todo box"');
      await expect(readMailbox(url, async () => {}, signal)).rejects.toThrow(/self.signed/i);
      server.close();

      const inner = mailbox([], 'IMAP4rev1 STARTTLS');
      let encrypted = 0;
      const plain = await lineServer('* OK hi', (line, socket) => {
        if (!line.endsWith('STARTTLS')) return inner.reply(line, socket);
        socket.write(`${line.split(' ')[0]} OK go\r\n* 9 FETCH injected\r\n`);
        socket.removeAllListeners('data');
        const secure = new tls.TLSSocket(socket, { isServer: true, key, cert });
        let rest = '';
        secure.on('error', () => {}).on('data', (d) => { const lines = (rest + d).split('\r\n'); rest = lines.pop()!; for (const l of lines) { encrypted++; inner.reply(l, secure); } });
      });
      await readMailbox(`imap://us%22er:p%40ss@localhost:${plain.port}`, async () => {}, signal, { ca: cert });
      // Only CAPABILITY went over the line in clear, and the line sent together with the answer was ignored.
      expect(inner.commands).toHaveLength(encrypted + 1);
      expect(inner.commands).toContain('LOGOUT');
      plain.close();
    });
    it('ends when the server stops', async () => {
      const server = await lineServer('* OK hi', () => {});
      const abort = new AbortController();
      const reading = readMailbox(`imap://a:b@127.0.0.1:${server.port}`, async () => {}, abort.signal);
      setTimeout(() => abort.abort(), 50);
      await expect(reading).rejects.toThrow('closed');
      server.close();
    });
  });
});
