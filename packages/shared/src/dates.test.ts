import { describe, expect, it, test } from 'vitest';
import {
  addDays, addMonths, compareLocal, dueInstant, dueLocal, findDates, formatDue, isoWeekday, nextOccurrence, nowContext, occurrences,
  parseDate, toInstant, toLocal, type NowContext,
} from './dates.ts';
import type { Due, Lang, UserSettings } from './types.ts';

/** Monday 20 October 2025, 10:00, the day of the documented "next Tuesday" example. */
const ctx: NowContext = { now: '2025-10-20T10:00:00', tz: 'Europe/Berlin', week_start: 1, next_week: 1, weekend: 6, date_format: 'DMY' };
const at = (now: string): NowContext => ({ ...ctx, now: now.length === 10 ? now + 'T10:00:00' : now });
const short = (d: Due | null) => d && d.date.replace(/:00$/, '');
type Row = [en: string, de: string, expected: string | null];

const both = (rows: Row[], recurring: boolean, c = ctx) => {
  for (const [en, de, expected] of rows) for (const [lang, list] of [['en', en], ['de', de], ['de', en]] as [Lang, string][])
    for (const text of list.split('|').map((s) => s.trim()).filter(Boolean)) test(`${lang}: ${text}`, () => {
      const due = parseDate(text, lang, c);
      expect(short(due)).toBe(expected);
      if (due) expect(due).toMatchObject({ is_recurring: recurring, lang, timezone: null });
      // same result from the stored text, apart from the start
      if (due && recurring) expect(parseDate(due.string, lang, c)?.is_recurring).toBe(true);
    });
};

describe('6.1 relative days', () => both([
  ['today | tod | TODAY', 'heute | heu', '2025-10-20'],
  ['tomorrow | tom | tmr', 'morgen | mor', '2025-10-21'],
  ['yesterday', 'gestern', '2025-10-19'],
  ['day after tomorrow', 'übermorgen | uebermorgen', '2025-10-22'],
  ['Friday | Fri | on friday', 'Freitag | Fr | Fr. | fr | am Freitag', '2025-10-24'],
  ['Monday', 'Montag', '2025-10-27'],
  ['next Friday', 'nächster Freitag | nächsten Freitag', '2025-10-31'],
  ['next Monday', 'nächsten Montag', '2025-10-27'],
  ['next tuesday', 'nächsten Di', '2025-10-28'],
  ['next week', 'nächste Woche | naechste Woche', '2025-10-27'],
  ['next week friday', 'nächste Woche Freitag', '2025-10-31'],
  ['this weekend', 'dieses Wochenende', '2025-10-25'],
  ['next weekend', 'nächstes Wochenende', '2025-11-01'],
  ['next month', 'nächsten Monat', '2025-11-20'],
  ['next year', 'nächstes Jahr', '2026-01-01'],
  ['later this week', 'später in dieser Woche | später diese Woche', '2025-10-22'],
  ['someday', 'irgendwann', '2025-12-20'],
  ['in 5 days | +5 days', 'in 5 Tagen | +5 Tage | in fünf Tagen', '2025-10-25'],
  ['in 3 weeks', 'in 3 Wochen', '2025-11-10'],
  ['in a week', 'in einer Woche', '2025-10-27'],
  ['in 2 months', 'in 2 Monaten', '2025-12-20'],
  ['in 2 hours', 'in 2 Stunden', '2025-10-20T12:00'],
  ['in 30 min | in 30m', 'in 30 Minuten', '2025-10-20T10:30'],
  ['no date | no due date', 'kein Datum | kein Fälligkeitsdatum', null],
], false));

describe('6.2 next weekday in the middle of the week', () => both([
  ['next Tuesday', 'nächsten Dienstag', '2025-10-28'], // already past this week
  ['next Friday', 'nächsten Freitag', '2025-10-31'], // still ahead
  ['next Thursday', 'nächsten Donnerstag', '2025-10-30'], // today
], false, at('2025-10-23')));

describe('6.3 calendar dates', () => both([
  ['jan 27 | 27 jan | 27/1 | January 27th | 27th of January', '27. Jan | 27.01. | 27.1. | 27/1 | 27. Januar | 27 Jan', '2026-01-27'],
  ['01/27/2023 | 27/01/2023 | 2023/01/27 | 2023-01-27', '27.01.2023 | 27.1.23 | 27-01-2023', '2023-01-27'],
  ['dec 24 2027 | 24 Dec, 2027', '24. Dezember 2027', '2027-12-24'],
  ['20 oct', '20. Okt.', '2025-10-20'],
  ['march 3', '3. März | 3. Maerz | 3. Mrz', '2026-03-03'],
  ['27th', '27. | am 27.', '2025-10-27'],
  ['5th', '5.', '2025-11-05'],
  ['mid January', 'Mitte Januar', '2026-01-15'],
  ['end of month', 'Monatsende', '2025-10-31'],
  ['3rd friday jan | third Friday of January', 'dritter Freitag im Januar | 3. Freitag im Jan', '2026-01-16'],
  ['5/6', '5/6', '2026-06-05'],
  ['first day', 'erster Tag', '2025-11-01'],
  ['feb 29', '29. Februar', '2028-02-29'],
  ['Friday, 24 Oct', 'Freitag, den 24. Oktober | Fr, 24.10.', '2025-10-24'],
  ['feb 30 | 32/1/2026 | 13/13', '30. Februar | 31.4.2026 | 0.1.', null],
], false));
it('uses the date format for ambiguous numbers', () => {
  expect(parseDate('5/6', 'en', { ...ctx, date_format: 'MDY' })?.date).toBe('2026-05-06');
  expect(parseDate('27/1', 'en', { ...ctx, date_format: 'MDY' })?.date).toBe('2026-01-27');
  expect(parseDate('5.6.', 'de', { ...ctx, date_format: 'MDY' })?.date).toBe('2026-06-05');
});

describe('6.4 offsets and holidays', () => both([
  ["50 days before new year's eve | 50 days before new year eve", '50 Tage vor Silvester', '2025-11-11'],
  ['6 weeks before 21 Jul', '6 Wochen vor dem 21. Juli', '2026-06-09'],
  ['28 days after 21 July', '28 Tage nach dem 21. Juli', '2026-08-18'],
  ['1 week after next week', '1 Woche nach nächste Woche', '2025-11-03'],
  ['2 weeks before 27 oct', '2 Wochen vor dem 27. Oktober', '2026-10-13'],
  ['new year day', 'Neujahrstag', '2026-01-01'],
  ["valentine | Valentine's Day", 'Valentin | Valentinstag', '2026-02-14'],
  ['halloween', 'Halloween', '2025-10-31'],
  ["new year eve | new year's eve", 'Silvester', '2025-12-31'],
], false));

