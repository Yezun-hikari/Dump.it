import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { call, Client, share } from './helpers.ts';
import { type Answer, httpStub, pass, setTime, startMessaging } from './messaging-helpers.ts';
import { readCalendar } from '../src/features/messaging/ical-read.ts';
import { escapeText, foldLine } from '../src/features/messaging/ical-write.ts';

let s: Awaited<ReturnType<typeof startMessaging>>;
let hub: Awaited<ReturnType<typeof httpStub>>;
let ann: Client, bob: Client;
beforeAll(async () => {
  setTime('2026-10-20T08:00:00.000Z');
  hub = await httpStub();
  s = await startMessaging();
  [ann, bob] = [await Client.register(s.app, 'Ann'), await Client.register(s.app, 'Bob')];
  s.verify(bob.id);
});
afterAll(async () => { vi.useRealTimers(); await s.stop(); hub.close(); });
beforeEach(() => { hub.requests.length = 0; });

const event = (...lines: string[]) => ['BEGIN:VEVENT', 'UID:u1', 'SUMMARY:E', ...lines, 'END:VEVENT'].join('\r\n');
const ics = (...events: string[]) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'X-WR-CALNAME:Work', ...events, 'END:VCALENDAR', ''].join('\r\n');
const starts = (from: string, to: string, ...lines: string[]) => readCalendar(ics(event(...lines)), from, to, 'Europe/Berlin').map((e) => e.start);
const days = (month: string, ...list: number[]) => list.map((d) => `${month}-${String(d).padStart(2, '0')}`);

