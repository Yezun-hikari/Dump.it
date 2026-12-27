// Runs the packaged app with its own user data folder. Usage: node test/smoke.js [<Dump.it.exe>] [--real]
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { _electron } from 'playwright-core';
import { DEFAULT_SHORTCUTS } from '../src/lib.js';

const MAC = process.platform === 'darwin';
const exe = resolve(process.argv.slice(2).find((a) => !a.startsWith('--'))
  ?? `test/release/${MAC ? 'mac-universal/Dump.it.app/Contents/MacOS/Dump.it' : 'win-unpacked/Dump.it.exe'}`);
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const real = process.argv.includes('--real'); // the page is the web app instead of test/stub
// On Windows Electron creates both for its notifications. An installed Dump.it keeps its own.
const startMenu = join(process.env.APPDATA ?? '', 'Microsoft/Windows/Start Menu/Programs/Dump.it.lnk');
const activator = 'HKCU\\Software\\Classes\\CLSID\\{0B0C1F0E-6C0B-4B7E-9C55-0D7B5A1F2E64}';
if (!MAC && existsSync(startMenu)) throw new Error('Dump.it is installed here; the test would change its Start menu entry');
const data = mkdtempSync(join(MAC ? realpathSync(tmpdir()) : tmpdir(), 'dumpit-smoke-'));
const launch = (/** @type {string[]} */ ...args) =>
  _electron.launch({ executablePath: exe, args: [`--user-data-dir=${data}`, ...args], timeout: 20_000 });
async function until(/** @type {() => Promise<unknown>} */ probe, /** @type {string} */ what) {
  for (let i = 0; i < 100; i++) {
    if (await probe()) return;
    await sleep(50);
  }
  assert.fail(`Timeout: ${what}`);
}
const step = (/** @type {string} */ name) => console.log('ok', name);