describe('6.5 times', () => both([
  ['6pm | 6 PM | at 18:00', '18 Uhr | um 18:00 | 18:00 | um 18', '2025-10-20T18:00'],
  ['at 10 | 10am', 'um 10 | 10 Uhr', '2025-10-21T10:00'], // 10:00 is not in the future any more
  ['at 16:00', 'um 16:00', '2025-10-20T16:00'],
  ['', 'um 19 Uhr | 19:00 Uhr | 19.00 Uhr | 19 Uhr 00', '2025-10-20T19:00'],
  ['12am', '0 Uhr', '2025-10-21T00:00'],
  ['12pm', '12 Uhr', '2025-10-20T12:00'],
  ['Fri 7pm | Fri at 7pm | Fri at 19:00 | Friday, 7pm | 7pm on friday | fri @ 19', 'Fr 19 Uhr | Fr. um 19 Uhr | Fr um 19:00 | Fr @ 19 Uhr | Freitag @ 19 | Fr um 1900 | 19 Uhr am Freitag', '2025-10-24T19:00'],
  ['in the morning', 'morgens | am Morgen', '2025-10-21T09:00'],
  ['in the afternoon | at noon', 'nachmittags | mittags | mittag', '2025-10-20T12:00'],
  ['in the evening', 'abends | am Abend', '2025-10-20T19:00'],
  ['night', 'Nacht', '2025-10-20T22:00'],
  ['tom morning | tommorning', 'mor morgens | morgen früh', '2025-10-21T09:00'],
  ['tom afternoon | tomafternoon', 'mor mittags | morgen mittags', '2025-10-21T12:00'],
  ['tom evening | tomevening', 'mor am Abend | mor Abend', '2025-10-21T19:00'],
  ['tom night | tomnight', 'mor in der Nacht | mor Nacht', '2025-10-21T22:00'],
  ['', 'heute Abend', '2025-10-20T19:00'],
  ['today 9am', 'heute 9 Uhr | heute Morgen', '2025-10-20T09:00'],
  ['13pm | 25:00 | 10:61', '25 Uhr', null],
], false));

describe('6.6 durations', () => {
  const rows: [Lang, string, string | undefined, number][] = [
    ['en', 'Write paper for 1h', undefined, 60], ['de', 'Aufsatz schreiben für 1h', undefined, 60],
    ['en', 'Today 21:00 for 2h', '2025-10-20T21:00', 120], ['de', 'Heute 21:00 für 2h', '2025-10-20T21:00', 120],
    ['en', 'Tomorrow 13:00 for 10m', '2025-10-21T13:00', 10], ['de', 'Morgen 13:00 für 10m', '2025-10-21T13:00', 10],
    ['en', 'Every Monday at 16:00 for 1h15m', '2025-10-20T16:00', 75], ['de', 'Jeden Montag um 16:00 für 1h15m', '2025-10-20T16:00', 75],
    ['en', 'read for 25 minutes', undefined, 25], ['en', 'read for 90 mins', undefined, 90], ['de', 'lesen für 45 Minuten', undefined, 45],
    ['en', 'read for 2 hours', undefined, 120], ['de', 'lesen für 1 Stunde 30 min', undefined, 90], ['de', 'lesen für eine Stunde', undefined, 60],
    ['en', 'Call from 21:00 to 22:00', '2025-10-20T21:00', 60], ['de', 'Anruf von 21:00 bis 22:00', '2025-10-20T21:00', 60],
    ['en', 'Call 11:30-12:00', '2025-10-20T11:30', 30], ['en', 'Call tomorrow 9-10', '2025-10-21T09:00', 60],
    ['de', 'Termin morgen 9-10 Uhr', '2025-10-21T09:00', 60], ['de', 'Termin von 9 bis 10 Uhr', '2025-10-21T09:00', 60],
    ['en', 'Party 1-3pm', '2025-10-20T13:00', 120], ['en', 'Party 11-1pm', '2025-10-20T11:00', 120], ['en', 'Shift 22:00-02:00', '2025-10-20T22:00', 240],
  ];
  test.each(rows)('%s: %s', (lang, text, date, minutes) => {
    const found = findDates(text, lang, ctx);
    expect(short(found.find((f) => f.due)?.due ?? null) ?? undefined).toBe(date);
    expect(found.find((f) => f.duration)?.duration).toEqual({ amount: minutes, unit: 'minute' });
  });
  it('accepts a trailing duration in parseDate but not days', () => {
    expect(parseDate('Heute 21:00 für 2h', 'de', ctx)).toMatchObject({ date: '2025-10-20T21:00:00', string: 'Heute 21:00' });
    expect(parseDate('August 25 for 5 days', 'en', ctx)).toBeNull();
  });
});

describe('7.2 basic patterns', () => both([
  ['every day | daily | everyday | ev day', 'jeden Tag | täglich | taeglich | jede Tag | jeder Tag', '2025-10-20'],
  ['every weekday | every workday', 'jeden Werktag', '2025-10-20'],
  ['every week | weekly', 'jede Woche | wöchentlich', '2025-10-20'],
  ['every weekend', 'jedes Wochenende', '2025-10-25'],
  ['every month | monthly', 'jeden Monat | monatlich', '2025-10-20'],
  ['every quarter | quarterly', 'jedes Quartal | vierteljährlich', '2025-10-20'],
  ['every year | yearly', 'jedes Jahr | jährlich', '2025-10-20'],
  ['every hour', 'jede Stunde', '2025-10-20T11:00'],
  ['every morning', 'jeden Morgen', '2025-10-21T09:00'],
  ['every afternoon', 'jeden Nachmittag', '2025-10-20T12:00'],
  ['every evening', 'jeden Abend', '2025-10-20T19:00'],
  ['every night', 'jede Nacht', '2025-10-20T22:00'],
  ['every 5pm', 'jeden 17 Uhr', '2025-10-20T17:00'],
], true));