describe('feeds', () => {
  const get = (url: string, headers = {}) => s.app.inject({ url: new URL(url).pathname, headers });
  /** Unfolded lines. */
  const lines = (body: string) => body.replace(/\r\n /g, '').split('\r\n');

  it('lists tasks with times, lengths and repetitions; own ones only in the feed of the account', async () => {
    const p = await ann.project('Pro, ject');
    await share(ann, p, bob);
    const due = (date: string, string = '') => ({ date, string, lang: 'en', timezone: null, is_recurring: Boolean(string) });
    await ann.task('Umlaut ä; , \\ ' + 'ü'.repeat(100), { due: due('2026-10-21'), description: 'a\nEND:VEVENT\r\nb', project_id: p });
    const daily = await ann.task('Daily', { due: due('2026-10-24T09:00:00', 'every day 9:00'), duration: { amount: 30, unit: 'minute' } });
    await ann.task('Often', { due: due('2026-10-24T09:00:00', 'every 5 minutes') });
    await ann.task('For Bob', { due: due('2026-10-22T10:00:00'), project_id: p, assignee_id: bob.id });
    await ann.task('No date');
    await ann.do('task_complete', { id: await ann.task('Done', { due: due('2026-10-21') }), due_date: '2026-10-21' });

    const feed = (await ann.api('POST', '/feeds')).body;
    expect(feed.url).toMatch(/^https:\/\/todo\.example\.org\/api\/v1\/ical\/[\w-]{43}\.ics$/);
    const res = await get(feed.url);
    expect(res.headers['content-type']).toContain('text/calendar');
    for (const line of res.body.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    const all = lines(res.body);
    expect(all).toContain(`SUMMARY:Umlaut ä\\; \\, \\\\ ${'ü'.repeat(100)}`);
    expect(all).toContain('DESCRIPTION:a\\nEND:VEVENT\\nb');
    expect(all).toContain('DTSTART;VALUE=DATE:20261021');
    expect(all).toContain('DTEND;VALUE=DATE:20261022');
    // 9:00 in Berlin on both sides of the change to winter time.
    expect(all).toEqual(expect.arrayContaining(['DTSTART:20261024T070000Z', 'DTEND:20261024T073000Z', 'DTSTART:20261025T080000Z']));
    const uids = all.filter((l) => l.startsWith('UID:'));
    expect(new Set(uids).size).toBe(uids.length);
    expect(uids.filter((l) => l.includes(daily))).toHaveLength(61);
    expect(uids.length).toBeLessThan(130);
    expect(all.join()).not.toMatch(/For Bob|No date|Done/);

    const own = (await ann.api('POST', '/feeds', { project_id: p })).body;
    const project = lines((await get(own.url)).body);
    expect(project).toEqual(expect.arrayContaining(['X-WR-CALNAME:Pro\\, ject', 'SUMMARY:For Bob', 'DTSTART:20261022T080000Z', 'DTEND:20261022T090000Z']));
    expect(project.join()).not.toContain('Daily');
    // What we write, we can read.
    expect(readCalendar(res.body, '2026-10-20', '2026-10-21', 'Europe/Berlin')).toMatchObject([{ title: `Umlaut ä; , \\ ${'ü'.repeat(100)}`, description: 'a\nEND:VEVENT\nb', all_day: true }]);
  });

  it('answers 304, stores only hashes, can be revoked and ends with the membership', async () => {
    const p = await ann.project('X');
    await share(ann, p, bob);
    const { id, url } = (await bob.api('POST', '/feeds', { project_id: p })).body;
    const { etag } = (await get(url)).headers;
    expect((await get(url, { 'if-none-match': `W/${etag}, "x"` })).statusCode).toBe(304);
    await ann.task('New', { project_id: p, due: { date: '2026-10-21', string: '', lang: 'en', timezone: null, is_recurring: false } });
    expect((await get(url, { 'if-none-match': etag as string })).statusCode).toBe(200);
    expect(JSON.stringify(s.ctx.db.all('SELECT * FROM feed'))).not.toContain(url.slice(-47, -4));
    expect(JSON.stringify((await bob.api('GET', '/feeds')).body)).not.toContain(url.slice(-47, -4));
    expect((await ann.api('DELETE', `/feeds/${id}`)).status).toBe(404);
    expect((await get(url.slice(0, -5) + 'x.ics')).statusCode).toBe(404);
    await ann.do('project_member_remove', { id: p, user_id: bob.id });
    expect((await get(url)).statusCode).toBe(404);
    expect((await bob.api('POST', '/feeds', { project_id: p })).status).toBe(404);
    expect((await bob.api('DELETE', `/feeds/${id}`)).status).toBe(204);
  });
  it('escapes and folds', () => {
    expect(escapeText('a\\b;c,d\r\ne\u0000')).toBe('a\\\\b\\;c\\,d\\ne ');
    expect(foldLine('x'.repeat(160)).split('\r\n').map((l) => l.length)).toEqual([75, 75, 12]);
    expect(foldLine('😀'.repeat(40)).replace(/\r\n /g, '')).toBe('😀'.repeat(40));
  });
});

describe('reading calendars', () => {
  it('expands the common rules', () => {
    const day = 'DTSTART;VALUE=DATE:20260105'; // a Monday
    expect(starts('2026-01-01', '2026-01-14', day, 'RRULE:FREQ=DAILY;INTERVAL=3;COUNT=3')).toEqual(days('2026-01', 5, 8, 11));
    expect(starts('2026-01-01', '2026-02-01', day, 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,WE;UNTIL=20260121')).toEqual(days('2026-01', 5, 7, 19, 21));
    expect(starts('2026-02-01', '2026-02-28', day, 'RRULE:FREQ=MONTHLY;BYDAY=2TU,-1FR')).toEqual(days('2026-02', 10, 27));
    expect(starts('2026-02-01', '2026-02-28', day, 'RRULE:FREQ=MONTHLY;BYMONTHDAY=1,-1')).toEqual(days('2026-02', 1, 28));
    expect(starts('2026-01-06', '2026-02-28', day, 'RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1')).toEqual(['2026-01-30', '2026-02-27']);
    expect(starts('2026-01-01', '2026-06-01', 'DTSTART;VALUE=DATE:20260131', 'RRULE:FREQ=MONTHLY')).toEqual(['2026-01-31', '2026-03-31', '2026-05-31']);
    expect(starts('2030-01-01', '2030-12-31', day, 'RRULE:FREQ=YEARLY')).toEqual(['2030-01-05']);
    expect(starts('2027-01-01', '2032-12-31', 'DTSTART;VALUE=DATE:20240229', 'RRULE:FREQ=YEARLY')).toEqual(['2028-02-29', '2032-02-29']);
    expect(starts('2026-11-01', '2026-11-30', day, 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=4TH')).toEqual(['2026-11-26']);
    expect(starts('2026-01-01', '2026-12-31', day, 'RRULE:FREQ=YEARLY;BYDAY=20MO')).toEqual(['2026-01-05', '2026-05-18']);
  });
  it('knows zones, summer time, exceptions, moved and cancelled occurrences', () => {
    const weekly = ['DTSTART;TZID=America/New_York:20261019T090000', 'DTEND;TZID=America/New_York:20261019T100000', 'RRULE:FREQ=WEEKLY;UNTIL=20261116T140000Z'];
    // Until 1 November UTC-4, then UTC-5.
    expect(starts('2026-10-01', '2026-12-01', ...weekly, 'EXDATE;TZID=America/New_York:20261109T090000')).toEqual(['2026-10-19T13:00:00.000Z', '2026-10-26T13:00:00.000Z', '2026-11-02T14:00:00.000Z', '2026-11-16T14:00:00.000Z']);
    const moved = ics(event(...weekly), event('RECURRENCE-ID;TZID=America/New_York:20261026T090000', 'DTSTART:20261027T080000Z', 'DURATION:PT1H30M'), event('RECURRENCE-ID:20261102T140000Z', 'DTSTART:20261102T140000Z', 'STATUS:CANCELLED'));
    expect(readCalendar(moved, '2026-10-20', '2026-11-08', 'Europe/Berlin').map((e) => [e.start, e.end])).toEqual([['2026-10-27T08:00:00.000Z', '2026-10-27T09:30:00.000Z']]);
    expect(starts('2026-07-01', '2026-07-01', 'DTSTART;TZID="W. Europe Standard Time":20260701T090000')).toEqual(['2026-07-01T07:00:00.000Z']);
    expect(starts('2026-07-01', '2026-07-01', 'DTSTART;TZID=/mozilla.org/2005/Asia/Tokyo:20260701T090000')).toEqual(['2026-07-01T00:00:00.000Z']);
    expect(starts('2026-07-01', '2026-07-01', 'DTSTART:20260701T090000')).toEqual(['2026-07-01T07:00:00.000Z']); // floating
  });
  it('shows what overlaps the period, and folded, escaped texts without alarms', () => {
    expect(starts('2026-07-05', '2026-07-05', 'DTSTART;VALUE=DATE:20260701', 'DTEND;VALUE=DATE:20260706')).toEqual(['2026-07-01']);
    expect(starts('2026-07-06', '2026-07-06', 'DTSTART;VALUE=DATE:20260701', 'DTEND;VALUE=DATE:20260706')).toEqual([]);
    const text = ics('BEGIN:VEVENT\r\nUID:x\r\nDTSTART:20260701T100000Z\r\nSUMMARY:Lunch\\, wi\r\n th Bob\\nx\r\nURL:javascript:alert(1)\r\nBEGIN:VALARM\r\nDESCRIPTION:alarm\r\nEND:VALARM\r\nEND:VEVENT');
    expect(readCalendar(text, '2026-07-01', '2026-07-01', 'UTC')).toEqual([{ id: `x:${Date.UTC(2026, 6, 1, 10)}`, title: 'Lunch, with Bob\nx', description: '', location: '', url: null, all_day: false, start: '2026-07-01T10:00:00.000Z', end: '2026-07-01T10:00:00.000Z' }]);
  });
  it('survives hostile and broken files quickly', () => {
    const bad = ['DTSTART:nonsense', 'DTSTART:20260231', 'DTSTART;TZID=Nowhere/At all:20260701T100000', 'DTSTART:20260701\r\nRRULE:FREQ=SECONDLY', 'DTSTART:20260701\r\nRRULE:FREQ=DAILY;INTERVAL=0;COUNT=x', 'DTSTART:20260701\r\nRRULE:', 'DTSTART:20260701\r\nDTEND:19000101',
      'DTSTART:20260701\r\nRRULE:FREQ=YEARLY;INTERVAL=999999999999', 'DTSTART:00010101\r\nRRULE:FREQ=DAILY;COUNT=99999999', 'DTSTART:99991231\r\nRRULE:FREQ=DAILY', 'DTSTART:20260701\r\nDURATION:P99999W'];
    const started = performance.now();
    for (const line of bad) expect(() => starts('2026-07-01', '2026-07-31', line), line).not.toThrow();
    readCalendar(ics(...Array.from({ length: 5000 }, () => event('DTSTART:19000101T000000Z', 'RRULE:FREQ=YEARLY;BYDAY=MO;COUNT=999999'))), '2026-07-01', '2026-07-31', 'UTC');
    expect(starts('2026-07-01', '2026-07-31', 'DTSTART:00010101', `RRULE:FREQ=YEARLY;COUNT=99999999;BYDAY=${'99MO,'.repeat(20_000)}MO`)).toEqual([]);
    starts('2026-07-01', '2026-07-31', 'DTSTART:20260701T100000Z', `EXDATE;TZID=Europe/Berlin:${'20260701T100000,'.repeat(200_000)}`);
    readCalendar(`BEGIN:VCALENDAR\nBEGIN:VEVENT\n${'"'.repeat(1_000_000)}:${';'.repeat(1_000_000)}`, '2026-07-01', '2026-07-31', 'UTC');
    expect(performance.now() - started).toBeLessThan(15_000); // CI runners need about 6 s
  }, 30_000);
});

describe('subscribed calendars', () => {
  it('loads, refreshes with ETag, keeps the last state on errors, and belongs to one user', async () => {
    hub.answer = (r): Answer => (r.path === '/moved' ? { status: 302, headers: { location: '/cal' } } : r.headers['if-none-match'] === '"1"' ? { status: 304 } : { headers: { etag: '"1"' }, body: ics(event('DTSTART:20261020T100000Z')) });
    const created = await ann.api('POST', '/calendars', { url: `${hub.url}/moved`, color: 'red' });
    expect(created).toMatchObject({ status: 201, body: { name: 'Work', color: 'red', is_visible: true, error: null } });
    const { id } = created.body;
    const events = async () => (await ann.api('GET', '/calendar-events?from=2026-10-20&to=2026-10-20')).body.results;
    expect(await events()).toMatchObject([{ calendar_id: id, title: 'E', start: '2026-10-20T10:00:00.000Z' }]);
    expect(hub.requests).toHaveLength(2);
    pass(31);
    expect(await events()).toHaveLength(1);
    expect(hub.requests).toHaveLength(4);
    hub.answer = () => ({ status: 500 });
    pass(31);
    expect(await events()).toHaveLength(1);
    expect((await ann.api('GET', '/calendars')).body.results[0].error).toContain('500');

    expect((await bob.api('GET', '/calendar-events?from=2026-10-20&to=2026-10-20')).body.results).toEqual([]);
    expect((await bob.api('PATCH', `/calendars/${id}`, { is_visible: false })).status).toBe(404);
    expect((await bob.api('DELETE', `/calendars/${id}`)).status).toBe(404);
    expect((await ann.api('PATCH', `/calendars/${id}`, { is_visible: false, name: 'New' })).body).toMatchObject({ name: 'New', is_visible: false });
    expect(await events()).toEqual([]);
    expect((await ann.api('DELETE', `/calendars/${id}`)).status).toBe(204);
  });
  it('refuses what is no calendar, too large, or a wrong period', async () => {
    hub.answer = () => ({ body: '<html>' });
    expect((await ann.api('POST', '/calendars', { url: hub.url })).body.error.message).toContain('iCalendar');
    hub.answer = () => ({ body: `BEGIN:VCALENDAR${'x'.repeat(5 * 1024 * 1024)}` });
    expect((await ann.api('POST', '/calendars', { url: hub.url })).body.error.message).toContain('too large');
    for (const q of ['', '?from=2026-10-20', '?from=2026-02-31&to=2026-03-01', '?from=2026-10-20&to=2026-10-19', '?from=2026-01-01&to=2027-12-31']) expect((await ann.api('GET', `/calendar-events${q}`)).status).toBe(400);
    expect((await call(s.app, null, 'GET', '/calendar-events?from=2026-10-20&to=2026-10-20')).status).toBe(401);
  });
});