let app = await launch('dumpit://task?id=1');
try {
  let page = await app.firstWindow();
  /** @type {string[]} */
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.waitForLoadState();
  const visible = (index = 0) => app.evaluate(({ BrowserWindow }, i) => !!BrowserWindow.getAllWindows().toSorted((a, b) => a.id - b.id)[i]?.isVisible(), index);
  const windowCount = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
  const calls = (/** @type {string} */ code) => page.evaluate(code);

  assert.equal(await app.evaluate(({ app: a }) => a.getPath('userData')), data);
  assert.ok(page.url().startsWith('app://dumpit/'));
  assert.deepEqual(await calls('[isSecureContext, typeof require, typeof process, dumpitNative.kind, dumpitNative.version]'), [true, 'undefined', 'undefined', 'desktop', version]);
  assert.match(await page.evaluate(async () => (await fetch('/')).headers.get('content-security-policy') ?? ''), /script-src 'self'/);
  assert.deepEqual(await calls(`Promise.all(['/..%2f..%2fpackage.json', '/..%5cpackage.json', '/missing.js'].map((u) => fetch(u).then((r) => r.status)))`), [404, 404, 404]);
  await until(() => visible(), 'main window visible');
  if (real) await page.screenshot({ path: join(tmpdir(), 'dumpit-desktop.png') });
  step('start, scheme, isolation');

  if (!real) {
    assert.equal(await calls('getComputedStyle(document.querySelector("h1")).color'), 'rgb(1, 124, 89)');
    const events = () => page.evaluate('events.filter(([name]) => name !== "resume")');
    assert.deepEqual(await events(), [['open', 'dumpit://task?id=1']]);
    step('cold start by link');

    const second = spawn(exe, [`--user-data-dir=${data}`, 'dumpit://today'], { stdio: 'ignore' });
    await new Promise((done) => second.on('exit', done));
    await until(async () => (await events()).length === 2, 'link of the second instance');
    step('single instance hands over the link');

    // Notifications are recorded, not shown, so that they can be clicked.
    await app.evaluate(({ Notification }) => {
      const g = /** @type {any} */ (globalThis);
      g.toasts = [];
      g.realShow = Notification.prototype.show;
      Notification.prototype.show = function () { g.toasts.push(this); };
    });
    await calls(`dumpitNative.scheduleReminders([{ id: 'r', at: Date.now() + 400, tag: 'r', title: 'Reminder', route: '/today?task=1', task_id: '1', is_urgent: false, snooze_minutes: 10 }])`);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
    await until(async () => !await visible(), 'hidden in the tray');
    assert.equal(await windowCount(), 1);
    const toastCount = () => app.evaluate(() => /** @type {any} */ (globalThis).toasts.length);
    await until(async () => await toastCount() === 1, 'reminder in the tray');
    await app.evaluate(() => { const [toast] = /** @type {any} */ (globalThis).toasts; toast.emit('action', { actionIndex: 1 }); });
    await until(async () => (await events()).length === 3, 'snooze');
    assert.equal(await visible(), false);
    await app.evaluate(() => { const [toast] = /** @type {any} */ (globalThis).toasts; toast.emit('click', {}); });
    await until(async () => (await events()).length === 4, 'click');
    assert.equal(await visible(), true);
    const [snooze, click] = (await events()).slice(2);
    assert.equal(snooze[1].action, 'snooze');
    assert.equal(JSON.parse(readFileSync(join(data, 'reminders.json'), 'utf8'))[0].snoozed, true);
    assert.deepEqual(click, ['open', '/today?task=1']);
    step('close to tray, reminder there, snooze, click route');

    await calls(`dumpitNative.scheduleReminders([{ id: 's', at: Date.now() + 1000, tag: 's', title: 'S', task_id: '1', is_urgent: true, snooze_minutes: 5 }])`);
    await app.evaluate(({ powerMonitor }) => { const now = Date.now; Date.now = () => now() + 3_600_000; powerMonitor.emit('resume'); Date.now = now; });
    assert.equal(await toastCount(), 3); // with the snoozed one
    step('missed reminder fires on resume');

    if (MAC) {
      await app.evaluate(({ app: a, BrowserWindow }) => { BrowserWindow.getAllWindows()[0]?.close(); a.emit('activate', {}, false); });
      assert.equal(await visible(), true);
      await app.evaluate(({ app: a }) => { a.emit('open-url', {}, 'dumpit://inbox'); });
      await until(async () => JSON.stringify(await events()).includes('dumpit://inbox'), 'open-url');
      await calls('dumpitNative.setBadge(3)');
      assert.equal(await app.evaluate(({ app: a }) => a.getBadgeCount()), 3);
      step('Dock click, link while running, Dock badge');
    }

    const failed = await app.evaluate(async ({ Notification }) => {
      Notification.prototype.show = /** @type {any} */ (globalThis).realShow;
      const toast = new Notification({ id: 'smoke', title: 'Dump.it', body: 'Smoke test' });
      return new Promise((done) => {
        toast.on('show', () => { toast.close(); done(null); });
        toast.on('failed', (_, error) => done(error));
        setTimeout(() => done('no event'), 5000);
        toast.show();
      });
    });
    console.log(failed === null ? 'ok real notification' : `INFO real notification: ${failed}`);

    for (const bad of [`dumpitNative.setBadge('1')`, `dumpitNative.openWindow('https://example.org')`, `dumpitNative.notify({})`]) await calls(`void ${bad}`);
    await sleep(200);
    assert.equal(await windowCount(), 1);
    await app.evaluate(({ shell }) => { const g = /** @type {any} */ (globalThis); g.external = []; shell.openExternal = async (url) => { g.external.push(url); }; });
    await calls(`dumpitNative.openExternal('file:///C:/Windows/notepad.exe'); dumpitNative.openExternal('https://example.org/a'); window.open('https://example.org/b'); location.href = 'https://example.org/c';`);
    await until(() => app.evaluate(() => /** @type {any} */ (globalThis).external.length === 3), 'external links');
    assert.ok(page.url().startsWith('app://dumpit/'));
    assert.deepEqual(await app.evaluate(() => /** @type {any} */ (globalThis).external.map((/** @type {string} */ u) => u.at(-1)).toSorted()), ['a', 'b', 'c']);
    step('argument checks, external links, navigation lock');
  }

  await calls('dumpitNative.setBadge(7)');
  const defaults = await calls('dumpitNative.getGlobalShortcuts()');
  assert.deepEqual(defaults, DEFAULT_SHORTCUTS);
  console.log('registered', await app.evaluate(({ globalShortcut }, list) => list.map((a) => globalShortcut.isRegistered(a)), Object.values(defaults)));
  assert.equal(await calls(`dumpitNative.setGlobalShortcut('quick_add', 'Control+Alt+Shift+F11')`), true);
  assert.equal(await calls(`dumpitNative.setGlobalShortcut('ramble', 'Control+Alt+Shift+F11')`), false);
  assert.equal(await calls(`dumpitNative.setGlobalShortcut('ramble', 'Q')`), false);
  assert.equal(await calls(`dumpitNative.setGlobalShortcut('toggle_app', null)`), true);
  assert.deepEqual(await calls('dumpitNative.getGlobalShortcuts()'), { quick_add: 'Control+Alt+Shift+F11', ramble: DEFAULT_SHORTCUTS.ramble, toggle_app: null });
  step('shortcuts, conflict, badge');

  const quickAdd = app.waitForEvent('window');
  // Simulated key presses do not reach global shortcuts while the PC is locked, so the registered callback runs.
  await app.evaluate(({ globalShortcut }) => { const { register } = globalShortcut; globalShortcut.register = (key, run) => { /** @type {any} */ (globalThis).press = run; return register(key, run); }; });
  await calls(`dumpitNative.setGlobalShortcut('quick_add', 'Control+Alt+Shift+F12')`);
  const started = Date.now();
  await app.evaluate(() => /** @type {any} */ (globalThis).press());
  const quick = await quickAdd;
  await until(() => visible(1), 'quick add visible');
  console.log(`quick add window after ${Date.now() - started} ms`);
  assert.equal(new URL(quick.url()).hash, '#/quick-add');
  assert.ok(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((w) => w.isAlwaysOnTop())));
  if (real) await quick.screenshot({ path: join(tmpdir(), 'dumpit-desktop-quick.png') });
  await quick.evaluate(() => window.close()).catch(() => {});
  await until(async () => await windowCount() === 1, 'window.close()');
  step('quick add, closed by the page');

  const extra = app.waitForEvent('window');
  await calls(`dumpitNative.openWindow('/upcoming')`);
  assert.match((await extra).url(), /#\/upcoming/);
  await (await extra).close();
  await until(async () => await windowCount() === 1, 'second window closed'); // below, the first window of the list must be the main one
  step('second window');

  if (process.argv.includes('--autostart')) {
    // Writes the entry of the current user and removes it again.
    try {
      await calls('dumpitNative.setAutostart({ enabled: true, minimized: true })');
      assert.deepEqual(await calls('dumpitNative.getAutostart()'), { enabled: true, minimized: true });
    } finally {
      await calls('dumpitNative.setAutostart({ enabled: false, minimized: false })');
    }
    assert.deepEqual(await calls('dumpitNative.getAutostart()'), { enabled: false, minimized: false });
    step('autostart');
  }
  if (real) console.log('page errors:', errors);

  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setBounds({ x: 120, y: 90, width: 777, height: 555 }));
  await app.evaluate(({ app: a }) => a.quit()).catch(() => {});
  await app.close().catch(() => {});
  const { bounds } = JSON.parse(readFileSync(join(data, 'settings.json'), 'utf8'));
  assert.deepEqual([bounds.width, bounds.height], [777, 555]);

  app = await launch('hidden');
  page = await app.firstWindow();
  await page.waitForLoadState();
  await sleep(500);
  assert.equal(await visible(), false);
  assert.deepEqual(await app.evaluate(({ BrowserWindow }) => { const b = BrowserWindow.getAllWindows()[0]?.getBounds(); return [b?.width, b?.height]; }), [777, 555]);
  step('restart hidden, bounds and settings kept');
} finally {
  await app.evaluate(({ app: a }) => a.quit()).catch(() => {});
  await app.close().catch(() => {});
  if (!MAC) {
    rmSync(startMenu, { force: true });
    spawnSync('reg', ['delete', activator, '/f'], { stdio: 'ignore' });
  }
  rmSync(data, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