/** First date and the two after it, each completed on its day. */
const series = (text: string, lang: Lang, c = ctx) => {
  const out: string[] = [];
  for (let due = parseDate(text, lang, c); due && out.length < 3; ) {
    out.push(short(due)!);
    due = nextOccurrence(due, at(due.date.length > 10 ? due.date : due.date + 'T10:00:00'));
  }
  return out.join(' ');
};
const rules: Row[] = [
  // 7.3 intervals
  ['every 3 days', 'alle 3 Tage | alle drei Tage', '2025-10-20 2025-10-23 2025-10-26'],
  ['every 2 weeks | every 14 days', 'alle 2 Wochen | alle 14 Tage', '2025-10-20 2025-11-03 2025-11-17'],
  ['every 3 months | every quarter', 'alle 3 Monate | jedes Quartal', '2025-10-20 2026-01-20 2026-04-20'],
  ['every 12 hours starting at 9pm', 'alle 12 Stunden ab 21 Uhr', '2025-10-20T21:00 2025-10-21T09:00 2025-10-21T21:00'],
  ['every 3 workday', 'alle 3 Werktage', '2025-10-20 2025-10-23 2025-10-28'],
  ['every 2 workdays', 'alle 2 Werktage', '2025-10-20 2025-10-22 2025-10-24'],
  ['every other day', 'jeden zweiten Tag | alle zwei Tage | jeden 2. Tag', '2025-10-20 2025-10-22 2025-10-24'],
  ['every other week', 'jede zweite Woche | alle zwei Wochen', '2025-10-20 2025-11-03 2025-11-17'],
  ['every other month', 'jeden zweiten Monat | alle zwei Monate', '2025-10-20 2025-12-20 2026-02-20'],
  ['every other year', 'alle zwei Jahre', '2025-10-20 2027-10-20 2029-10-20'],
  ['every other fri', 'jeden zweiten Freitag', '2025-10-31 2025-11-14 2025-11-28'],
  ['every 2 weeks on Friday', 'alle 2 Wochen am Freitag', '2025-10-24 2025-11-07 2025-11-21'],
  ['every 6 weeks at 09:00 starting jan 3', 'alle 6 Wochen um 9 Uhr ab 3. Jan', '2026-01-03T09:00 2026-02-14T09:00 2026-03-28T09:00'],
  ['every weekday', 'jeden Werktag', '2025-10-20 2025-10-21 2025-10-22'],
  // 7.4 days in week, month, year
  ['every monday, friday | ev mon, fri', 'jeden Montag, Freitag | jeden Mo, Fr | jeden Montag und jeden Freitag', '2025-10-20 2025-10-24 2025-10-27'],
  ['every mon, tues, wed, and fri', 'jeden Mo, Di, Mi und Fr', '2025-10-20 2025-10-21 2025-10-22'],
  ['every 27th | every 27 | every 27th of the month', 'jeden 27. | jeden 27', '2025-10-27 2025-11-27 2025-12-27'],
  ['every 2, 15, 27', 'jeden 2., 15., 27.', '2025-10-27 2025-11-02 2025-11-15'],
  ['every last day', 'jeden letzten Tag', '2025-10-31 2025-11-30 2025-12-31'],
  ['every 3rd friday | every third friday', 'jeden dritten Freitag | jeden 3. Freitag', '2025-11-21 2025-12-19 2026-01-16'],
  ['every 2nd friday', 'jeden 2. Freitag', '2025-11-14 2025-12-12 2026-01-09'],
  ['every 4th Saturday', 'jeden vierten Samstag', '2025-10-25 2025-11-22 2025-12-27'],
  ['every last Friday', 'jeden letzten Freitag', '2025-10-31 2025-11-28 2025-12-26'],
  ['every first workday', 'jeden ersten Werktag', '2025-11-03 2025-12-01 2026-01-01'],
  ['every last workday', 'jeden letzten Werktag', '2025-10-31 2025-11-28 2025-12-31'],
  ['every 7th workday', 'jeden 7. Werktag', '2025-11-11 2025-12-09 2026-01-09'],
  ['every 15th workday, first workday, last workday', 'jeden 15. Werktag, ersten Werktag, letzten Werktag', '2025-10-21 2025-10-31 2025-11-03'],
  ['every jan 27th', 'jeden 27. Januar | jeden 27.1.', '2026-01-27 2027-01-27 2028-01-27'],
  ['every July 19', 'jeden 19. Juli', '2026-07-19 2027-07-19 2028-07-19'],
  ['every 14 jan, 14 apr, 15 jun, 15 sep', 'jeden 14. Jan., 14. Apr., 15. Jun., 15. Sep.', '2026-01-14 2026-04-14 2026-06-15'],
  ['every 1st wed jan, 3rd thu jul', 'jeden 1. Mi Jan, 3. Do Jul', '2026-01-07 2026-07-16 2027-01-06'],
  ['every 1st Friday of Jan, 1st Friday of Apr', 'jeden 1. Freitag im Jan, 1. Freitag im Apr', '2026-01-02 2026-04-03 2027-01-01'],
  ['every 1st and 3rd friday', 'jeden 1. und 3. Freitag | jeden ersten und dritten Freitag', '2025-11-07 2025-11-21 2025-12-05'],
  ["every halloween | every 31 oct", 'jedes Halloween', '2025-10-31 2026-10-31 2027-10-31'],
  ['every month on the 15th', 'jeden Monat am 15.', '2025-11-15 2025-12-15 2026-01-15'],
  ['every year on 5 May', 'jedes Jahr am 5. Mai', '2026-05-05 2027-05-05 2028-05-05'],
  ['every week on monday', 'jede Woche am Montag', '2025-10-20 2025-10-27 2025-11-03'],
  ['every 31st', 'jeden 31.', '2025-10-31 2025-11-30 2025-12-31'],
  // 7.5 time, start, end
  ['every mon, fri at 20:00', 'jeden Mo, Fr um 20 Uhr', '2025-10-20T20:00 2025-10-24T20:00 2025-10-27T20:00'],
  ['every fri at noon', 'jed fri mittag', '2025-10-24T12:00 2025-10-31T12:00 2025-11-07T12:00'],
  ['every last workday at 3pm', 'jeden letzten Werktag um 15 Uhr', '2025-10-31T15:00 2025-11-28T15:00 2025-12-31T15:00'],
  ['every mon in the morning', 'jed mo morgens', '2025-10-27T09:00 2025-11-03T09:00 2025-11-10T09:00'],
  ['in the evening every weds', 'jed mi abends | abends jeden Mi', '2025-10-22T19:00 2025-10-29T19:00 2025-11-05T19:00'],
  ['every day 21:0', 'jeden Tag 21:0', '2025-10-20T21:00 2025-10-21T21:00 2025-10-22T21:00'],
  ['everyday starting on aug 3 | every day from aug 3', 'jeden Tag ab 3. Aug | jeden Tag ab dem 3. Aug', '2026-08-03 2026-08-04 2026-08-05'],
  ['everyday ending oct 21 | everyday until oct 21', 'jeden Tag bis 21. Okt | jeden Tag bis zum 21. Okt', '2025-10-20 2025-10-21'],
  ['everyday from 10 May until 11 May', 'jeden Tag vom 10. Mai bis 11. Mai', '2026-05-10 2026-05-11'],
  ['every day until 11 May starting 10 May', 'jeden Tag bis 11. Mai ab 10. Mai', '2026-05-10 2026-05-11'],
  ['every week for 2 weeks', 'jede Woche für 2 Wochen', '2025-10-20 2025-10-27'],
  ['every day starting Aug 25 for 2 days', 'jeden Tag ab 25. Aug für 2 Tage', '2026-08-25 2026-08-26'],
  ['every Wednesday, Friday, Saturday ending Saturday', 'jeden Mittwoch, Freitag, Samstag, bis Samstag', '2025-10-22 2025-10-24 2025-10-25'],
  ['every 3rd Tuesday starting Aug 25 ending in 2 months', 'jeden 3. Dienstag ab dem 25. August für 2 Monate', '2026-09-15 2026-10-20'],
  ['every other Tues 7am starting 1 Nov', 'jeden zweiten Dienstag 7 Uhr ab 1. Nov', '2025-11-04T07:00 2025-11-18T07:00 2025-12-02T07:00'],
  ['every day starting tomorrow at 9am', 'jeden Tag ab morgen 9 Uhr', '2025-10-21T09:00 2025-10-22T09:00 2025-10-23T09:00'],
  ['every monday 11:00-12:00', 'jeden Montag 11-12 Uhr', '2025-10-20T11:00 2025-10-27T11:00 2025-11-03T11:00'],
  // 7.6 completion-based
  ['every! 3 hours', 'alle! 3 Stunden', '2025-10-20T13:00 2025-10-20T16:00 2025-10-20T19:00'],
  ['every! day', 'jeden! Tag', '2025-10-20 2025-10-21 2025-10-22'],
  ['every! week', 'jede! Woche', '2025-10-20 2025-10-27 2025-11-03'],
  ['every! 2 months', 'alle! 2 Monate', '2025-10-20 2025-12-20 2026-02-20'],
  ['after 10 days', 'nach 10 Tagen', '2025-10-20 2025-10-30 2025-11-09'],
  ['after 10 days starting 1 Aug', 'nach 10 Tagen ab 1. Aug', '2026-08-01 2026-08-11 2026-08-21'],
];
describe('7.3 to 7.6 rules', () => {
  for (const [en, de, expected] of rules) for (const [lang, list] of [['en', en], ['de', de], ['de', en]] as [Lang, string][])
    for (const text of list.split('|').map((s) => s.trim())) test(`${lang}: ${text}`, () => expect(series(text, lang)).toBe(expected));
});
describe('everyday German', () => {
  both([
    ['', 'halb 8 | um halb 8 | halb acht | morgens halb 8', '2025-10-21T07:30'],
    ['', 'viertel nach 8', '2025-10-21T08:15'], ['', 'viertel vor 8 | dreiviertel 8', '2025-10-21T07:45'],
    ['', 'halb 1 | halb eins', '2025-10-20T12:30'], ['', 'halb 8 abends | abends halb 8', '2025-10-20T19:30'],
    ['', '20 Uhr 30 | um 20 Uhr 30 | halb neun abends', '2025-10-20T20:30'], ['', '8 Uhr 30', '2025-10-21T08:30'],
    ['tonight', 'heute Abend', '2025-10-20T19:00'], ['tonight at 8 | today at 8 in the evening', 'heute Abend um 8 | heute Abend 20 Uhr | heute um 8 Uhr abends', '2025-10-20T20:00'],
    ['tonight at 8pm', 'heute Abend 8pm', '2025-10-20T20:00'],
    ['today night', 'heute Nacht', '2025-10-20T22:00'], ['', 'heute Nacht um 2', '2025-10-21T02:00'], ['', 'heute Nacht 23 Uhr', '2025-10-20T23:00'],
    ['tomorrow morning', 'morgen früh', '2025-10-21T09:00'], ['tomorrow morning at 7', 'morgen früh um 7 | morgen früh 7 Uhr | morgen um 7 Uhr morgens', '2025-10-21T07:00'],
    ['friday at 3 in the afternoon', 'Freitag nachmittags um 3', '2025-10-24T15:00'], ['', 'Freitag halb 8', '2025-10-24T07:30'],
    ['start of january | beginning of january', 'Anfang Januar', '2026-01-01'], ['mid january | mid-january', 'Mitte Januar', '2026-01-15'],
    ['end of january', 'Ende Januar', '2026-01-31'], ['end of october', 'Ende Oktober', '2025-10-31'], ['mid october', 'Mitte Oktober', '2026-10-15'],
    ['end of february 2028', 'Ende Februar 2028', '2028-02-29'], ['end of the month', 'Ende des Monats', '2025-10-31'],
    ['christmas | christmas day | xmas', 'Weihnachten | an Weihnachten', '2025-12-25'], ['christmas eve', 'Heiligabend | Heiliger Abend', '2025-12-24'],
    ["new year's eve", 'Silvester', '2025-12-31'], ["new year's day", 'Neujahr', '2026-01-01'], ['2 days before christmas', '2 Tage vor Weihnachten', '2025-12-23'],
    ['', 'halb 25 | halb ein', null],
  ], false);
  test.each([
    ['montags', '2025-10-20 2025-10-27 2025-11-03'], ['Dienstags 18 Uhr', '2025-10-21T18:00 2025-10-28T18:00 2025-11-04T18:00'],
    ['mittwochs und freitags', '2025-10-22 2025-10-24 2025-10-29'], ['donnerstags abends um 8', '2025-10-23T20:00 2025-10-30T20:00 2025-11-06T20:00'],
    ['samstags', '2025-10-25 2025-11-01 2025-11-08'], ['sonntags bis 27.10.', '2025-10-26'], ['werktags', '2025-10-20 2025-10-21 2025-10-22'],
    ['jeden Abend um 8', '2025-10-20T20:00 2025-10-21T20:00 2025-10-22T20:00'], ['jedes Weihnachten', '2025-12-25 2026-12-25 2027-12-25'],
  ])('%s', (text, expected) => expect(series(text, 'de')).toBe(expected));
  test.each<[Lang, string, string, string]>([
    ['de', 'jeden Monat', '2025-10-31', 'jeden 31.'], ['de', 'monatlich um 9 Uhr', '2025-10-30', 'jeden 30. um 9 Uhr'], ['en', 'every month', '2025-10-31', 'every 31st'],
    ['en', 'monthly', '2025-10-29', 'every 29th'], ['en', 'every month', '2025-10-28', 'every month'], ['en', 'every! month', '2025-10-31', 'every! month'],
  ])('%s: %s from %s is stored as %s', (lang, text, day, string) => expect(parseDate(text, lang, at(day + 'T08:00:00'))?.string).toBe(string));
  it('does not drift at the end of the month', () => {
    expect(series('jeden Monat ab 31.1.2026', 'de')).toBe('2026-01-31 2026-02-28 2026-03-31');
    expect(parseDate('every month starting jan 31 at 9am for 6 months', 'en', ctx)?.string).toBe('every 31st at 9am until 2026-07-30');
  });
});

