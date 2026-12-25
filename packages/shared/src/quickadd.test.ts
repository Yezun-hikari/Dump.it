import { describe, expect, it, test } from 'vitest';
import type { NowContext } from './dates.ts';
import { parseQuickAdd, parseReminder, type QuickAddOptions } from './quickadd.ts';
import type { Lang } from './types.ts';

const ctx: NowContext = { now: '2025-10-20T10:20:30', tz: 'Europe/Berlin', week_start: 1, next_week: 1, weekend: 6, date_format: 'DMY' };
const base: QuickAddOptions = {
  lang: 'en', ctx, smart_date: true, default_project_id: 'inbox',
  projects: [{ id: 'inbox', name: 'Inbox' }, { id: 'work', name: 'Work' }, { id: 'workout', name: 'Work out' }, { id: 'my', name: 'My Project' }, { id: 'hh', name: 'Büro (alt)' }],
  sections: [{ id: 's1', name: 'Urgent', project_id: 'work' }, { id: 's2', name: 'Urgent', project_id: 'inbox' }, { id: 's3', name: 'To Do', project_id: 'my' }],
  labels: [{ name: 'important' }, { name: 'im büro' }],
  users: [{ id: 'u1', name: 'Lucile Dupont', email: 'lu@x.de' }, { id: 'u2', name: 'Max Meier', email: 'max@x.de' }, { id: 'u3', name: 'Max Müller', email: 'mm@x.de' }],
};
const qa = (text: string, o: Partial<QuickAddOptions> = {}) => parseQuickAdd(text, { ...base, ...o });

