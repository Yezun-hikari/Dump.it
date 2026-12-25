import { addDays, toInstant } from '@dumpit/shared';

const DAY = 86_400_000;
const dayNumber = (date: string) => Date.parse(`${date.slice(0, 10)}T00:00:00Z`) / DAY;
const fromDayNumber = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
/** 1 = Monday ... 7 = Sunday; day 0 was a Thursday. */
const weekdayOf = (n: number) => ((((n + 3) % 7) + 7) % 7) + 1;

export interface CalendarEvent {
  id: string; title: string; description: string; location: string; url: string | null; all_day: boolean;
  start: string; end: string; // all_day: dates, the end is exclusive; otherwise UTC
}

/** A wall clock in a zone; `tz: null` = a whole day. */
interface Moment { local: string; tz: string | null }
interface Rule { freq: string; interval: number; count: number; until: Moment | null; byday: { wd: number; n: number }[]; bymonth: number[]; bymonthday: number[]; bysetpos: number[]; wkst: number }
interface Item {
  uid: string; start: Moment; days: number; ms: number; // length, whole days or milliseconds
  rule: Rule | null; dates: Moment[]; excluded: Moment[]; replaces: Moment | null; cancelled: boolean;
  title: string; description: string; location: string; url: string | null;
}

/** Days looked at while expanding rules, for one calendar. Hostile files must not keep the server busy. */
const MAX_WORK = 1_000_000;
/** A single date in a list takes about as long as so many days. */
const DATE_WORK = 30;
const MAX_EVENTS = 5000;

/** Names that Outlook and Exchange write instead of IANA names. */
const WINDOWS: Record<string, string> = {
  'w. europe standard time': 'Europe/Berlin', 'central europe standard time': 'Europe/Budapest', 'central european standard time': 'Europe/Warsaw', 'romance standard time': 'Europe/Paris',
  'gmt standard time': 'Europe/London', 'greenwich standard time': 'Atlantic/Reykjavik', 'e. europe standard time': 'Europe/Chisinau', 'fle standard time': 'Europe/Kiev', 'gtb standard time': 'Europe/Bucharest',
  'turkey standard time': 'Europe/Istanbul', 'russian standard time': 'Europe/Moscow', 'israel standard time': 'Asia/Jerusalem', 'egypt standard time': 'Africa/Cairo', 'south africa standard time': 'Africa/Johannesburg',
  'arabian standard time': 'Asia/Dubai', 'arab standard time': 'Asia/Riyadh', 'india standard time': 'Asia/Kolkata', 'se asia standard time': 'Asia/Bangkok', 'china standard time': 'Asia/Shanghai',
  'singapore standard time': 'Asia/Singapore', 'tokyo standard time': 'Asia/Tokyo', 'korea standard time': 'Asia/Seoul', 'aus eastern standard time': 'Australia/Sydney', 'new zealand standard time': 'Pacific/Auckland',
  'eastern standard time': 'America/New_York', 'central standard time': 'America/Chicago', 'mountain standard time': 'America/Denver', 'us mountain standard time': 'America/Phoenix', 'pacific standard time': 'America/Los_Angeles',
  'alaskan standard time': 'America/Anchorage', 'hawaiian standard time': 'Pacific/Honolulu', 'atlantic standard time': 'America/Halifax', 'e. south america standard time': 'America/Sao_Paulo', 'argentina standard time': 'America/Buenos_Aires',
  'utc': 'UTC', 'coordinated universal time': 'UTC',
};
const zones = new Map<string, string | null>();
// shortcut: own VTIMEZONE definitions are not read, an unknown name counts as the zone of the user; read them when a common program needs it
function zone(name: string): string | null {
  const key = name.toLowerCase().slice(0, 200);
  let found = zones.get(key);
  if (found === undefined) {
    if (zones.size > 2000) return null; // looking up an unknown name is slow, and no real file has so many
    // Some programs put a prefix before the name: "/mozilla.org/20050126_1/Europe/Berlin"
    const candidates = [name, WINDOWS[key], /[A-Za-z_]+\/[A-Za-z_-]+(?:\/[A-Za-z_-]+)?$/.exec(name.slice(0, 200))?.[0]];
    found = candidates.find((tz) => { try { return tz && new Intl.DateTimeFormat('en', { timeZone: tz }); } catch { return false; } }) ?? null;
    zones.set(key, found);
  }
  return found;
}