test.each(['every mon at 8pm, tue at 9pm', 'every Monday every 1 hour', 'every 3 months on the first Friday', 'every 7th except weekends',
  'every day except monday', 'every', 'every 0 days', 'in 9999 years', 'every first', 'every 32', 'every 6th friday', 'every feb 30', 'alle 5', 'alle'])(
  '7.7 not supported: %s', (text) => expect(parseDate(text, 'de', ctx)).toBeNull());

describe('stored rule text', () => {
  const rows: [Lang, string, string][] = [
    ['en', 'every 3 months starting 16 Nov 2026', 'every 3 months'],
    ['en', 'every day for 3 weeks', 'every day until 2025-11-09'],
    ['de', 'täglich für 3 Wochen', 'täglich bis 2025-11-09'],
    ['de', 'jeden Mittwoch, Freitag, bis Samstag', 'jeden Mittwoch, Freitag, bis 2025-10-25'],
    ['en', 'every 3rd Tuesday starting Aug 25 ending in 6 months', 'every 3rd Tuesday until 2027-02-25'],
    ['en', 'after 10 days', 'every! 10 days'], ['de', 'nach 10 Tagen', 'alle! 10 Tage'], ['de', 'nach 2 Monaten ab 1. Aug', 'alle! 2 Monate'],
    ['en', 'every day starting at 9pm', 'every day at 21:00'],
    ['en', 'every day starting tomorrow 9am until 3 nov', 'every day 9am until 2025-11-03'],
  ];
  test.each(rows)('%s: %s', (lang, text, string) => expect(parseDate(text, lang, ctx)?.string).toBe(string));
  it('ends a bounded series with only the stored due and a later clock', () => {
    const due = { ...parseDate('jeden Tag für 3 Wochen', 'de', ctx)!, date: '2025-11-08' };
    const last = nextOccurrence(due, at('2025-11-08'))!;
    expect(last.date).toBe('2025-11-09');
    expect(nextOccurrence(last, at('2025-11-09'))).toBeNull();
  });
  it('keeps the rule of a finished series valid', () =>
    expect(parseDate('every day until 2025-01-05', 'en', ctx)).toMatchObject({ is_recurring: true, date: '2025-01-05' }));
});

