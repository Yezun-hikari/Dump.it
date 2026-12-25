import { defaultSettings, nowContext, type Due, type Reminder, type Task } from '@dumpit/shared';
import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('window', { addEventListener() {}, isSecureContext: true });
const { buildLocationReminders, buildReminders, plainText } = await import('./native-sync.ts');
const { placeKeys } = await import('./order.ts');

const NOW = '2026-12-25T09:00:00.000Z';
const settings = { ...defaultSettings('u', 'en', 'Europe/Berlin'), urgent_device_id: 'phone' };
const due = (date: string, extra: Partial<Due> = {}): Due => ({ date, timezone: null, string: '', lang: 'en', is_recurring: false, ...extra });
const task = { id: 't', content: '**Call** [Ann](https://x.org)', description: '', due: due('2026-12-25T12:00:00'), checked: false } as Task;
const reminder = (r: Partial<Reminder>) => ({ id: 'r', task_id: 't', type: 'relative', minute_offset: 30, due: null, is_urgent: true, fired_at: null, ...r }) as Reminder;
const build = (r: Partial<Reminder>, x: Partial<Task> = {}, device = 'phone') =>
  buildReminders([reminder(r)], () => ({ ...task, ...x }), settings, nowContext(NOW, settings), Date.parse(NOW), device);

describe('reminders for the device', () => {
  it('relative: in the zone of the user', () => {
    expect(build({})).toMatchObject([{ at: Date.parse('2026-12-25T10:30:00Z'), title: 'Call Ann', is_urgent: true, route: '/?task=t' }]);
    expect(build({}, {}, 'pc')[0]!.is_urgent).toBe(false);
  });
  it('leaves out what is past, fired, done or without time', () => {
    expect(build({ minute_offset: 180 })).toEqual([]);
    expect(build({ fired_at: '2026-12-25T10:30:00.000Z' })).toEqual([]);
    expect(build({}, { checked: true })).toEqual([]);
    expect(build({}, { due: due('2026-12-26') })).toEqual([]);
  });
  it('absolute with a rule: every time of the next days', () => {
    const list = build({ type: 'absolute', minute_offset: null, due: due('2026-12-25T18:00:00', { is_recurring: true, string: 'every day at 6pm' }) });
    expect(list.length).toBe(30);
    expect(new Set(list.map((r) => r.tag)).size).toBe(30);
  });
});

it('reminders at places: only for open tasks', () => {
  const location = { name: 'Shop', lat: 52.5, lng: 13.4, radius_m: 200, trigger: 'enter' as const };
  const list = [reminder({}), reminder({ id: 'p', type: 'location', minute_offset: null, location })];
  expect(buildLocationReminders(list, () => task, settings)).toMatchObject([{ id: 'p', task_id: 't', title: 'Call Ann', body: 'Shop', lat: 52.5, trigger: 'enter' }]);
  expect(buildLocationReminders(list, () => ({ ...task, checked: true }), settings)).toEqual([]);
  expect(build({ type: 'location', minute_offset: null })).toEqual([]);
});

describe('placeKeys', () => {
  const row = (id: string, order_key: string) => ({ id, order_key });
  it('changes one row, or all when neighbours are equal', () => {
    const [only] = placeKeys([row('a', 'a1'), row('x', 'a9'), row('b', 'a2')], 'x');
    expect(only!.order_key > 'a1' && only!.order_key < 'a2').toBe(true);
    const all = placeKeys([row('a', 'a1'), row('x', 'a9'), row('b', 'a1')], 'x');
    expect(all.map((r) => r.id)).toEqual(['a', 'x', 'b']);
    expect(all[0]!.order_key < all[1]!.order_key && all[1]!.order_key < all[2]!.order_key).toBe(true);
  });
});

it('plainText removes formatting but keeps literal stars', () => {
  expect(plainText('**fett** *kursiv* [Link](https://x.de) `code`')).toBe('fett kursiv Link code');
  expect(plainText('2 * 3 * 4 und a*b*c')).toBe('2 * 3 * 4 und a*b*c');
  expect(plainText('* Notiz')).toBe('Notiz');
});