interface Property { name: string; params: Record<string, string>; value: string }
function parseLine(line: string): Property | null {
  let quoted = false, colon = -1;
  const cuts: number[] = [];
  for (let i = 0; i < line.length && colon < 0; i++) {
    const c = line[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === ';') cuts.push(i);
    else if (!quoted && c === ':') colon = i;
  }
  if (colon < 0) return null;
  const [name = '', ...rest] = [0, ...cuts].map((from, i) => line.slice(i ? from + 1 : 0, cuts[i] ?? colon));
  const params: Record<string, string> = {};
  for (const p of rest) {
    const eq = p.indexOf('=');
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replaceAll('"', '');
  }
  return { name: name.toUpperCase(), params, value: line.slice(colon + 1) };
}
const unescapeText = (text: string) => text.replace(/\\([\\;,nN])/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c));

function moment(value: string, tzid: string | undefined, home: string): Moment | null {
  const m = /^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d)?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (Number.isNaN(dayNumber(date)) || fromDayNumber(dayNumber(date)) !== date) return null; // "2026-02-31"
  if (m[4] === undefined) return { local: date, tz: null };
  if (+m[4] > 23 || +m[5]! > 59) return null;
  return { local: `${date}T${m[4]}:${m[5]}:${m[6] && +m[6] < 60 ? m[6] : '00'}`, tz: m[7] ? 'UTC' : (tzid && zone(tzid)) || home };
}
const instant = (m: Moment) => toInstant(m.local, m.tz ?? 'UTC');

function durationOf(text: string): { days: number; ms: number } | null {
  const m = /^\+?P(?:(\d{1,5})W)?(?:(\d{1,5})D)?(?:T(?:(\d{1,6})H)?(?:(\d{1,6})M)?(?:(\d{1,8})S)?)?$/.exec(text.trim());
  if (!m) return null;
  const n = (i: number) => Number(m[i] ?? 0);
  return { days: n(1) * 7 + n(2), ms: ((n(3) * 60 + n(4)) * 60 + n(5)) * 1000 };
}

const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const PARTS = new Set(['FREQ', 'INTERVAL', 'COUNT', 'UNTIL', 'BYDAY', 'BYMONTH', 'BYMONTHDAY', 'BYSETPOS', 'WKST']);
/** null = a rule outside of the supported part; the event then appears once. */
function ruleOf(text: string, home: string): Rule | null {
  if (text.length > 1000) return null; // every number in it is compared with every day
  const parts = new Map(text.toUpperCase().split(';').filter(Boolean).map((p) => p.split('=', 2) as [string, string]));
  if ([...parts.keys()].some((key) => !PARTS.has(key))) return null;
  const freq = parts.get('FREQ') ?? '';
  if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(freq)) return null;
  const numbers = (key: string) => (parts.get(key) ?? '').split(',').filter(Boolean).map(Number).filter(Number.isInteger);
  const byday = (parts.get('BYDAY') ?? '').split(',').flatMap((d) => {
    const m = /^([+-]?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/.exec(d.trim());
    return m ? [{ wd: DAYS.indexOf(m[2]!) + 1, n: Number(m[1] ?? 0) }] : [];
  });
  const [interval = 1] = numbers('INTERVAL'), [count = Infinity] = numbers('COUNT');
  const until = parts.has('UNTIL') ? moment(parts.get('UNTIL')!, undefined, home) : null;
  return { freq, interval: Math.max(1, interval), count, until, byday, bymonth: numbers('BYMONTH'), bymonthday: numbers('BYMONTHDAY'), bysetpos: numbers('BYSETPOS'), wkst: DAYS.indexOf(parts.get('WKST') ?? 'MO') + 1 || 1 };
}