const recurring = (string: string, date: string, lang: Lang = 'en', timezone: string | null = null): Due => ({ string, date, lang, timezone, is_recurring: true });
describe('8.1 next date on completion', () => {
  const rows: [string, string, string, string | null][] = [
    ['every day', '2025-10-19', '2025-10-20', '2025-10-21'],
    ['every week', '2025-10-20', '2025-10-21', '2025-10-27'],
    ['every! week', '2025-10-20', '2025-10-21', '2025-10-28'],
    ['every 3 months', '2026-01-10', '2026-01-13', '2026-04-10'],
    ['every! 3 months', '2026-01-10', '2026-01-20', '2026-04-20'],
    ['every Dec 10', '2027-01-15', '2026-12-10', '2027-12-10'],
    ['every Dec 10', '2027-12-20', '2026-12-10', '2028-12-10'],
    ['every Dec 10', '2026-12-10', '2027-12-15', '2028-12-10'],
    ['every 4th Saturday', '2026-11-03', '2026-10-24', '2026-12-26'],
    ['every Tue', '2025-10-21', '2025-10-20', '2025-10-28'], // completed early
    ['every 3 days', '2025-10-01', '2025-10-20', '2025-10-22'], // phase kept over skipped steps
    ['every day 20:00', '2025-10-19T20:00:00', '2025-10-20T10:00:00', '2025-10-20T20:00:00'],
    ['every other fri', '2025-11-03', '2025-10-31', '2025-11-14'], // moved from Fri to Mon
    ['every! 3 hours', '2025-10-20T09:00:00', '2025-10-20T10:20:33', '2025-10-20T13:20:00'],
    ['every 2 hours', '2025-10-20T08:00:00', '2025-10-20T13:00:00', '2025-10-20T14:00:00'],
    ['every! 3 days until 2025-10-22', '2025-10-19', '2025-10-20', null],
    // month ends, leap years, year change
    ['every month', '2026-01-31', '2026-01-31', '2026-02-28'],
    ['every month', '2026-01-31', '2026-03-05', '2026-03-31'],
    ['every 31st', '2026-01-31', '2026-01-31', '2026-02-28'],
    ['every 31st', '2026-02-28', '2026-02-28', '2026-03-31'],
    ['every last day', '2028-01-31', '2028-01-31', '2028-02-29'],
    ['every year', '2028-02-29', '2028-02-29', '2029-02-28'],
    ['every feb 29', '2027-02-28', '2027-02-28', '2028-02-29'],
    ['every month', '2025-12-31', '2025-12-31', '2026-01-31'],
    ['every day', '2025-12-31', '2025-12-31', '2026-01-01'],
    ['every workday', '2025-12-31', '2025-12-31', '2026-01-01'],
    ['every workday', '2025-10-24', '2025-10-24', '2025-10-27'],
    // DST
    ['every day', '2026-03-28', '2026-03-28', '2026-03-29'],
    ['every! 3 hours', '2026-03-29T00:00:00', '2026-03-29T00:30:00', '2026-03-29T04:30:00'],
    ['every day 2:30', '2025-10-25T02:30:00', '2025-10-25T09:00:00', '2025-10-26T02:30:00'],
  ];
  test.each(rows)('%s, on %s, done %s', (rule, date, done, next) =>
    expect(nextOccurrence(recurring(rule, date), at(done))?.date ?? null).toBe(next));
  it('takes the completion time from the argument', () =>
    expect(nextOccurrence(recurring('every! day', '2025-10-01'), ctx, '2025-10-10T08:00:00')?.date).toBe('2025-10-11'));
  it('keeps a fixed time in its own zone across DST', () => {
    const due = recurring('every day 9:00', '2025-10-25T13:00:00.000Z', 'en', 'America/New_York');
    expect(nextOccurrence(due, at('2025-11-01T20:00:00'))).toMatchObject({ date: '2025-11-02T14:00:00.000Z', timezone: 'America/New_York' });
  });
  it('is null for a one-time date', () => expect(nextOccurrence(parseDate('today', 'en', ctx)!, ctx)).toBeNull());
});