describe('parseQuickAdd', () => {
  it('understands the full example', () => {
    const text = 'Submit report tomorrow 4pm for 45m #Work /Urgent @important p1 {Friday} !30mb // Include Q3';
    const r = qa(text);
    expect(r).toMatchObject({
      content: 'Submit report', description: 'Include Q3', due: { date: '2025-10-21T16:00:00', string: 'tomorrow 4pm' }, duration: { amount: 45, unit: 'minute' },
      project: 'work', section: 's1', labels: ['important'], priority: 1, deadline: { date: '2025-10-24', lang: 'en' },
      reminders: [{ type: 'relative', minute_offset: 30, is_urgent: false }],
    });
    expect(r.tokens.map((t) => t.kind)).toEqual(['date', 'duration', 'project', 'section', 'label', 'priority', 'deadline', 'reminder', 'description']);
    for (const t of r.tokens) expect(text.slice(t.start, t.end)).toBe(t.text);
  });
  it('understands German', () =>
    expect(qa('Bericht jeden Mo 9 Uhr für 1 Stunde #Büro (alt) @im Büro !!2 {31.10.} !1h vorher', { lang: 'de' })).toMatchObject({
      content: 'Bericht', due: { date: '2025-10-27T09:00:00', is_recurring: true }, duration: { amount: 60, unit: 'minute' }, project: 'hh', labels: ['im büro'], priority: 2,
      deadline: { date: '2025-10-31' }, reminders: [{ type: 'relative', minute_offset: 60 }],
    }));
  it('understands "am 1. jeden Monats"', () =>
    expect(qa('Miete am 1. jeden Monats zahlen', { lang: 'de' })).toMatchObject({ content: 'Miete zahlen', due: { date: '2025-11-01', is_recurring: true } }));
  test.each<[string, Partial<ReturnType<typeof qa>>]>([
    ['#work tod', { project: 'work', content: 'tod' }],
    ['#Work out today', { project: 'workout', content: '' }],
    ['a #My\\ Project /To Do b', { project: 'my', section: 's3', content: 'a b' }],
    ['a /Urgent', { project: null, section: 's2', content: 'a' }],
    ['a /', { section: null, content: 'a /' }],
    ['a #nope', { project: null, content: 'a #nope' }],
    ['a #Workshop', { project: null, content: 'a #Workshop' }],
    ['a @new-label %other @new-label, b', { labels: ['new-label', 'other'], content: 'a, b' }],
    ['a @My\\ Label', { labels: ['My Label'], content: 'a' }],
    ['mail me@x.de 100 %ig', { labels: [], content: 'mail me@x.de 100 %ig' }],
    ['a +Lucile', { assignee: 'u1', content: 'a' }],
    ['a +Max', { assignee: null, content: 'a +Max' }],
    ['a +max meier b', { assignee: 'u2', content: 'a b' }],
    ['a +Max M.', { assignee: null, content: 'a +Max M.' }],
    ['a P2 b', { priority: 2, content: 'a b' }],
    ['a p5 up1 p1x', { priority: null, content: 'a p5 up1 p1x' }],
    ['* Reading list p3', { priority: 3, content: '* Reading list' }],
    ['* 2 today', { content: '* 2', due: expect.objectContaining({ date: '2025-10-20' }) }],
    ['see https://x.de/a//b#Work @important', { project: null, labels: ['important'], content: 'see https://x.de/a//b#Work' }],
    ['run `#Work today`', { project: null, content: 'run `#Work today`' }],
    ['a {nonsense} {every day}', { deadline: null, content: 'a {nonsense} {every day}' }],
    ['a {tomorrow 5pm}', { deadline: { date: '2025-10-21', lang: 'en' }, content: 'a' }],
    ['a no date', { due: null, content: 'a' }],
    ['a\nb today', { content: 'a\nb' }],
    ['Prepare Monday meeting tomorrow', { content: 'Prepare Monday meeting', due: expect.objectContaining({ date: '2025-10-21' }) }],
    ['Call 9:30-10:00 tomorrow', { content: 'Call', due: expect.objectContaining({ date: '2025-10-21T09:30:00' }), duration: { amount: 30, unit: 'minute' } }],
    ['Pay rent on the 1st of every month', { content: 'Pay rent', due: { date: '2025-11-01', timezone: null, string: 'on the 1st of every month', lang: 'en', is_recurring: true } }],
    ['Pay rent 31st of each month at 9am', { content: 'Pay rent', due: expect.objectContaining({ date: '2025-10-31T09:00:00', is_recurring: true }) }],
    ['Rent on the 27th #Work', { content: 'Rent', due: expect.objectContaining({ date: '2025-10-27' }) }],
  ])('%s', (text, expected) => expect(qa(text)).toMatchObject(expected));
  it('removes a date from the middle of the text', () => {
    expect(qa('Raclette zu Silvester vorbereiten', { lang: 'de' })).toMatchObject({ content: 'Raclette vorbereiten', due: { date: '2025-12-31' } });
    expect(qa('Rasen am Wochenende mähen', { lang: 'de' })).toMatchObject({ content: 'Rasen mähen', due: { date: '2025-10-25' } });
    expect(qa('Read this evening after work')).toMatchObject({ content: 'Read after work', due: { date: '2025-10-20T19:00:00' } });
    expect(qa('Mail an Mo schreiben', { lang: 'de' })).toMatchObject({ content: 'Mail an Mo schreiben', tokens: [] });
  });
  it('has no due when nothing was typed', () => expect(qa('Buy milk')).toMatchObject({ content: 'Buy milk', tokens: [] }));
  it('leaves due undefined without a date', () => expect(qa('Buy milk').due).toBeUndefined());
  it('respects the smart date switch', () =>
    expect(qa('a tomorrow {friday} for 1h p1', { smart_date: false })).toMatchObject({ content: 'a tomorrow {friday} for 1h', deadline: null, duration: null, priority: 1 }));
  it('leaves ignored tokens in the text', () => {
    expect(qa('Create monthly report', { ignored: ['monthly'] })).toMatchObject({ content: 'Create monthly report', tokens: [] });
    expect(qa('Plan #Work p1', { ignored: ['#Work'] })).toMatchObject({ content: 'Plan #Work', project: null, priority: 1 });
    expect(qa('every Monday 9am', { ignored: ['every Monday 9am'] }).due).toBeUndefined();
  });
  it('reads several and urgent reminders', () => {
    const r = qa('a today 6pm !13:00! !every day 9am! !30 min before, !0mb');
    expect(r.content).toBe('a,');
    expect(r.reminders.map((x) => [x.type, x.minute_offset, x.due?.date, x.is_urgent])).toEqual([
      ['absolute', null, '2025-10-20T13:00:00', true], ['absolute', null, '2025-10-21T09:00:00', true], ['relative', 30, undefined, false], ['relative', 0, undefined, false],
    ]);
  });
  it('counts "before" from now without a task time', () =>
    expect(qa('a tomorrow !1hb').reminders).toMatchObject([{ type: 'absolute', minute_offset: null, due: { date: '2025-10-20T11:20:00' } }]));
  it('ignores ordinary exclamation marks', () => {
    for (const t of ['Wow ! now', 'Do it!', 'Hey !!', 'a !important']) expect(qa(t).reminders).toEqual([]);
  });
});

