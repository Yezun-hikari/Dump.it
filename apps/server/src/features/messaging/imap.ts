import net from 'node:net';
import tls from 'node:tls';

/** Text files at the end of a mail are rarely needed, attachments never: the beginning of a mail is enough. */
const MAX_MAIL = 2 * 1024 * 1024;
const MAX_LINE = 64 * 1024;
const MAX_MAILS = 50;
const SILENCE = 30_000;

/** The few commands of RFC 3501 that a poll needs. */
class Connection {
  #socket: net.Socket;
  #buffer = Buffer.alloc(0);
  #error: Error | undefined;
  #wake = () => {};
  #tag = 0;

  constructor(socket: net.Socket) {
    this.#socket = socket;
    this.#listen();
  }
  #listen(): void {
    const fail = (error: Error) => { this.#error ??= error; this.#wake(); };
    this.#socket.on('data', (chunk: Buffer) => { this.#buffer = Buffer.concat([this.#buffer, chunk]); this.#wake(); });
    this.#socket.on('error', fail);
    this.#socket.on('close', () => fail(new Error('The mail server closed the connection')));
    this.#socket.on('timeout', () => this.#socket.destroy(new Error('No answer from the mail server')));
  }
  async #more(): Promise<void> {
    if (this.#error) throw this.#error;
    // Only while waiting for the server: processing a mail may take longer.
    this.#socket.setTimeout(SILENCE);
    await new Promise<void>((resolve) => { this.#wake = resolve; });
    this.#socket.setTimeout(0);
  }
  async #take(size: number): Promise<Buffer> {
    while (this.#buffer.length < size) await this.#more();
    const part = this.#buffer.subarray(0, size);
    this.#buffer = this.#buffer.subarray(size);
    return part;
  }
  /** One answer. Literals ({n} and n bytes after the line) come separately. */
  async answer(): Promise<{ line: string; literals: Buffer[] }> {
    const literals: Buffer[] = [];
    let line = '';
    for (;;) {
      let end: number;
      while ((end = this.#buffer.indexOf('\r\n')) < 0) {
        if (this.#buffer.length > MAX_LINE) throw new Error('Unexpected answer from the mail server');
        await this.#more();
      }
      line += (await this.#take(end + 2)).toString('latin1', 0, end);
      const size = /\{(\d{1,10})\}$/.exec(line)?.[1];
      if (size === undefined) return { line, literals };
      if (Number(size) > MAX_MAIL + MAX_LINE) throw new Error('Unexpected answer from the mail server');
      literals.push(await this.#take(Number(size)));
    }
  }
  async command(text: string): Promise<{ line: string; literals: Buffer[] }[]> {
    const tag = `a${++this.#tag}`;
    this.#socket.write(`${tag} ${text}\r\n`);
    const answers = [];
    for (;;) {
      const next = await this.answer();
      if (!next.line.startsWith(`${tag} `)) {
        answers.push(next);
        continue;
      }
      // Never the command itself, it may contain the password.
      if (!/^\S+ OK\b/i.test(next.line)) throw new Error(`${text.split(' ')[0]} refused: ${next.line.slice(tag.length + 1, 200)}`);
      return answers;
    }
  }
  async upgrade(options: tls.ConnectionOptions): Promise<void> {
    await this.command('STARTTLS');
    this.#socket.removeAllListeners();
    this.#buffer = Buffer.alloc(0); // whatever came before the encryption is not from the server for sure
    this.#socket = tls.connect({ ...options, socket: this.#socket });
    this.#listen();
  }
  close = () => void this.#socket.destroy();
}

const quote = (text: string) => {
  if (/[\r\n\0]/.test(text)) throw new Error('IMAP_URL contains a line break');
  return `"${text.replace(/["\\]/g, '\\$&')}"`;
};

/** Gives every unread mail to `handle` and marks it as read afterwards. `imaps://` is encrypted from the start, `imap://` as soon as the server offers it. */
export async function readMailbox(address: string, handle: (raw: Buffer) => Promise<void>, signal: AbortSignal, options: tls.ConnectionOptions = {}): Promise<void> {
  const url = new URL(address);
  if (!['imap:', 'imaps:'].includes(url.protocol)) throw new Error('IMAP_URL must start with imaps:// or imap://');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const secure = { ...(!net.isIP(host) && { servername: host }), ...options };
  const connection = new Connection(url.protocol === 'imaps:' ? tls.connect({ ...secure, host, port: Number(url.port || 993) }) : net.connect({ host, port: Number(url.port || 143) }));
  signal.addEventListener('abort', connection.close, { once: true });
  try {
    if (!/^\* OK\b/i.test((await connection.answer()).line)) throw new Error('The mail server refused the connection');
    if (url.protocol === 'imap:' && (await connection.command('CAPABILITY')).some((a) => /\bSTARTTLS\b/i.test(a.line))) await connection.upgrade({ ...secure, host });
    await connection.command(`LOGIN ${quote(decodeURIComponent(url.username))} ${quote(decodeURIComponent(url.password))}`);
    await connection.command(`SELECT ${quote(decodeURIComponent(url.pathname.slice(1)) || 'INBOX')}`);
    const unread = (await connection.command('UID SEARCH UNSEEN')).flatMap((a) => (/^\* SEARCH\b/i.test(a.line) ? a.line.match(/\d+/g) ?? [] : []));
    for (const uid of unread.slice(0, MAX_MAILS)) {
      const mail = (await connection.command(`UID FETCH ${uid} (BODY.PEEK[]<0.${MAX_MAIL}>)`)).flatMap((a) => a.literals)[0];
      if (mail) await handle(mail);
      if (signal.aborted) return;
      await connection.command(`UID STORE ${uid} +FLAGS.SILENT (\\Seen)`);
    }
    await connection.command('LOGOUT');
  } finally {
    signal.removeEventListener('abort', connection.close);
    connection.close();
  }
}