describe('occurrences', () => {
  const dates = (due: Due, from: string, to: string) => occurrences(due, from, to, ctx).map((d) => d.date);
  it('lists the ones after the current date', () => {
    expect(dates(recurring('every 2 days', '2025-10-20'), '2025-10-20', '2025-10-25')).toEqual(['2025-10-22', '2025-10-24']);
    expect(dates(recurring('every 4th saturday', '2025-10-25'), '2025-10-01', '2025-12-31')).toEqual(['2025-11-22', '2025-12-27']);
    expect(dates(recurring('every 12 hours', '2025-10-20T21:00:00'), '2025-10-21', '2025-10-21')).toEqual(['2025-10-21T09:00:00', '2025-10-21T21:00:00']);
  });
  it('skips the past of an overdue task and stops at the end', () =>
    expect(dates(recurring('jeden Tag bis 2025-10-22', '2025-10-01', 'de'), '2025-10-01', '2025-11-30')).toEqual(['2025-10-21', '2025-10-22']));
  it('is empty for one-time dates', () => expect(dates({ ...recurring('x', '2025-10-20'), is_recurring: false }, '2025-10-01', '2025-12-31')).toEqual([]));
});

describe('inside a sentence', () => {
  const hits: [Lang, string, string[]][] = [
    ['en', 'Call Mom tomorrow 4pm', ['tomorrow 4pm']],
    ['en', 'Meet Bob on Friday at 7pm, bring wine', ['on Friday at 7pm']],
    ['en', 'Pay rent every 1st at 9am', ['every 1st at 9am']],
    ['en', 'Create monthly report', ['monthly']],
    ['en', 'Visit on sat', ['on sat']], ['en', 'Visit Sat', ['Sat']],
    ['en', 'Meeting at 10 with Bob', ['at 10']],
    ['en', 'Plan (today).', ['today']],
    ['en', 'Prepare Monday meeting tomorrow', ['Monday', 'tomorrow']],
    ['en', 'Rent no date', ['no date']],
    ['de', 'Zahnarzt am 27.1. um 9 Uhr', ['am 27.1. um 9 Uhr']],
    ['de', 'Miete jeden 1. überweisen', ['jeden 1.']],
    ['de', 'Sport Mo 18 Uhr', ['Mo 18 Uhr']], ['de', 'Arzt Mi', ['Mi']], ['de', 'Mi', ['Mi']], ['de', 'Sport Mo 14 Uhr', ['Mo 14 Uhr']], ['de', 'Bericht bis Mo schreiben', ['Mo']], ['de', 'Müll am Mo rausbringen', ['am Mo']], ['de', 'Einkaufen am So', ['am So']], ['de', 'Einkaufen So', ['So']],
    ['de', 'Müll übermorgen früh rausbringen', ['übermorgen früh']],
    ['de', 'Bericht alle 2 Wochen ab Montag für 1h', ['alle 2 Wochen ab Montag', 'für 1h']],
    ['en', 'call tom at 10', ['at 10']], ['en', 'Tom 3pm list', ['3pm']], ['de', 'Treffen so 10 Uhr', ['10 Uhr']],
    ['de', 'ToDo: heute, morgen', ['heute', 'morgen']], ['de', 'jeden Monat am Meer', ['jeden Monat']],
    ['de', 'Yoga montags und mittwochs um halb 8 im Park', ['montags und mittwochs um halb 8']], ['de', 'Medikamente werktags 8 Uhr', ['werktags 8 Uhr']],
    ['de', 'Anna heute Abend um 8 treffen', ['heute Abend um 8']], ['en', 'Call Bob tonight at 8', ['tonight at 8']],
    ['de', 'Steuer Ende Mai abgeben', ['Ende Mai']], ['de', 'Karten zu Weihnachten', ['zu Weihnachten']], ['de', 'Baum an Heiligabend schmücken', ['an Heiligabend']],
    ['en', 'Open house from 5pm', ['5pm']], ['de', 'Mail von Freitag heute beantworten', ['heute']], ['en', 'every last friday', ['every last friday']],
    ['de', 'Am Wochenende Rasen mähen', ['Am Wochenende']], ['de', 'Eltern am nächsten Wochenende besuchen', ['am nächsten Wochenende']],
    ['de', 'Raclette zu Silvester vorbereiten', ['zu Silvester']], ['de', 'Diesen Abend lesen', ['Diesen Abend']],
    ['en', 'on the weekend clean the garage', ['on the weekend']], ['en', 'Read this evening after work', ['this evening']], ['en', 'Call Bob this evening at 8', ['this evening at 8']],
    ['en', 'May 5', ['May 5']], ['en', 'Party May 5', ['May 5']], ['en', 'Party May 5 at 8pm in Rome', ['May 5 at 8pm']], ['en', 'Meet on May 5 in Rome', ['on May 5']], ['en', 'Dec 24 buy gifts', ['Dec 24']],
    ['en', 'dentist sat 10am', ['sat 10am']], ['en', 'Report by mon', ['mon']], ['en', 'He sat in the evening sun', ['in the evening']], ['en', 'call mom fri about rent', ['fri']],
    ['de', 'Party an Silvester', ['an Silvester']],
    ['de', 'Müller anrufen nächste Woche!', ['nächste Woche']],
  ];
  test.each(hits)('%s: %s', (lang, text, expected) =>
    expect(findDates(text, lang, ctx).map((f) => text.slice(f.start, f.end))).toEqual(expected));

  const en = ['The cat sat on the mat', 'Buy sun cream', 'Sit in the sun', 'Sun cream', 'They wed last year', 'Call Tom', 
    'Ratio 1:1', 'Scale 1:12', 'Read John 3:16', 'Look at 10 houses', 'Works 24/7', 'Add 1/2 cup sugar', 'May I go', 'You may 5 times', 'March for peace', '10 may attend',
    'Release v1.2.26', 'Version 2.5', '19th century book', '2nd attempt', 'on the 3rd attempt', 'every 2 pages', 'every time', 'every minute counts', 'everyone', 'Black Friday deals',
    'Read pages 9-10', 'Buy halloween costume', 'night shift plan', "today's notes", 'open today.txt', 'see https://x.de/today', 'Monday-ish', '100 m for 10 m', 'an hour later', 'in time', 'from 3 to 5 people',
    'Review yesterday', 'first day at school', 'for 5 days', 'A second opinion', 'Order 2026 calendars', 'every other customer',
    'Mail from Friday', 'Answer mail from Friday 10am', 'Invoice from the 27th', 'Invoice from jan 27', 'Notes from last Friday', 'Gifts for christmas', 'Christmas tree', 'end of story', 'mid term exam',
    'May 5 people come', 'Mar 3 files', 'March 4 miles', 'April 5 dollars', '5 march in the parade', 'march in the parade', 'You may sit', 'Sat down', 'Wed Anna', 'Mon ami', 'Give Mon 5 dollars', 'This sun is hot',
    'Walk on the sun', 'sun screen', 'Send to Sun', 'Wait a second', 'In a second', 'Every second counts', "this evening's show", 'in 5 easy steps', 'Buy 2 for 1', 'at 5 Main Street', 'until death', 'on 1st floor',
    'after 5 beers', 'every 3 people', 'Good morning message', 'Version 10.12', '7 days a week', 'I am 5 feet tall'];
  const de = ['Montage planen', 'Herr Mai anrufen', 'Mai Tai mixen', 'Jan 5 Euro geben', 'Tom anrufen', 'Heu kaufen', 'Tod eines Handlungsreisenden', 'So geht das', 'Mach es so', 'To Do Liste', 'To Do', 'Do it',
    'Fr. Müller anrufen', 'Xiaomi Mi 10 kaufen', 'Di Caprio Film', 'Guten Morgen sagen', 'Mittag essen', 'Mittagessen kochen', 'Um 10 Euro reduzieren', 'Alle Mitarbeiter informieren', 'alle 2', 'alle Tage zählen',
    'Valentin anrufen', 'Kapitel 3. lesen', 'am 3. Spiel teilnehmen', 'Version 2.1 testen', '1.5 Liter Milch', 'Platz 5 am Fenster', 'Sonntagsbraten', 'Jahresbericht', 'wöchentlichen Bericht', 'Abend Kleid', 'Nacht Creme',
    'Verhältnis 1:1', 'an Anna denken', 'von Anna', 'ab und zu', 'Bis dann', 'den Hund füttern', 'für 10 m Kabel', '3 Mitarbeiter', 'Nach Hause', 'nach einer Stunde', 'einmal', 'heute-show ansehen', 'E-Mail 100% fertig', 'mir egal', 'sat', 'sun',
    'Mail von Freitag', 'Mail von Freitag beantworten', 'Mail von Freitag 10 Uhr', 'Rechnung vom 27.1. bezahlen', 'Protokoll von heute', 'seit Montag krank', 'Foto vom letzten Samstag',
    'Weihnachten planen', 'Weihnachtsbaum', 'Geschenke für Weihnachten', 'Vor Weihnachten', 'halb ein Brot', 'halb fertig', 'Viertel Liter', 'Ende gut', 'Anfang machen', 'Mitte Berlin', 'Ende', 'Silvester Stallone', 'Sonntagszeitung',
    'Mail an Mo schreiben', 'Mail an Mo', 'Mi casa es su casa', 'Mo anrufen', 'Arzt Mi anrufen', 'Sa Pa Reise buchen', 'Do it yourself Regal', 'So viel zu tun', 'So ein Tag', 'Das ist so', 'Tue Gutes', 'Mon Chéri kaufen',
    'Frau Mai 3 Akten geben', 'April 3 Euro geben', 'Brief an Valentin schreiben', 'Um 3 Ecken gedacht', 'Kuchen 30 min backen', 'Rezept für 4 Personen', '10 Tage Urlaub planen', 'Tag der offenen Tür', 'In 2 Schritten erledigen',
    'Alle Tests laufen lassen', 'Jede Menge Arbeit', 'Nach 3 Mahnungen kündigen', 'von 1 bis 10 zählen', 'iPhone 15 Pro kaufen', '1. FC Köln Tickets', 'Am 1. Haus klingeln', 'Vor 2 Jahren gekauft', 'Zweite Meinung holen',
    'jeden zweiten Kunden anrufen', 'Verlängerung um 2 Monate', 'Kosten um 5 % senken', 'Neujahr planen'];
  test.each([...en.map((t) => ['en', t] as [Lang, string]), ...de.map((t) => ['de', t] as [Lang, string])])('no date in %s: %s', (lang, text) =>
    expect(findDates(text, lang, ctx).map((f) => text.slice(f.start, f.end))).toEqual([]));
  it('is fast enough for typing', () => {
    const text = 'jeden Tag alle 3 Wörter um 5 oder so am Rand '.repeat(11);
    const start = Date.now();
    findDates(text, 'de', ctx);
    expect(Date.now() - start).toBeLessThan(300);
  });
});

