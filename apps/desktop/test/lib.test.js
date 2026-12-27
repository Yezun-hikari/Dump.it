import assert from 'node:assert/strict';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { assetPath, count, deepLink, defaultShortcuts, isAccelerator, isExternalUrl, reminders, ReminderSchedule, route, shortcutId, visibleBounds } from '../src/lib.js';

const root = resolve('/app/web');
const HOUR = 3_600_000;

test('assetPath stays inside the root', () => {
  assert.equal(assetPath(root, 'app://dumpit/#/today'), join(root, 'index.html'));
  assert.equal(assetPath(root, 'app://dumpit/assets/a%20b.js?v=1'), join(root, 'assets', 'a b.js'));
  assert.equal(assetPath(root, 'app://dumpit/..foo.js'), null); // unusual names are not worth a rule of their own
  for (const path of ['..%2fsecret', '%2e%2e%2f%2e%2e%2fsecret', '..%5csecret', 'C:%5csecret', 'a%2f..%2f..%2fx', '%00', '%ff', '%2f%2fserver%2fshare', '..']) {
    const file = assetPath(root, `app://dumpit/${path}`);
    assert.ok(file === null || file.startsWith(root + sep), `${path} -> ${file}`);
  }
  assert.equal(assetPath(root, 'app://other/index.html'), null);
});

test('validation of page input', () => {
  assert.ok(isExternalUrl('https://example.org') && isExternalUrl('mailto:a@b.c'));
  for (const url of ['file:///c:/x.exe', 'javascript:alert(1)', 'ms-settings:', 'C:\\x.exe', '\\\\server\\x']) assert.ok(!isExternalUrl(url), url);
  assert.throws(() => route('https://example.org'));
  assert.throws(() => route(undefined));
  assert.throws(() => count(-1));
  assert.throws(() => count('1'));
  assert.throws(() => shortcutId('toString'));
  assert.throws(() => reminders([{ ...reminder('a', 1), at: '1' }]));
  assert.throws(() => reminders([null]));
  assert.equal(deepLink(['Dump.it.exe', '--x', 'dumpit://task?id=1']), 'dumpit://task?id=1');
  assert.equal(deepLink(['Dump.it.exe']), undefined);
});

test('accelerators need a modifier', () => {
  for (const ok of ['Control+Space', 'Alt+Shift+R', 'Super+Alt+S']) assert.ok(isAccelerator(ok), ok);
  for (const bad of ['A', 'F5', 'Control', 'Control+', 'Foo+A', '']) assert.ok(!isAccelerator(bad), bad);
});

test('default shortcuts are valid and differ on macOS', () => {
  assert.deepEqual(defaultShortcuts('win32'), { quick_add: 'Control+Space', ramble: 'Alt+Shift+R', toggle_app: 'Super+Alt+S' });
  const mac = Object.values(defaultShortcuts('darwin'));
  assert.equal(new Set(mac).size, 3);
  // macOS 15.0 and 15.1 refuse shortcuts with only Option and Shift.
  for (const keys of mac) assert.ok(isAccelerator(keys) && keys.includes('Command'), keys);
});

test('visibleBounds drops positions on a missing monitor', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1040 };
  const inside = { x: 100, y: 100, width: 800, height: 600 };
  assert.equal(visibleBounds(inside, [area]), inside);
  assert.equal(visibleBounds({ ...inside, x: 2500 }, [area]), undefined);
  assert.equal(visibleBounds({ ...inside, y: -400 }, [area]), undefined);
  assert.equal(visibleBounds(undefined, [area]), undefined);
});

function reminder(/** @type {string} */ id, /** @type {number} */ at) {
  return { id, at, tag: id, title: id, body: '', route: '/', task_id: 't', is_urgent: false, snooze_minutes: 10 };
}
/** @param {import('node:test').TestContext} t */
function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000_000 });
  /** @type {string[]} */
  const fired = [];
  /** @type {{ stored: import('../src/lib.js').Reminder[] }} */
  const disk = { stored: [] };
  return { fired, disk, schedule: new ReminderSchedule((r) => fired.push(r.id), (list) => { disk.stored = list; }), now: Date.now() };
}

test('reminders fire at their time and only once', (t) => {
  const { fired, schedule, now } = setup(t);
  const list = [reminder('late', now + 2 * HOUR), reminder('soon', now + 1500), reminder('old', now - HOUR)];
  schedule.replace(list);
  t.mock.timers.tick(1499);
  assert.deepEqual(fired, []);
  t.mock.timers.tick(1);
  assert.deepEqual(fired, ['soon']);
  schedule.replace(list);
  assert.deepEqual(fired, ['soon']);
  t.mock.timers.tick(2 * HOUR);
  assert.deepEqual(fired, ['soon', 'late']);
});

test('a removed reminder does not fire', (t) => {
  const { fired, schedule, now } = setup(t);
  schedule.replace([reminder('a', now + 1000)]);
  schedule.replace([]);
  t.mock.timers.tick(HOUR);
  assert.deepEqual(fired, []);
});

test('reminders missed during sleep fire on waking, also when the page sends a new list first', (t) => {
  const { fired, schedule, now } = setup(t);
  schedule.replace([reminder('a', now + HOUR)]);
  t.mock.timers.setTime(now + 5 * HOUR); // the clock moves on, timers do not
  schedule.replace([]);
  assert.deepEqual(fired, ['a']);
  schedule.replace([reminder('b', now + 6 * HOUR)]);
  t.mock.timers.setTime(now + 9 * HOUR);
  schedule.tick();
  assert.deepEqual(fired, ['a', 'b']);
});

test('snoozed reminders survive a new list and a restart', (t) => {
  const { fired, disk, schedule, now } = setup(t);
  schedule.replace([reminder('a', now + 1000)]);
  t.mock.timers.tick(1000);
  assert.deepEqual(disk.stored, []);
  schedule.snooze(reminder('a', now + 1000));
  schedule.replace([]);
  const stored = reminders(JSON.parse(JSON.stringify(disk.stored)));
  t.mock.timers.tick(10 * 60_000);
  assert.deepEqual(fired, ['a', 'a']);

  /** @type {string[]} */
  const later = [];
  const next = new ReminderSchedule((r) => later.push(r.id), () => {});
  next.restore([...stored, reminder('days ago', now - 48 * HOUR)]);
  assert.deepEqual(later, ['a']);
});
