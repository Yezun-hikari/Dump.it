import type { AppContext } from '../../context.ts';
import { sendQueuedMail } from './deliver.ts';
import { pollMailbox } from './inbound.ts';
import { sendPush, vapidKeys } from './push.ts';
import { Queue } from './queue.ts';
import { nextScheduled, runSchedule } from './schedule.ts';
import { sendWebhook } from './webhooks.ts';

const MINUTE = 60_000;
const running = new WeakMap<AppContext, Jobs>();

class Jobs {
  readonly queue: Queue;
  readonly #app: AppContext;
  readonly #abort = new AbortController();
  #timer: NodeJS.Timeout | undefined;
  #soon: NodeJS.Immediate | undefined;
  #mail: NodeJS.Timeout | undefined;

  constructor(app: AppContext) {
    this.#app = app;
    this.queue = new Queue(app, { mail: sendQueuedMail, push: sendPush, webhook: sendWebhook });
    // Every write to entities ends here, also those of other parts of the server.
    const notifyClients = app.notify;
    app.notify = (scopes) => {
      notifyClients(scopes);
      if (scopes.length) this.wake();
    };
    this.tick();
    if (app.config.imapUrl && app.config.mailAddress) this.#poll();
  }

  /** After the current transaction, once for many changes. */
  wake(): void {
    if (!this.#abort.signal.aborted) this.#soon ??= setImmediate(() => this.tick());
  }

  tick(): void {
    clearImmediate(this.#soon);
    clearTimeout(this.#timer);
    this.#soon = undefined;
    if (this.#abort.signal.aborted) return;
    let wait = MINUTE; // at least that often, because timers do not follow a changed clock or a sleeping machine
    try {
      runSchedule(this.#app);
      this.queue.pump();
      wait = Math.min(MINUTE, Math.max(nextScheduled(this.#app), 0) - Date.now(), this.queue.nextAt() - Date.now());
    } catch (error) {
      this.#app.log.error(error, 'Background job failed');
    }
    this.#timer = setTimeout(() => this.tick(), Math.max(wait, 200)).unref();
  }

  #poll(): void {
    pollMailbox(this.#app, this.#abort.signal)
      .catch((error: Error) => { if (!this.#abort.signal.aborted) this.#app.log.warn(`Mailbox cannot be read: ${error.message}`); })
      .finally(() => { if (!this.#abort.signal.aborted) this.#mail = setTimeout(() => this.#poll(), MINUTE).unref(); });
  }

  stop(): void {
    this.#abort.abort();
    this.queue.stop();
    clearTimeout(this.#timer);
    clearTimeout(this.#mail);
    clearImmediate(this.#soon);
  }
}

export function startJobs(app: AppContext): () => void {
  vapidKeys(app);
  const jobs = new Jobs(app);
  running.set(app, jobs);
  return () => jobs.stop();
}

/** For what was queued without a change of an entity. */
export const wakeJobs = (app: AppContext) => running.get(app)?.wake();

/** For tests: does everything that is due now and waits for it. */
export async function settle(app: AppContext): Promise<void> {
  const jobs = running.get(app)!;
  jobs.tick();
  await jobs.queue.idle();
}