describe('helpers', () => {
  it('adds days and months', () => {
    expect(addDays('2025-12-31', 1)).toBe('2026-01-01');
    expect(addDays('2026-03-28T09:00:00', 1)).toBe('2026-03-29T09:00:00');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2026-01-31T08:00:00', -2)).toBe('2025-11-30T08:00:00');
    expect([isoWeekday('2025-10-20'), isoWeekday('2025-10-26'), isoWeekday('1969-12-31')]).toEqual([1, 7, 3]);
    expect([compareLocal('2025-10-20', '2025-10-20T09:00:00'), compareLocal('b', 'a'), compareLocal('a', 'a')]).toEqual([-1, 1, 0]);
  });
  it('converts across DST', () => {
    const iso = (l: string) => new Date(toInstant(l, 'Europe/Berlin')).toISOString();
    expect(iso('2026-03-29T01:59:00')).toBe('2026-03-29T00:59:00.000Z');
    expect(iso('2026-03-29T02:30:00')).toBe('2026-03-29T01:30:00.000Z'); // skipped, becomes 03:30
    expect(iso('2025-10-26T02:30:00')).toBe('2025-10-26T00:30:00.000Z'); // repeated, first one
    expect(iso('2025-10-26T03:00:00')).toBe('2025-10-26T02:00:00.000Z');
    expect(new Date(toInstant('2025-11-02T01:30:00', 'America/New_York')).toISOString()).toBe('2025-11-02T05:30:00.000Z');
    expect(toLocal('2025-12-31T23:30:00.000Z', 'Europe/Berlin')).toBe('2026-01-01T00:30:00');
  });
  it('adds hours across DST', () => expect(parseDate('in 2 hours', 'en', at('2026-03-29T01:00:00'))?.date).toBe('2026-03-29T04:00:00'));
  it('reads dues', () => {
    const fixed: Due = { date: '2025-10-20T22:30:00.000Z', timezone: 'UTC', string: '', lang: 'en', is_recurring: false };
    expect(dueLocal(fixed, 'Europe/Berlin')).toEqual({ date: '2025-10-21', time: '00:30' });
    expect(dueLocal({ ...fixed, date: '2025-10-20', timezone: null }, 'Asia/Tokyo')).toEqual({ date: '2025-10-20', time: null });
    expect(dueInstant({ ...fixed, date: '2025-10-20', timezone: null }, 'Europe/Berlin')).toBe(Date.parse('2025-10-19T22:00:00Z'));
    expect(nowContext('2025-10-20T08:00:00.000Z', { ...ctx, timezone: ctx.tz } as unknown as UserSettings)).toEqual(ctx);
  });
  it('honours week settings', () => {
    const c = { ...ctx, next_week: 3, weekend: 7 };
    expect(parseDate('next week', 'en', c)?.date).toBe('2025-10-29');
    expect(parseDate('this weekend', 'en', c)?.date).toBe('2025-10-26');
    expect(parseDate('next friday', 'en', { ...ctx, week_start: 7 })?.date).toBe('2025-10-31');
  });
  it('formats', () => {
    const f = (date: string, lang: Lang, hours: 12 | 24 = 24, c = ctx) => formatDue({ date, timezone: null, string: '', lang, is_recurring: false }, lang, c, hours);
    expect([f('2025-10-20T14:00:00', 'de'), f('2025-10-21T14:00:00', 'en', 12), f('2025-10-19', 'en'), f('2025-10-24', 'de')]).toEqual(['Heute 14:00', 'Tomorrow 2:00 PM', 'Yesterday', 'Freitag']);
    expect([f('2025-12-25', 'en'), f('2025-12-25', 'en', 24, { ...ctx, date_format: 'MDY' }), f('2025-12-25', 'de'), f('2026-12-25T00:05:00', 'en', 12)])
      .toEqual(['25 Dec', 'Dec 25', '25. Dez.', '25 Dec 2026 12:05 AM']);
  });
});