function item(props: Property[], home: string): Item | null {
  const get = (name: string) => props.find((p) => p.name === name);
  const time = (p: Property | undefined) => (p ? moment(p.value, p.params.TZID, home) : null);
  const list = (name: string) => props.filter((p) => p.name === name).flatMap((p) => p.value.split(',').flatMap((v) => moment(v.split('/')[0]!, p.params.TZID, home) ?? []));
  const text = (name: string, max: number) => unescapeText(get(name)?.value ?? '').slice(0, max);
  const start = time(get('DTSTART'));
  if (!start) return null;
  const end = time(get('DTEND'));
  const length = durationOf(get('DURATION')?.value ?? '');
  const all_day = start.tz === null;
  const link = text('URL', 2000);
  return {
    uid: text('UID', 500), start,
    days: all_day ? Math.max(1, end ? dayNumber(end.local) - dayNumber(start.local) : length?.days ?? 1) : 0,
    ms: all_day ? 0 : Math.max(0, end ? instant(end) - instant(start) : length ? length.days * DAY + length.ms : 0),
    rule: get('RRULE') ? ruleOf(get('RRULE')!.value, home) : null, dates: list('RDATE'), excluded: list('EXDATE'), replaces: time(get('RECURRENCE-ID')),
    cancelled: get('STATUS')?.value.toUpperCase() === 'CANCELLED',
    title: text('SUMMARY', 500), description: text('DESCRIPTION', 5000), location: text('LOCATION', 500), url: /^https?:\/\//i.test(link) ? link : null,
  };
}

/** The VEVENTs of a file. */
function parse(ics: string, home: string): Item[] {
  const items: Item[] = [];
  let props: Property[] | null = null;
  let nested = 0; // VALARM has a DESCRIPTION too
  for (const line of ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (/^BEGIN:VEVENT\s*$/i.test(line)) [props, nested] = [[], 0];
    else if (props && /^BEGIN:/i.test(line)) nested++;
    else if (props && nested && /^END:/i.test(line)) nested--;
    else if (props && /^END:VEVENT\s*$/i.test(line)) {
      const found = item(props, home);
      if (found) items.push(found);
      props = null;
    } else if (props && !nested) {
      const p = parseLine(line);
      if (p) props.push(p);
    }
  }
  return items;
}
export const isCalendar = (ics: string) => /^\uFEFF?\s*BEGIN:VCALENDAR/i.test(ics);

/** Day numbers of the occurrences from the start on, up to `last`. */
function* repeat(rule: Rule, start: number, first: number, last: number, budget: { left: number }): Generator<number> {
  const { freq, interval, byday, bymonth, bymonthday } = rule;
  const date = new Date(start * DAY);
  const [year, month, dom, weekday] = [date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), weekdayOf(start)];
  const ofMonth = (y: number, m: number) => Date.UTC(y, m, 1) / DAY;
  /** First day and length of the period with this number. */
  const period = (k: number): [number, number] => {
    if (freq === 'DAILY') return [start + k, 1];
    if (freq === 'WEEKLY') return [start - ((weekday - rule.wkst + 7) % 7) + 7 * k, 7];
    const [from, to] = freq === 'MONTHLY' ? [ofMonth(year, month + k), ofMonth(year, month + k + 1)] : [ofMonth(year + k, 0), ofMonth(year + k + 1, 0)];
    return [from, to - from];
  };
  const matches = (day: number, from: number, length: number): boolean => {
    const d = new Date(day * DAY);
    const [m, md] = [d.getUTCMonth(), d.getUTCDate()];
    if (bymonth.length ? !bymonth.includes(m + 1) : freq === 'YEARLY' && !byday.length && !bymonthday.length && m !== month) return false;
    if (bymonthday.length) {
      const size = ofMonth(d.getUTCFullYear(), m + 1) - ofMonth(d.getUTCFullYear(), m);
      if (!bymonthday.includes(md) && !bymonthday.includes(md - size - 1)) return false;
    }
    if (byday.length) {
      const wd = weekdayOf(day);
      // "2MO" counts inside the month, in a yearly rule without months inside the year.
      const [begin, size] = freq === 'YEARLY' && bymonth.length ? [day - md + 1, ofMonth(d.getUTCFullYear(), m + 1) - ofMonth(d.getUTCFullYear(), m)] : [from, length];
      const fits = (n: number) => n === 0 || freq === 'DAILY' || freq === 'WEEKLY' || (n > 0 ? Math.floor((day - begin) / 7) + 1 === n : -(Math.floor((begin + size - 1 - day) / 7) + 1) === n);
      return byday.some((b) => b.wd === wd && fits(b.n));
    }
    if (bymonthday.length || freq === 'DAILY') return true;
    return freq === 'WEEKLY' ? weekdayOf(day) === weekday : md === dom;
  };
  const size = { DAILY: 1, WEEKLY: 7, MONTHLY: 31, YEARLY: 366 }[freq]!;
  // Only COUNT needs all occurrences since the start.
  const skip = rule.count === Infinity ? Math.max(0, Math.floor((first - start) / (size * interval)) - 1) : 0;
  let count = 0;
  for (let k = skip * interval; ; k += interval) {
    const [from, length] = period(k);
    if (from > last || Number.isNaN(from)) return;
    if ((budget.left -= length) < 0) return;
    let days: number[] = [];
    for (let day = from; day < from + length; day++) if (matches(day, from, length)) days.push(day);
    if (rule.bysetpos.length) days = days.filter((_, i) => rule.bysetpos.includes(i + 1) || rule.bysetpos.includes(i - days.length));
    for (const day of days) {
      if (day < start) continue;
      if (++count > rule.count || day > last) return;
      yield day;
    }
  }
}