describe('5.3 reminder shorthand', () => {
  const rows: [en: string, de: string, expected: string | number][] = [
    ['30m', '30m', '2025-10-20T10:50'], ['2h', '2h', '2025-10-20T12:20'], ['2h30m', '2h30m', '2025-10-20T12:50'],
    ['30mb | 30m before | 30min before', '30mv | 30m vorher | 30 min vorher', 30],
    ['1hb | 1h before', '1hv | 1h vorher | 1 Stunde vorher', 60],
    ['0mb | 0min before', '0mv | 0min vorher', 0],
    ['later', 'später | spaeter', '2025-10-20T14:00'],
    ['tomorrow', 'morgen', '2025-10-21T09:00'],
    ['6pm', '18 Uhr | 18:00', '2025-10-20T18:00'], ['11am', '11 Uhr', '2025-10-20T11:00'], ['9am', '9 Uhr', '2025-10-21T09:00'],
    ['tmr 3pm', 'mor 15 Uhr', '2025-10-21T15:00'], ['Mon 9am', 'Mo 9 Uhr', '2025-10-27T09:00'],
    ['every 5pm', 'jeden 17 Uhr', '2025-10-20T17:00'], ['every sat 9am', 'jeden Sa 9 Uhr', '2025-10-25T09:00'],
    ['every 2 hours', 'alle 2 Stunden', '2025-10-20T12:20'], ['every mon', 'jeden Mo', '2025-10-27T09:00'],
  ];
  for (const [en, de, expected] of rows) for (const [lang, list] of [['en', en], ['de', de], ['de', en]] as [Lang, string][])
    for (const text of list.split(' | ')) test(`${lang}: ${text}`, () => {
      const r = parseReminder(text, lang, ctx);
      expect(typeof expected === 'number' ? r?.minute_offset : r?.due?.date.slice(0, 16)).toBe(expected);
      expect(r?.type).toBe(typeof expected === 'number' ? 'relative' : 'absolute');
    });
  it('rejects other text', () => { for (const t of ['', 'x', '0m', 'important', '30']) expect(parseReminder(t, 'en', ctx)).toBeNull(); });
});

test('names with regex characters are matched literally', () => {
  const now: NowContext = { now: '2026-01-05T10:00:00', tz: 'Europe/Berlin', week_start: 1, next_week: 1, weekend: 6, date_format: 'DMY' };
  const names = ['E-Mail', 'a.b', 'C++ (alt)', '[x]'];
  const projects = names.map((name) => ({ id: name, name }));
  for (const { name } of projects) {
    const options = { lang: 'de', ctx: now, smart_date: true, projects, sections: [], labels: [], users: [] } as unknown as QuickAddOptions;
    expect(parseQuickAdd(`Test #${name}`, options)).toMatchObject({ content: 'Test', project: name });
  }
});

it('hostile text takes no exponential time', () => {
  const now: NowContext = { now: '2026-12-25T10:00:00', tz: 'Europe/Berlin', week_start: 1, next_week: 1, weekend: 6, date_format: 'DMY' };
  const options = { lang: 'en' as const, ctx: now, smart_date: true, sections: [], labels: [], users: [], projects: Array.from({ length: 300 }, (_, i) => ({ id: `p${i}`, name: `Project ${i}` })) };
  const started = Date.now();
  parseQuickAdd(`x ${'9 days before '.repeat(100)}today`, options);
  parseQuickAdd('# '.repeat(5000), options);
  expect(Date.now() - started).toBeLessThan(2000);
});

test.each<[Lang, string]>([
  ...['Read chapter 3', 'March for climate', 'May I ask a question', 'Call April', 'Release version 2.5', 'Black Friday shopping', 'Sat down to talk', 'Buy sun hat', '24/7 support',
    '1/2 cup of sugar', 'Read pages 10-12', 'Every cloud has a silver lining', 'Second hand shop', 'Look at 3 houses', 'John 3:16 verse', 'Night light', 'Call 555-1234', 'Buy 10 m of cable'].map((t) => ['en', t] as [Lang, string]),
  ...['Kapitel 3 lesen', 'Guten Morgen Tee kaufen', 'Morgenmantel waschen', 'So schnell wie möglich antworten', 'Version 1.2.3 testen', 'Jan anrufen', 'August einladen', 'Fr. Müller anrufen',
    'Alle Fenster putzen', 'Jede Rechnung prüfen', 'Woche planen', 'Der 2. Weltkrieg Referat', 'Zeitung von gestern wegwerfen', 'Um 3 Ecken denken', '2.000 Schritte gehen', '3/4 der Kisten packen'].map((t) => ['de', t] as [Lang, string]),
])('%s: "%s" is no date', (lang, text) => expect(qa(text, { lang })).toMatchObject({ content: text, tokens: [] }));