describe('every rule in every zone', () => {
  const weekday = (...days: number[]) => (d: string) => days.includes(isoWeekday(d));
  const isLast = (d: string) => addDays(d, 1).endsWith('-01');
  const rules: [en: string, de: string, fits: (d: string) => boolean][] = [
    ['every day', 'jeden Tag', () => true], ['every 3 days', 'alle 3 Tage', () => true], ['every mon, fri', 'jeden Mo, Fr', weekday(1, 5)],
    ['every workday', 'werktags', weekday(1, 2, 3, 4, 5)], ['every other fri', 'jeden zweiten Freitag', weekday(5)], ['every 31st', 'jeden 31.', isLast],
    ['on the 1st of every month', 'am 1. jeden Monats', (d) => d.endsWith('-01')], ['every last mon', 'jeden letzten Montag', (d) => isoWeekday(d) === 1 && addDays(d, 7).slice(5, 7) !== d.slice(5, 7)],
    ['every 5th friday', 'jeden 5. Freitag', (d) => isoWeekday(d) === 5 && +d.slice(8) > 28], ['every 29 feb', 'jeden 29. Februar', (d) => d.slice(5, 7) === '02' && isLast(d)],
    ['every month', 'jeden Monat', () => true], ['every year', 'jedes Jahr', () => true],
  ];
  const starts = ['2026-12-31T23:59:59', '2028-02-29T00:00:00', '2027-01-31T10:00:00', '2027-03-28T02:15:00', '2027-10-31T02:30:00', '2027-03-14T02:30:00'];
  for (const [en, de, fits] of rules) test(en, () => {
    for (const tz of ['Europe/Berlin', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Pacific/Niue']) for (const now of starts)
      for (const [lang, text] of [['en', en], ['en', `${en} at 2:30`], ['de', de], ['de', `${de} um 23:59`]] as [Lang, string][]) {
        const c = { ...ctx, tz, now };
        let due = parseDate(text, lang, c)!;
        const what = `${text}, ${tz}, ${now}`;
        expect(parseDate(due.string, lang, c), what).toEqual(due);
        for (let i = 0; i < 8; i++) {
          const day = due.date.slice(0, 10);
          expect(fits(day), `${what}: ${due.date}`).toBe(true);
          const done = `${addDays(day, [0, -2, 1, 40][i % 4]!)}T12:00:00`; // on time, early, late
          const next = nextOccurrence(due, { ...c, now: done }, done)!;
          expect(dueInstant(next, tz), `${what}: ${due.date}, then ${next.date}`).toBeGreaterThan(Math.max(dueInstant(due, tz), i % 4 === 3 ? toInstant(done, tz) : 0));
          due = next;
        }
      }
  });
});