/** All events between two days (inclusive) in the zone of the user, sorted by start. */
export function readCalendar(ics: string, from: string, to: string, home: string): CalendarEvent[] {
  if (zones.size > 1000) zones.clear();
  const items = parse(ics, home);
  const budget = { left: MAX_WORK };
  const [begin, end] = [toInstant(from, home), toInstant(addDays(to, 1), home)];
  const key = (m: Moment) => (m.tz === null ? m.local : String(instant(m)));
  const out: CalendarEvent[] = [];
  const replaced = new Map<string, Set<string>>();
  for (const i of items) {
    if (!i.replaces || !i.uid) continue;
    let set = replaced.get(i.uid);
    if (!set) replaced.set(i.uid, (set = new Set()));
    set.add(key(i.replaces));
  }

  for (const i of items) {
    if (i.cancelled || out.length >= MAX_EVENTS) continue;
    if ((budget.left -= DATE_WORK * (i.excluded.length + i.dates.length)) < 0) continue;
    const skip = new Set(i.excluded.map(key));
    const moved = i.replaces ? undefined : replaced.get(i.uid);
    const length = i.days || Math.ceil(i.ms / DAY);
    // One day more on both sides, because the zones differ. The exact comparison follows.
    const [first, last] = [dayNumber(from) - length - 1, dayNumber(to) + 1];
    const start = dayNumber(i.start.local);
    const at = (day: number): Moment => ({ ...i.start, local: fromDayNumber(day) + i.start.local.slice(10) });
    const seen = new Set<string>();
    const add = (m: Moment) => {
      const day = dayNumber(m.local);
      if (day < first || day > last || out.length >= MAX_EVENTS) return;
      const id = key(m);
      if (seen.has(id) || skip.has(id) || skip.has(m.local.slice(0, 10)) || moved?.has(id)) return;
      seen.add(id);
      const [title, description, location, url] = [i.title, i.description, i.location, i.url];
      const common = { id: `${i.uid}:${id}`, title, description, location, url };
      if (m.tz === null) {
        const until = addDays(m.local, i.days);
        if (m.local <= to && until > from) out.push({ ...common, all_day: true, start: m.local, end: until });
      } else {
        const t = Number(id);
        if (t < end && (t + i.ms > begin || t >= begin)) out.push({ ...common, all_day: false, start: new Date(t).toISOString(), end: new Date(t + i.ms).toISOString() });
      }
    };
    add(i.start); // always the first occurrence, even if the rule does not match it
    for (const m of i.dates) add({ ...m, tz: i.start.tz === null ? null : m.tz ?? i.start.tz, local: i.start.tz === null ? m.local.slice(0, 10) : m.local.length > 10 ? m.local : m.local + i.start.local.slice(10) });
    if (!i.rule || i.replaces) continue;
    const { until } = i.rule;
    for (const day of repeat(i.rule, start, first, last, budget)) {
      const m = at(day);
      if (until && (until.tz === null || m.tz === null ? m.local.slice(0, 10) > until.local.slice(0, 10) : day >= dayNumber(until.local) - 1 && instant(m) > instant(until))) break;
      add(m);
    }
  }
  const order = (e: CalendarEvent) => (e.all_day ? toInstant(e.start, home) : Date.parse(e.start));
  return out.sort((a, b) => order(a) - order(b) || (a.id < b.id ? -1 : 1));
}
