import { join, relative, isAbsolute } from 'node:path';

export const ORIGIN = 'app://dumpit';
const MINUTE = 60_000;
const DAY = 1440 * MINUTE;

/** Path of the requested file inside `root`, or null when the URL points anywhere else. */
export function assetPath(/** @type {string} */ root, /** @type {string} */ url) {
  const { host, pathname } = new URL(url);
  let path;
  try { path = decodeURIComponent(pathname); } catch { return null; }
  if (host !== 'dumpit' || /[\0\\:]/.test(path)) return null;
  const file = join(root, path === '/' ? 'index.html' : path);
  const inside = relative(root, file);
  return inside && !inside.startsWith('..') && !isAbsolute(inside) ? file : null;
}

export const isAppUrl = (/** @type {string} */ url) => url.startsWith(`${ORIGIN}/`);
export const isExternalUrl = (/** @type {string} */ url) => /^(https?|mailto|tel):/i.test(url);
export const deepLink = (/** @type {string[]} */ argv) => argv.find((a) => /^dumpit:/i.test(a) && a.length <= 4000);

/** Arguments come from a web page, so nothing about them is certain. @returns {asserts ok} */
function check(/** @type {unknown} */ ok, /** @type {string} */ name) {
  if (!ok) throw new TypeError(`Invalid ${name}`);
}
export function text(/** @type {unknown} */ value, /** @type {string} */ name, max = 4000) {
  check(typeof value === 'string' && value.length <= max, name);
  return /** @type {string} */ (value);
}
export function route(/** @type {unknown} */ value) {
  const path = text(value, 'route');
  check(path.startsWith('/'), 'route');
  return path;
}
export function count(/** @type {unknown} */ value) {
  check(Number.isInteger(value) && Number(value) >= 0, 'count');
  return Number(value);
}
export function notification(/** @type {any} */ n) {
  return {
    tag: text(n?.tag, 'tag', 200),
    title: text(n.title, 'title'),
    body: n.body == null ? '' : text(n.body, 'body', 20_000),
    route: n.route == null ? '/' : route(n.route),
  };
}
export function reminders(/** @type {unknown} */ list) {
  check(Array.isArray(list) && list.length <= 20_000, 'reminder list');
  return /** @type {any[]} */ (list).map((r) => {
    check(Number.isFinite(r?.at) && Number.isInteger(r.snooze_minutes) && r.snooze_minutes > 0, 'reminder');
    return {
      ...notification(r),
      id: text(r.id, 'id', 200),
      task_id: text(r.task_id, 'task_id', 200),
      at: Number(r.at),
      is_urgent: r.is_urgent === true,
      snooze_minutes: Number(r.snooze_minutes),
      ...(r.snoozed === true && { snoozed: /** @type {const} */ (true) }),
    };
  });
}
/** @typedef {ReturnType<typeof reminders>[number]} Reminder */

// macOS itself uses Control+Space (input source) and Command+Alt+S (sidebar of the Finder).
export const defaultShortcuts = (/** @type {string} */ platform) => (platform === 'darwin'
  ? { quick_add: 'Command+Control+K', ramble: 'Command+Control+R', toggle_app: 'Command+Control+O' }
  : { quick_add: 'Control+Space', ramble: 'Alt+Shift+R', toggle_app: 'Super+Alt+S' });
export const DEFAULT_SHORTCUTS = defaultShortcuts(process.platform);
/** @typedef {keyof typeof DEFAULT_SHORTCUTS} ShortcutId */
export function shortcutId(/** @type {unknown} */ value) {
  check(typeof value === 'string' && Object.hasOwn(DEFAULT_SHORTCUTS, value), 'shortcut');
  return /** @type {ShortcutId} */ (value);
}
/** Without a modifier the shortcut would take a key away from every other program. */
export const isAccelerator = (/** @type {string} */ value) =>
  /^((Command|Cmd|Control|Ctrl|CommandOrControl|CmdOrCtrl|Alt|Option|AltGr|Shift|Super|Meta)\+)+[^+\s]{1,20}$/i.test(value);

/** @typedef {{ x: number; y: number; width: number; height: number }} Bounds */
/** Saved bounds, unless their title bar is no longer reachable because a monitor is gone. */
export function visibleBounds(/** @type {Bounds | undefined} */ b, /** @type {Bounds[]} */ workAreas) {
  return b && workAreas.some((a) => b.x + b.width > a.x + 80 && b.x < a.x + a.width - 80 && b.y >= a.y - 10 && b.y < a.y + a.height - 40)
    ? b : undefined;
}

/** `snoozed` entries are ours; the web app does not know them. */
export class ReminderSchedule {
  /** @type {(Reminder & { snoozed?: true })[]} */ #list = [];
  /** @type {Map<string, number>} */ #fired = new Map();
  /** @type {ReturnType<typeof setTimeout> | undefined} */ #timer;
  #fire;
  #store;
  /** `store` receives the open reminders after every change. */
  constructor(/** @type {(r: Reminder) => void} */ fire, /** @type {(list: Reminder[]) => void} */ store) {
    this.#fire = fire;
    this.#store = store;
  }

  /** Continues with a stored list; what was missed in the last day fires now. */
  restore(/** @type {Reminder[]} */ list) {
    this.#list = list.filter((r) => r.at > Date.now() - DAY);
    this.tick();
  }

  replace(/** @type {Reminder[]} */ list) {
    this.tick(); // after sleep the new list may arrive first and no longer contain what is overdue
    this.#list = [
      ...this.#list.filter((r) => r.snoozed),
      ...list.filter((r) => r.at > Date.now() - MINUTE && !this.#fired.has(`${r.id}@${r.at}`)),
    ];
    this.#store(this.#list);
    this.tick();
  }

  snooze(/** @type {Reminder} */ r) {
    this.#list.push({ ...r, at: Date.now() + r.snooze_minutes * MINUTE, snoozed: true });
    this.#store(this.#list);
    this.tick();
  }

  /** Fires everything due. Call it after the computer slept, because timers stand still meanwhile. */
  tick() {
    clearTimeout(this.#timer);
    const now = Date.now();
    const due = this.#list.filter((r) => r.at <= now);
    this.#list = this.#list.filter((r) => r.at > now);
    if (due.length) this.#store(this.#list);
    for (const [key, at] of this.#fired) if (at < now - MINUTE) this.#fired.delete(key);
    for (const r of due) {
      this.#fired.set(`${r.id}@${r.at}`, r.at);
      this.#fire(r);
    }
    if (!this.#list.length) return;
    // At most a minute, so that a changed system clock is noticed.
    this.#timer = setTimeout(() => this.tick(), Math.min(MINUTE, ...this.#list.map((r) => r.at - now)));
  }
}
