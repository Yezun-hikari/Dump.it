import type { Due, Duration, Lang } from '../types.ts';
import { dayNumber, fromDayNumber, toInstant, toLocal, weekdayOf, ymd, type NowContext } from './core.ts';
import { addUnit, first, isClock, unitMs, type Day, type Rule, type Unit } from './rule.ts';

/** Stands for text already taken by another token (quick add). Never part of a date, counts as an end of the sentence. */
export const FILLER = '\uFFFC';

// ---------- lexicon: German contains the English words as fallback ----------

type Table<T> = [src: string, value: T][];
/** Not followed by a letter or digit, nor by the rest of a longer number ("2.5", "1:1", "9-10"). */
const END = '(?![\\p{L}\\p{N}]|[-/.:]\\d)';
const umlauts = (s: string) => s.replace(/ä/g, '(?:ä|ae|a\u0308)').replace(/ö/g, '(?:ö|oe|o\u0308)').replace(/ü/g, '(?:ü|ue|u\u0308)');
const rx = (src: string) => new RegExp(`\\s*(?:${umlauts(src)})${END}`, 'iuy');
const any = (t: Table<unknown>) => t.map(([s]) => s).join('|');
const lookup = <T>(t: Table<T>, word: string): T | undefined => t.find(([s]) => new RegExp(`^(?:${umlauts(s)})$`, 'iu').test(word.trim()))?.[1];

function lexicon(lang: Lang) {
  const de = lang === 'de';
  const merge = <T>(en: Table<T>, german: Table<T>): Table<T> => (de ? [...german, ...en] : en);
  const pick = (en: string, german: string) => (de ? `${german}|${en}` : en);

  const weekdays = merge<number>(
    [['mon(?:day)?', 1], ['tue(?:s|sday)?', 2], ['wed(?:s|nesday)?', 3], ['thu(?:r|rs|rsday)?', 4], ['fri(?:day)?', 5], ['sat(?:urday)?', 6], ['sun(?:day)?', 7]],
    [['mo\\.?|montag', 1], ['di\\.?|dienstag', 2], ['mi\\.?|mittwoch', 3], ['do\\.?|donnerstag', 4], ['fr\\.?|freitag', 5], ['sa\\.?|samstag|sonnabend', 6], ['so\\.?|sonntag', 7]],
  );
  const months = merge<number>(
    [['jan(?:uary|\\.)?', 1], ['feb(?:ruary|\\.)?', 2], ['mar(?:ch|\\.)?', 3], ['apr(?:il|\\.)?', 4], ['may', 5], ['june?', 6], ['july?', 7],
      ['aug(?:ust|\\.)?', 8], ['sep(?:tember|t\\.?|\\.)?', 9], ['oct(?:ober|\\.)?', 10], ['nov(?:ember|\\.)?', 11], ['dec(?:ember|\\.)?', 12]],
    [['jan(?:uar|\\.)?|jänner', 1], ['feb(?:ruar|\\.)?', 2], ['märz|mär\\.?|mrz\\.?', 3], ['apr(?:il|\\.)?', 4], ['mai', 5], ['jun(?:i|\\.)?', 6], ['jul(?:i|\\.)?', 7],
      ['aug(?:ust|\\.)?', 8], ['sep(?:tember|t\\.?|\\.)?', 9], ['okt(?:ober|\\.)?', 10], ['nov(?:ember|\\.)?', 11], ['dez(?:ember|\\.)?', 12]],
  );
  const numbers = merge<number>(
    [['an?|one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9], ['ten', 10], ['eleven', 11], ['twelve', 12]],
    [['ein(?:s|e[rnms]?)?', 1], ['zwei', 2], ['drei', 3], ['vier', 4], ['fünf', 5], ['sechs', 6], ['sieben', 7], ['acht', 8], ['neun', 9], ['zehn', 10], ['elf', 11], ['zwölf', 12]],
  );
  const ordinals = merge<number>(
    [['first', 1], ['second', 2], ['third', 3], ['fourth', 4], ['fifth', 5], ['last', -1]],
    [['erste[rnsm]?', 1], ['zweite[rnsm]?', 2], ['dritte[rnsm]?', 3], ['vierte[rnsm]?', 4], ['fünfte[rnsm]?', 5], ['letzte[rnsm]?', -1]],
  );
  const units = merge<Unit>(
    [['m|mins?|minutes?', 'minute'], ['h|hrs?|hours?', 'hour'], ['days?', 'day'], ['work\\s?days?|weekdays?', 'workday'], ['weeks?', 'week'], ['months?', 'month'], ['quarters?', 'quarter'], ['years?', 'year']],
    [['min\\.|minuten?', 'minute'], ['std\\.?|stunden?', 'hour'], ['tag(?:e[ns]?)?', 'day'], ['werktag(?:e[ns]?)?', 'workday'], ['wochen?', 'week'], ['monat(?:e[ns]?)?', 'month'], ['quartal(?:e[ns]?)?', 'quarter'], ['jahr(?:e[ns]?)?', 'year']],
  );
  const tod = merge<string>(
    [['morning', '09:00'], ['afternoon|noon', '12:00'], ['evening|tonight', '19:00'], ['night', '22:00']],
    [['morgens?|früh', '09:00'], ['nachmittags?|mittags?', '12:00'], ['abends?', '19:00'], ['nachts?', '22:00']],
  );
  const holidays = merge<[m: number, d: number]>(
    [["new year(?:['’]?s)? day", [1, 1]], ["valentine(?:['’]?s day)?", [2, 14]], ['halloween', [10, 31]], ["new year(?:['’]?s)? eve", [12, 31]], ['(?:christmas|xmas) eve', [12, 24]], ['(?:christmas|xmas)(?: day)?', [12, 25]]],
    [['neujahr(?:stag)?', [1, 1]], ['valentin(?:stag)?', [2, 14]], ['silvester', [12, 31]], ['heilig(?:er\\s+)?abend', [12, 24]], ['weihnachten', [12, 25]]],
  );
  const adverbs = merge<Unit>(
    [['daily|everyday', 'day'], ['weekly', 'week'], ['monthly', 'month'], ['quarterly', 'quarter'], ['yearly', 'year']],
    [['werktags|wochentags', 'workday'], ['täglich', 'day'], ['wöchentlich', 'week'], ['monatlich', 'month'], ['vierteljährlich', 'quarter'], ['jährlich', 'year']],
  );
  const num = `(\\d{1,4}|${any(numbers)})`;
  const nth = pick('\\d{1,2}(?:st|nd|rd|th)', '\\d{1,2}\\.');
  const ord = `(${nth}|${any(ordinals)})`;
  const [unit, wd, mon] = [any(units), any(weekdays), any(months)].map((s) => `(${s})`) as [string, string, string];
  // German "5 am Montag" is not 5 a.m., so there "am" must touch the number
  const clock = `(\\d{1,2})(?:([:.])(\\d{2}))?${de ? '(\\s*uhr|\\s*pm|am)?' : '(\\s*[ap]\\.?m\\.?)?'}`;
  const hours = `(?:h|hrs?|hours?${de ? '|std\\.?|stunden?' : ''})`;
  const minutes = `(?:m|mins?|minutes?${de ? '|min\\.|minuten?' : ''})`;
  const year = '(?:,?\\s+((?:19|20)\\d\\d))?';
  const next = `(?:${pick('next', 'nächste[rnsm]?')})`;
  const self = `(?:${pick('this', 'diese[rnsm]?|kommende[rnsm]?')})`;

  return {
    weekdays, months, numbers, ordinals, units, tod, holidays, adverbs,
    num: rx(num), ord: rx(ord), nth: rx(`(${nth})`), unit: rx(unit), wd: rx(wd), mon: rx(mon), bareNumber: rx('(\\d{1,2})'),
    none: rx(pick('no (?:due )?date', 'kein (?:datum|fälligkeitsdatum)')),
    on: rx(pick('on(?:\\s+the)?', 'am|den')),
    today: rx(pick('today|tod', 'heute|heu')),
    tomorrow: rx(pick('tomorrow|tom|tmr', 'morgen|mor')),
    tonight: /\s*(?=tonight(?![\p{L}\p{N}]))/iuy, // only the day: the word itself is read as a part of the day
    tomorrowGlued: /\s*tom(?=(?:morning|afternoon|evening|night)(?![\p{L}\p{N}]))/iuy,
    dayAfterTomorrow: rx(pick('day after tomorrow', 'übermorgen')),
    yesterday: rx(pick('yesterday', 'gestern')),
    nextWeek: rx(`${next}\\s+(?:${pick('week', 'woche')})`),
    nextMonth: rx(`${next}\\s+(?:${pick('month', 'monat')})`),
    nextYear: rx(`${next}\\s+(?:${pick('year', 'jahr')})`),
    thisPart: /\s*(?:this|diesen)\s+(?=(?:morning|afternoon|evening|night|morgen|nachmittag|abend)(?![\p{L}\p{N}]))/iuy,
    thisWeekend: rx(`(?:${de ? 'am|' : ''}on(?:\\s+the)?|at\\s+the)\\s+(?:${self}\\s+)?(?:${pick('weekend', 'wochenende')})|${de ? '(?:an\\s+)?' : ''}${self}\\s+(?:${pick('weekend', 'wochenende')})`),
    nextWeekend: rx(`${de ? '(?:am\\s+)?' : ''}${next}\\s+(?:${pick('weekend', 'wochenende')})`),
    weekend: rx(pick('weekend', 'wochenende')),
    laterThisWeek: rx(pick('later this week', 'später (?:in )?diese[rn]? woche')),
    someday: rx(pick('someday', 'irgendwann')),
    firstDay: rx(pick('first day', 'erster tag')),
    endOfMonth: rx(pick('end of (?:the )?month', 'monatsende|ende des monats')),
    inUnits: rx(`(?:in\\s+|\\+\\s*)${num}\\s*${unit}`),
    offset: rx(`${num}\\s*${unit}\\s+(?:(${pick('before', 'vor')})|${pick('after', 'nach')})(?:\\s+(?:${pick('the', 'dem|der')}))?`),
    weekday: rx(`(?:(${next})|${self})?\\s*${wd}`),
    partOfMonth: rx(`(?:(${pick('(?:start|beginning) of', 'anfang')})|(${pick('end of', 'ende')})|${pick('mid', 'mitte')})[\\s-]+${mon}${year}`),
    ordinalInMonth: rx(`${ord}\\s*${wd}\\s*(?:(?:${pick('of|in', 'im|in')})\\s+)?${mon}`),
    dayMonth: rx(`(\\d{1,2})(${pick('st|nd|rd|th', '\\.')})?\\s*(?:of\\s+)?${mon}${year}`),
    monthDay: rx(`${mon}\\s*(\\d{1,2})(st|nd|rd|th)?${year}`),
    everyMonth: rx(pick('of (?:each|every) month', '(?:jeden|jedes) monats?')),
    ofMonth: rx(pick('of (?:the|each|every) month', '(?:im|des|jeden|jedes) monats?')),
    inMonth: rx(`(?:(?:${pick('of|in', 'im|in')})\\s+)?${mon}`),
    holiday: rx(`${de ? '((?:zu|an)\\s+)?' : '()'}(${any(holidays)})`),
    // times
    range: rx(`(from\\s+|at\\s+|@\\s*${de ? '|von\\s+|vom\\s+|um\\s+' : ''})?${clock}\\s*(?:-|–|to|until|till${de ? '|bis' : ''})\\s*${clock}`),
    clock: rx(`(${pick('at', 'um')}|@)?\\s*${clock}`),
    clockAfter: rx(`(?:um\\s+)?(\\d{1,2})\\s*uhr\\s*(\\d{2})`),
    spoken: rx(`(?:um\\s+)?(?:(halb)|(viertel\\s+nach)|dreiviertel|viertel\\s+vor)\\s+${num}`),
    clock4: rx(`(?:${pick('at', 'um')}|@)\\s*([01]\\d|2[0-3])([0-5]\\d)`),
    clockShort: rx(`(?:(?:${pick('at', 'um')}|@)\\s*)?(\\d{1,2}):(\\d)`),
    part: rx(`(in the\\s+|at\\s+${de ? '|am\\s+|in der\\s+|zu\\s+|zur\\s+' : ''})?(${any(tod)})`),
    minutes: rx(`(?:${num}\\s*${hours}(?:\\s*(?:and|und)?\\s*(\\d{1,2})\\s*${minutes})?|${num}(\\s*${minutes}))`),
    for: rx(pick('for', 'für')),
    comma: /\s*,/y,
    // recurring
    every: rx(pick('(?:every|ev)(!)?', '(?:jede[rnsm]?|jed|alle)(!)?')),
    after: rx(pick('after', 'nach')),
    adverb: rx(`(${any(adverbs)})`),
    dayAdverb: /\s*(montag|dienstag|mittwoch|donnerstag|freitag|samstag|sonnabend|sonntag)s(?![\p{L}\p{N}])/iuy,
    other: rx(pick('other', 'zweite[rnsm]?|zweit')),
    listSep: rx(`(?:,(?:\\s*(?:and|und|&))?|and|und|&)(?:\\s+(?:${pick('every', 'jede[rnsm]?')}))?(?=\\s*[\\p{L}\\p{N}])`.replace(END, '')),
    start: rx(pick('starting(?:\\s+(?:on|at|from))?|from', 'ab(?:\\s+dem)?|vom|von')),
    end: rx(pick('ending(?:\\s+on)?|until|till', 'bis(?:\\s+zum)?')),
    endIn: rx(`ending\\s+in\\s+${num}\\s*${unit}`),
    forUnits: rx(`(?:${pick('for', 'für')})\\s+${num}\\s*${unit}`),
  };
}
type Lexicon = ReturnType<typeof lexicon>;
type Pattern = { [K in keyof Lexicon]: Lexicon[K] extends RegExp ? K : never }[keyof Lexicon];
const lexicons: Partial<Record<Lang, Lexicon>> = {};

// ---------- parser ----------

/** Surroundings of a match, to reject ordinary words inside a sentence. */
interface Around { before: string; word: string; after: string; pre: string /* "on", "on the", "am" */; timed: boolean }
type Check = (a: Around) => boolean; // true = really a date
interface DateHit { day: number; time?: string; ok?: Check }
interface TimeHit {
  time: string; minutes?: number; ok?: Check;
  part?: boolean; // only "in the evening", no clock
  exact?: boolean; // am / pm given
  nextDay?: boolean; // "Friday night at 2" is Saturday
}
interface Candidate { end: number; ok: boolean; due: () => Due | null; minutes?: number }
interface Edit { start: number; end: number; text: string }

const atEnd = (after: string) => /^[\s\uFFFC.,;:!?)\]]*$/u.test(after);
/** The phrase is complete: end, punctuation, another token or a preposition follows; "at 10 houses" is not. */
const closed = (after: string) =>
  /^\s*(?:$|[.,;:!?)\]]|\uFFFC|(?:with|for|in|at|on|from|to|and|or|by|mit|bei|beim|im|für|an|am|zu|zum|zur|und|oder|von|wegen)(?![\p{L}\p{N}]))/iu.test(after);

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
/** Minutes since midnight, or null for an impossible time. */
function clockMinutes(h: string, m: string | undefined, suffix: string | undefined): number | null {
  const meridiem = /[ap]/i.exec(suffix?.replace(/uhr/i, '') ?? '')?.[0].toLowerCase();
  let hour = +h;
  if (meridiem) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (meridiem === 'p' ? 12 : 0);
  }
  return hour > 23 || +(m ?? 0) > 59 ? null : hour * 60 + +(m ?? 0);
}

class Parser {
  i = 0;
  readonly lx: Lexicon;
  readonly today: number;
  /** Dates without a year and weekdays are searched from here; `inclusive`: the day itself counts for a weekday. */
  base: number;
  inclusive = false;
  /** Inside of "2 days before ...". Not again in there: every level would be read twice, which takes exponential time. */
  private inOffset = false;

  readonly t: string;
  readonly lang: Lang;
  readonly ctx: NowContext;
  /** Inside a sentence: words that are only sometimes dates are checked. */
  readonly strict: boolean;

  constructor(t: string, lang: Lang, ctx: NowContext, strict: boolean) {
    this.t = t;
    this.lang = lang;
    this.ctx = ctx;
    this.strict = strict;
    this.lx = lexicons[lang] ??= lexicon(lang);
    this.today = this.base = dayNumber(ctx.now);
  }

  eat(name: Pattern): RegExpExecArray | null {
    const re = this.lx[name] as RegExp;
    re.lastIndex = this.i;
    const m = re.exec(this.t);
    if (m) this.i = re.lastIndex;
    return m;
  }
  /** Runs a rule and moves back when it fails. */
  attempt<T>(f: () => T | null | undefined | false): T | null {
    const at = this.i;
    const r = f();
    if (r === null || r === undefined || r === false) { this.i = at; return null; }
    return r;
  }
  number = (word: string): number => (/^\s*\d/.test(word) ? +word : lookup(this.lx.numbers, word)!);
  ordinal = (word: string): number => (/^\s*\d/.test(word) ? parseInt(word, 10) : lookup(this.lx.ordinals, word)!);
  unit = (word: string): Unit => lookup(this.lx.units, word)!;

  // ---------- one-time dates ----------

  date(): DateHit | null {
    return this.attempt(() => this.relative()) ?? this.attempt(() => this.calendar(!!this.eat('on')));
  }

  private relative(): DateHit | null {
    const { today, ctx } = this;
    const weekStart = today - ((weekdayOf(today) - ctx.week_start + 7) % 7);
    // short forms are also names or words (Tom, Tod, Heu): only "tom 3pm", "tom morning"
    const short: Check = ({ word, timed, after }) => word.length > 3 || /^tmr$/i.test(word) || (timed && word === word.toLowerCase() && !/^\s*at\b/.test(after));
    if (this.eat('dayAfterTomorrow')) return { day: today + 2 };
    if (this.eat('tonight')) return { day: today };
    if (this.eat('thisPart')) return { day: today, ok: (a) => a.timed };
    if (this.eat('today')) return { day: today, ok: short };
    if (this.eat('tomorrowGlued')) return { day: today + 1 };
    if (this.eat('tomorrow')) return { day: today + 1, ok: (a) => short(a) && !/\bguten\s*$/i.test(a.before) };
    if (!this.strict && this.eat('yesterday')) return { day: today - 1 };
    if (this.eat('nextWeek')) {
      const wd = this.attempt(() => this.eat('wd'));
      return { day: weekStart + 7 + (((wd ? lookup(this.lx.weekdays, wd[1]!)! : ctx.next_week) - ctx.week_start + 7) % 7) };
    }
    const weekend = today + ((ctx.weekend - weekdayOf(today) + 7) % 7);
    if (this.eat('thisWeekend')) return { day: weekend };
    if (this.eat('nextWeekend')) return { day: weekend + 7 };
    if (this.eat('nextMonth')) return { day: addUnit(today, 1, 'month') };
    if (this.eat('nextYear')) return { day: ymd(+ctx.now.slice(0, 4) + 1, 1, 1) };
    if (this.eat('laterThisWeek')) return { day: Math.min(today + 2, weekStart + 6) };
    if (this.eat('someday')) return { day: addUnit(today, 2, 'month') };
    const [y, mo] = [+ctx.now.slice(0, 4), +ctx.now.slice(5, 7)];
    if (this.eat('endOfMonth')) return { day: ymd(y, mo, 31) };
    if (!this.strict && this.eat('firstDay')) return { day: ymd(y, mo + 1, 1) };

    const plus = this.attempt(() => this.eat('inUnits'));
    if (plus) {
      const n = this.number(plus[1]!), unit = this.unit(plus[2]!);
      if (this.strict && /\sm$/i.test(plus[0])) return null; // metres
      if (!isClock(unit)) return { day: addUnit(today, n, unit) };
      const l = toLocal(toInstant(ctx.now, ctx.tz) + n * unitMs(unit), ctx.tz);
      return { day: dayNumber(l), time: l.slice(11, 16) };
    }
    const off = this.inOffset ? null : this.eat('offset');
    if (off) {
      const unit = this.unit(off[2]!), n = this.number(off[1]!) * (off[3] ? -1 : 1);
      const at = this.i, base = this.base;
      const inner = () => {
        this.inOffset = true;
        const hit = this.date();
        this.inOffset = false;
        return hit;
      };
      const target = isClock(unit) ? null : inner();
      if (!target || target.time) return null;
      let day = addUnit(target.day, n, unit);
      if (day < today) { // "6 weeks before 21 Jul" said in June means next year
        this.i = at;
        this.base = target.day + 1;
        day = addUnit(inner()!.day, n, unit);
        this.base = base;
      }
      return { day };
    }
    return null;
  }

  private calendar(pre: boolean): DateHit | null {
    const { base } = this;
    const wd = this.eat('weekday');
    if (wd) {
      const w = lookup(this.lx.weekdays, wd[2]!)!;
      if (wd[1]) return { day: this.today - ((weekdayOf(this.today) - this.ctx.week_start + 7) % 7) + 7 + ((w - this.ctx.week_start + 7) % 7) };
      const exact = this.attempt(() => { this.eat('comma'); this.eat('on'); return this.monthDay() ?? this.numeric(); }); // "Fri, 27 Jan"
      if (exact) return { day: exact.day };
      const delta = (w - weekdayOf(base) + 7) % 7;
      return { day: base + (delta || (this.inclusive ? 0 : 7)), ok: weekdayIsMeant };
    }
    const nthDay = this.attempt(() => this.ordinalInMonth());
    if (nthDay) return nthDay;
    const part = this.eat('partOfMonth');
    if (part) {
      const m = lookup(this.lx.months, part[3]!)!, y = part[4] ? +part[4] : +fromDayNumber(base).slice(0, 4);
      const inYear = (k: number) => ymd(y + k, m, part[1] ? 1 : part[2] ? 31 : 15);
      return { day: part[4] || inYear(0) >= base ? inYear(0) : inYear(1) };
    }
    const md = this.monthDay() ?? this.numeric();
    if (md) return md;
    const holiday = this.eat('holiday');
    if (holiday) {
      const [m, d] = lookup(this.lx.holidays, holiday[2]!)!;
      // names of people and compounds: "Valentin anrufen", "Halloween costume"
      return { day: this.yearly(d, m)!, ok: (a) => !!a.pre || a.timed || (!!holiday[1] && !/valentin$/i.test(a.word))
        || (atEnd(a.after) && !/\bvalentine?$/i.test(a.word) && !/(?<!\p{L})(?:for|für|before|after|vor|nach)\s*$/iu.test(a.before)) };
    }
    const nth = this.eat('nth');
    if (nth) {
      const d = parseInt(nth[1]!, 10);
      if (d < 1 || d > 31) return null;
      const from = fromDayNumber(base);
      for (let k = 0; ; k++) {
        const day = ymd(+from.slice(0, 4), +from.slice(5, 7) + k, d);
        if (day >= base && +fromDayNumber(day).slice(8) === d)
          return { day, ok: (a) => a.timed || (pre ? closed(a.after) : !a.word.endsWith('.') && atEnd(a.after)) };
      }
    }
    return null;
  }

  /** Next such day on or after `base`; null when the month never has it. */
  private yearly(d: number, m: number, year?: string): number | null {
    const y = year ? +year : +fromDayNumber(this.base).slice(0, 4);
    if (m < 1 || m > 12 || d < 1) return null;
    for (let k = 0; k <= (year ? 0 : 8); k++) {
      const day = ymd(y + k, m, d);
      if (+fromDayNumber(day).slice(8) === d && (year || day >= this.base)) return day;
    }
    return null;
  }

  private monthDay(): DateHit | null {
    return this.attempt(() => {
      const dm = this.eat('dayMonth');
      const md = dm ? null : this.eat('monthDay');
      if (!dm && !md) return null;
      const [d, name, suffix, year] = dm ? [dm[1]!, dm[3]!, dm[2], dm[4]] : [md![2]!, md![1]!, md![3], md![4]];
      const day = this.yearly(+d, lookup(this.lx.months, name)!, year);
      if (day === null) return null;
      return { day, ok: (a) => {
        if (a.pre || a.timed || suffix || year) return true;
        if (dm) return !/^(?:may|mar|march)$/.test(name) || atEnd(a.after); // "5 may attend"
        if (this.lang === 'de' && /^jan$/i.test(name)) return false;
        return !/^(?:jan|mar|march|april|may|mai|june|august)$/i.test(name) || closed(a.after); // names and verbs: "May 5 people come"
      } };
    });
  }

  private numeric(): DateHit | null {
    return this.attempt(() => {
      const m = NUMERIC.exec(this.sticky());
      if (!m) return null;
      this.i += m[0].length;
      const [, y, , m1, d1, a, sep, b, y2, da, mb, sa, sb] = m;
      if (y) return wrap(this.yearly(+d1!, +m1!, y));
      if (da) return wrap(this.yearly(+da, +mb!));
      const [p, q] = a ? [+a, +b!] : [+sa!, +sb!];
      const dayFirst = sep === '.' || p > 12 || (q <= 12 && this.ctx.date_format === 'DMY');
      const day = this.yearly(dayFirst ? p : q, dayFirst ? q : p, y2 && (y2.length === 2 ? '20' + y2 : y2));
      // fractions and "24/7"
      return wrap(day, a ? undefined : (r) => !!r.pre || r.timed || !(p < q && q <= 4) && !(p === 24 && q === 7));
    });
  }
  private sticky = () => this.t.slice(this.i, this.i + 24);

  private ordinalInMonth(): DateHit | null {
    const m = this.eat('ordinalInMonth');
    if (!m) return null;
    const n = this.ordinal(m[1]!), wd = lookup(this.lx.weekdays, m[2]!)!, month = lookup(this.lx.months, m[3]!)!;
    if (n === 0 || n > 5) return null;
    const day = first({ days: [{ k: 'weekday', wd, n, m: month }], from_completion: false, time: null, end: null }, this.base, false, this.ctx);
    return day ? { day: dayNumber(day) } : null;
  }

  // ---------- times ----------

  /** `linked`: directly after a date or rule, where a number is less ambiguous. */
  time(linked: boolean): TimeHit | null {
    const range = this.attempt(() => this.range(linked));
    if (range) return range;
    const clock = this.attempt(() => this.spoken()) ?? this.attempt(() => this.clock(linked));
    if (clock) { // "8 Uhr abends"
      const p = this.attempt(() => { const x = this.eat('part'); return x && (x[1] || /s$/i.test(x[2]!)) && x; });
      return p ? this.inPart(clock, p[2]!) : clock;
    }
    return this.attempt(() => {
      const p = this.eat('part');
      if (!p) return null;
      const ok: Check = () => linked || !!p[1] || /^(?:morgen|(?:nach)?mittag|abend|nacht)s$/i.test(p[2]!);
      const exact = this.attempt(() => { // "heute Abend um 8"
        const from = this.i;
        const t = this.attempt(() => this.range(true)) ?? this.attempt(() => this.spoken()) ?? this.clock(true);
        return t && (!this.strict || !t.ok || t.ok(this.around(from, this.i, from, '', true))) && t;
      });
      if (!exact) return { time: lookup(this.lx.tod, p[2]!)!, part: true, ok };
      const t = this.inPart(exact, p[2]!);
      return { ...t, ok, nextDay: /^(?:night|nachts?)$/i.test(p[2]!) && t.time < '06:00' };
    });
  }

  /** Moves an hour of the 12-hour clock into the part of the day. */
  private inPart(t: TimeHit, part: string): TimeHit {
    const hour = +t.time.slice(0, 2), name = lookup(this.lx.tod, part)!;
    if (t.exact || hour > 12) return t;
    const later = name === '19:00' ? hour < 12 : name === '12:00' ? hour < (/^nach|^after/i.test(part) ? 12 : 6) : name === '22:00' && hour > 5 && hour < 12;
    const moved = later ? hour + 12 : name === '22:00' && hour === 12 ? 0 : hour;
    return { ...t, time: pad(moved) + t.time.slice(2) };
  }

  /** "halb 8", "viertel nach 8", "dreiviertel 8" */
  private spoken(): TimeHit | null {
    const m = this.lang === 'de' ? this.eat('spoken') : null;
    if (!m || /^ein(?!s)/i.test(m[3]!)) return null; // "halb ein Brot"
    const n = this.number(m[3]!);
    if (n < 1 || n > 24) return null;
    return at((n === 1 && !m[2] ? 13 : n) * 60 + (m[1] ? -30 : m[2] ? 15 : -15) - (n === 24 && m[2] ? 1440 : 0));
  }

  private range(linked: boolean): TimeHit | null {
    const m = this.eat('range');
    if (!m) return null;
    const [, from, h1, sep1, m1, s1, h2, sep2, m2, s2] = m;
    const uhr = /uhr/i.test((s1 ?? '') + (s2 ?? ''));
    if ((sep1 === '.' || sep2 === '.') && !uhr) return null;
    const b = clockMinutes(h2!, m2, s2);
    let a = clockMinutes(h1!, m1, s1 ?? s2);
    if (a !== null && b !== null && a > b && !s1) a = clockMinutes(h1!, m1, undefined); // 11-1pm
    if (a === null || b === null || a === b) return null;
    if (!sep2 && !s2 && this.attempt(() => { if (this.t[this.i] === '.') this.i++; return this.eat('mon'); })) return null; // "9am until 3 Nov"
    const marked = !!(sep1 || sep2 || s1 || s2);
    return { time: hhmm(a), minutes: (b - a + 1440) % 1440, exact: /[ap]/i.test(`${s1 ?? ''}${s2 ?? ''}`.replace(/uhr/gi, '')), ok: ({ after }) => marked || ((linked || !!from) && closed(after)) };
  }

  private clock(linked: boolean): TimeHit | null {
    const after = this.lang === 'de' ? this.eat('clockAfter') : null; // "18 Uhr 30"
    if (after) return at(clockMinutes(after[1]!, after[2], undefined));
    const m = this.attempt(() => {
      const c = this.eat('clock');
      // a bare number is a time only after "at"; "7.30" only with "Uhr"
      return c && (c[1] || c[3] || c[5]) && !(c[3] === '.' && !/uhr/i.test(c[5] ?? '')) ? c : null;
    });
    if (m) {
      const [, prefix, h, sep, min, suffix] = m;
      const hit = at(clockMinutes(h!, min, suffix), ({ after: rest }) => {
        if (suffix) return true;
        if (sep) return !!prefix || linked || h!.length === 2 || +min! % 15 === 0; // "John 3:16"
        return linked ? !/^\s*[%€$£]/.test(rest) : closed(rest);
      });
      return hit && { ...hit, exact: /[ap]/i.test(suffix ?? '') };
    }
    const four = this.eat('clock4');
    if (four) return at(clockMinutes(four[1]!, four[2], undefined), () => linked);
    const short = linked ? this.eat('clockShort') : null;
    return short && at(clockMinutes(short[1]!, short[2], undefined));
  }

  /** "1h30m", "25 minutes" */
  minutes(): number | null {
    return this.attempt(() => {
      const m = this.eat('minutes');
      if (!m || (this.strict && /^\s+m$/i.test(m[4] ?? ''))) return null; // "for 10 m of cable"
      return m[1] ? this.number(m[1]) * 60 + +(m[2] ?? 0) : this.number(m[3]!);
    });
  }
  duration = (): number | null => this.attempt(() => this.eat('for') && (this.minutes() || null));

  // ---------- phrases ----------

  private around(start: number, end: number, wordStart: number, pre: string, timed: boolean): Around {
    return { before: this.t.slice(0, start), word: this.t.slice(wordStart, end).trim(), after: this.t.slice(end), pre, timed };
  }

  /** "Fri at 7pm", "3pm tomorrow", "at 16:00": every possible end, shortest first. */
  oneTime(): Candidate[] {
    const start = this.i, out: Candidate[] = [];
    const make = (day: number, time: string | null | undefined, end: number, ok: boolean, minutes?: number) =>
      out.push({ end, ok, minutes, due: () => this.due(day, time ?? null, this.t.slice(start, end).trim(), false) });
    const dated = (timed: boolean) => {
      const from = this.i;
      const pre = this.attempt(() => this.eat('on'))?.[0] ?? '';
      const wordStart = this.i;
      this.i = from;
      const hit = this.date();
      return hit && { hit, end: this.i, ok: (t: boolean) => !hit.ok || hit.ok(this.around(from, this.i, wordStart, pre, timed || t)) };
    };
    const d = dated(false);
    if (d) {
      make(d.hit.day, d.hit.time, d.end, d.ok(false));
      if (d.hit.time) return out;
      this.eat('comma');
      const gap = this.i;
      const t = this.time(true);
      if (t && !/^\s*,\s*morgen$/i.test(this.t.slice(d.end, this.i))) { // "heute, morgen" are two days
        const end = this.i;
        const timeOk = !t.ok || t.ok(this.around(gap, end, gap, '', true));
        this.i = d.end;
        make(d.hit.day + (t.nextDay ? 1 : 0), t.time, end, timeOk && d.ok(true), t.minutes);
      }
      return out;
    }
    this.i = start;
    const t = this.time(false);
    if (!t) return out;
    const end = this.i;
    const passed = `${fromDayNumber(this.today)}T${t.time}` <= this.ctx.now.slice(0, 16);
    make(this.today + (passed ? 1 : 0), t.time, end, !t.ok || t.ok(this.around(start, end, start, '', false)), t.minutes);
    this.eat('comma');
    const d2 = dated(true);
    if (d2 && !d2.hit.time) make(d2.hit.day, t.time, d2.end, d2.ok(true), t.minutes);
    return out;
  }

  private due(day: number, time: string | null, string: string, is_recurring: boolean): Due | null {
    const date = fromDayNumber(day);
    return date.startsWith('+') ? null : { date: time ? `${date}T${time}:00` : date, timezone: null, string, lang: this.lang, is_recurring };
  }

  /** Recurring phrase; candidates grow clause by clause. `rule` ignores the start, which is only part of the stored date. */
  recurring(): (Candidate & { rule: () => Rule | null })[] {
    const out: (Candidate & { rule: () => Rule | null })[] = [];
    const from = this.i;
    const lead = this.time(false); // "in the evening every weds"
    const begin = this.i;
    const edits: Edit[] = [];
    const adverb = this.eat('adverb');
    const days = adverb ? null : this.dayAdverbs() ?? this.attempt(() => this.dayOfEveryMonth());
    let done = false, all = false;
    let body: Body | null;
    if (adverb) body = this.onDay({ every: { n: 1, unit: lookup(this.lx.adverbs, adverb[1]!)! } });
    else if (days) body = { days };
    else if (this.eat('after')) {
      const n = this.eat('num'), u = n && this.eat('unit');
      if (!u || !this.number(n[1]!) || /^\s*(?:an?|ein\p{L}*)$/iu.test(n[1]!)) return out;
      const unit = this.unit(u[1]!);
      const german = /^\s*nach/i.test(this.t.slice(begin));
      done = true;
      body = { every: { n: this.number(n[1]!), unit } };
      edits.push({ start: skipSpace(this.t, begin), end: this.i, text: german ? `alle! ${n[1]} ${NOMINATIVE[unit]}` : `every! ${n[1]} ${u[1]}` });
    } else {
      const every = this.eat('every');
      if (!every) return out;
      done = every[0].endsWith('!');
      all = /^\s*alle/i.test(every[0]);
      body = this.attempt(() => this.body(all));
    }
    if (!body) return out;

    let time = lead?.time ?? body.time ?? null;
    const bodyEnd = this.i;
    let replaceable = !time || !!(lead ?? body).part;
    let minutes = lead?.minutes ?? body.minutes;
    let start: number | null = null;
    let end: { at: number; days: (s: number) => number; edit: Edit } | null = null;
    const push = (ok: boolean) => {
      const state = { time, minutes, start, end, edits: [...edits], stop: this.i };
      const rule = (): Rule => ({
        days: body.days, every: body.every, from_completion: done, time: state.time,
        end: state.end && state.end.days(state.start ?? this.today),
      });
      out.push({
        end: state.stop, ok, minutes: state.minutes, rule,
        due: () => {
          const r = rule();
          // a series that is already over stays a valid rule: its date is the last day
          const value = first(r, state.start, !!body.skip, this.ctx) ?? (r.end === null ? null : fromDayNumber(r.end) + (r.time ? `T${r.time}` : ''));
          if (!value) return null;
          const all = [...state.edits];
          if (state.end) all.push({ ...state.end.edit, text: `${this.lang === 'de' ? 'bis' : 'until'} ${fromDayNumber(r.end!)}` });
          let string = this.t.slice(from, state.stop);
          // from the 29th on, "every month" alone would drift to the 28th after February
          const d = +value.slice(8, 10);
          if (!done && body.every?.unit === 'month' && body.every.n === 1 && d > 28)
            all.push({ start: skipSpace(this.t, begin), end: bodyEnd, text: this.lang === 'de' ? `jeden ${d}.` : `every ${d}${d === 31 ? 'st' : 'th'}` });
          for (const e of all.sort((a, b) => b.start - a.start)) string = string.slice(0, e.start - from) + e.text + string.slice(e.end - from);
          string = string.replace(/\s+/g, ' ').replace(/ ,/g, ',').replace(/[\s,]+$/, '').trim();
          return this.due(dayNumber(value), value.slice(11, 16) || null, string, true);
        },
      });
    };
    push(!body.edge || closed(this.t.slice(this.i)));
    for (;;) {
      const clauseFrom = this.i;
      this.eat('comma');
      const at = skipSpace(this.t, this.i);
      const t = replaceable ? this.time(true) : null;
      if (t && (!t.ok || !this.strict || t.ok(this.around(at, this.i, at, '', true)))) {
        time = t.time; minutes = t.minutes ?? minutes; replaceable = false;
        push(true);
        continue;
      }
      this.i = at;
      if (start === null && this.eat('start')) {
        const d = this.bound(this.today);
        if (d) {
          start = d.day;
          edits.push({ start: at, end: this.i, text: '' });
          push(true);
          continue;
        }
        const st = replaceable ? this.time(true) : null;
        if (st) {
          time = st.time; replaceable = false;
          edits.push({ start: at, end: this.i, text: `${this.lang === 'de' ? 'um' : 'at'} ${time}` });
          push(true);
          continue;
        }
        this.i = at;
      }
      if (!end) {
        const days = this.endClause();
        if (days) {
          end = { at, days, edit: { start: at, end: this.i, text: '' } };
          push(true);
          continue;
        }
      }
      this.i = clauseFrom;
      return out;
    }
  }

  /** "montags", "montags und mittwochs" */
  private dayAdverbs(): Day[] | null {
    const out: Day[] = [];
    const next = () => {
      const m = this.lang === 'de' ? this.eat('dayAdverb') : null;
      return m && out.push({ k: 'weekday', wd: lookup(this.lx.weekdays, m[1]!)! });
    };
    if (next()) while (this.attempt(() => this.eat('listSep') && next()));
    return out.length ? out : null;
  }

  /** "on the 1st of every month", "am 1. jeden Monats" */
  private dayOfEveryMonth(): Day[] | null {
    this.eat('on');
    const o = this.eat('nth');
    const d = o ? parseInt(o[1]!, 10) : 0;
    return d >= 1 && d <= 31 && this.eat('everyMonth') ? [{ k: 'date', d }] : null;
  }

  /** Start or end of a series: the first such day on or after `base`. */
  private bound(base: number): DateHit | null {
    const old = this.base;
    this.base = base;
    this.inclusive = true;
    const d = this.date();
    this.base = old;
    this.inclusive = false;
    return d && !d.time ? d : null;
  }

  private endClause(): ((start: number) => number) | null {
    return this.attempt(() => {
      const inUnits = this.eat('endIn');
      const m = inUnits ?? this.eat('forUnits');
      if (m) {
        const n = this.number(m[1]!), unit = this.unit(m[2]!);
        if (isClock(unit) || !n) return null; // "for 2 hours" is a duration
        if (unit === 'workday') return (s: number) => addUnit(inUnits ? s : s - 1, n, unit);
        return (s: number) => addUnit(s, n, unit) - (inUnits ? 0 : 1); // "for 5 days" = 5 days including the first
      }
      if (!this.eat('end')) return null;
      const at = this.i;
      if (!this.bound(this.today)) return null;
      return (s: number) => {
        const back = this.i;
        this.i = at;
        const day = this.bound(s)!.day;
        this.i = back;
        return day;
      };
    });
  }

  /** What follows "every". `all` = German "alle", which only takes intervals. */
  private body(all: boolean): Body | null {
    if (!all) {
      const t = this.attempt(() => {
        const at = this.i, hit = this.time(false);
        return hit && !/^\s*(?:at|um|@|in|am|zu)/i.test(this.t.slice(at)) && hit;
      });
      if (t) return { every: { n: 1, unit: 'day' }, time: t.time, minutes: t.minutes, part: t.part };
      const other = this.attempt(() => {
        if (!this.eat('other')) return null;
        const u = this.eat('unit');
        if (u) return { every: { n: 2, unit: this.unit(u[1]!) } };
        const wd = this.eat('weekend') ? this.ctx.weekend : lookup(this.lx.weekdays, this.eat('wd')?.[1] ?? '');
        if (!wd || this.attempt(() => this.eat('ofMonth') ?? this.eat('inMonth'))) return null; // "jeden zweiten Freitag im Januar"
        return { every: { n: 2, unit: 'week' as const, wd }, skip: true };
      });
      if (other) return other;
    }
    const interval = this.attempt(() => {
      const n = this.eat('num'), u = n && this.eat('unit');
      return u && this.number(n[1]!) > 0 && { every: { n: this.number(n[1]!), unit: this.unit(u[1]!) } };
    });
    if (interval) return this.onDay(interval);
    const single = this.attempt(() => {
      const u = this.eat('unit');
      const unit = u && this.unit(u[1]!);
      return unit && unit !== 'minute' && u[1]!.length > 1 && (!all || unit === 'workday') && { every: { n: 1, unit } };
    });
    if (single) return this.onDay(single);
    if (all) return null;
    if (this.eat('weekend')) return { days: [{ k: 'weekday', wd: this.ctx.weekend }] };
    const nthUnit = this.attempt(() => {
      const o = this.eat('ord'), u = o && this.eat('unit');
      if (!u) return null;
      const n = this.ordinal(o[1]!), unit = this.unit(u[1]!);
      if (unit === 'day' && (Math.abs(n) === 1 || this.attempt(() => this.eat('ofMonth')))) {
        this.attempt(() => this.eat('ofMonth'));
        return n && n <= 31 ? { days: [{ k: 'date' as const, d: n }] } : null;
      }
      return unit !== 'workday' && n > 1 ? { every: { n, unit } } : null; // "every 2nd week"
    });
    return nthUnit ?? this.dayList();
  }

  /** "every 2 weeks on Monday", "every month on the 15th", "every year on 5 May" */
  private onDay(body: Body): Body {
    const { n, unit } = body.every!;
    return this.attempt((): Body | null => {
      if (!this.eat('on')) return null;
      if (unit === 'week') {
        const wd = this.eat('wd');
        return wd && { every: { n, unit, wd: lookup(this.lx.weekdays, wd[1]!)! } };
      }
      const day = n === 1 && (unit === 'month' || unit === 'year') ? this.listedDay()?.day : null;
      const fits = day && (unit === 'year' ? day.m : !day.m && (day.k === 'date' ? day.d > 0 : day.n));
      return fits ? { days: [day] } : null;
    }) ?? body;
  }

  private dayList(): Body | null {
    const items: { day: Day; word?: boolean; bare?: boolean }[] = [];
    do {
      const item = this.attempt(() => this.listedDay());
      if (!item) return null;
      items.push(item);
    } while (items.length < 50 && this.attempt(() => {
      if (!this.eat('listSep')) return null;
      const at = this.i;
      const more = this.listedDay();
      this.i = at;
      return more;
    }));
    // "every 1st and 3rd Friday": the first number belongs to the weekday, too
    for (let k = items.length - 2; k >= 0; k--) {
      const day = items[k]!.day, next = items[k + 1]!.day;
      if (day.k === 'date' && !day.m && !items[k]!.bare && next.k !== 'date' && next.n) items[k] = { day: { ...next, n: day.d } };
    }
    if (items.some((x) => x.word)) return null;
    return { days: items.map((x) => x.day), edge: items.length === 1 && items[0]!.bare };
  }

  private listedDay(): { day: Day; word?: boolean; bare?: boolean } | null {
    const ordinal = this.attempt(() => {
      const o = this.eat('ord');
      if (!o) return null;
      const n = this.ordinal(o[1]!);
      const u = this.attempt(() => { const x = this.eat('unit'); return x && this.unit(x[1]!) === 'workday'; });
      const wd = u ? null : this.eat('wd');
      if (!u && !wd) return null;
      if (n === 0 || n > (u ? 23 : 5)) return null;
      const month = this.eat('ofMonth') ? null : this.eat('inMonth');
      const m = month ? lookup(this.lx.months, month[1]!) : undefined;
      return { day: (u ? { k: 'workday', n, m } : { k: 'weekday', n, m, wd: lookup(this.lx.weekdays, wd![1]!)! }) as Day };
    });
    if (ordinal) return ordinal;
    const monthDay = this.attempt(() => {
      const dm = this.eat('dayMonth'), md = dm ? null : this.eat('monthDay');
      if (dm?.[4] || md?.[4] || (!dm && !md)) return null;
      return yearDay(+(dm?.[1] ?? md![2]!), lookup(this.lx.months, dm?.[3] ?? md![1]!)!);
    }) ?? this.attempt(() => {
      const m = NUMERIC.exec(this.sticky());
      if (!m?.[9]) return null;
      this.i += m[0].length;
      return yearDay(+m[9], +m[10]!);
    });
    if (monthDay) return monthDay;
    const wd = this.eat('wd');
    if (wd) return { day: { k: 'weekday', wd: lookup(this.lx.weekdays, wd[1]!)! } };
    const holiday = this.eat('holiday');
    if (holiday) return yearDay(lookup(this.lx.holidays, holiday[2]!)![1], lookup(this.lx.holidays, holiday[2]!)![0]);
    const nth = this.eat('ord');
    const bare = nth ? null : this.eat('bareNumber');
    if (!nth && !bare) return null;
    const d = nth ? this.ordinal(nth[1]!) : +bare![1]!;
    if (nth) this.attempt(() => this.eat('ofMonth'));
    return d === 0 || d > 31 ? null : { day: { k: 'date', d }, word: !!nth && !/\d/.test(nth[1]!), bare: !!bare };
  }
}

interface Body { every?: Rule['every']; days?: Day[]; skip?: boolean; time?: string; minutes?: number; part?: boolean; edge?: boolean }

const NOMINATIVE: Record<Unit, string> = {
  minute: 'Minuten', hour: 'Stunden', day: 'Tage', workday: 'Werktage', week: 'Wochen', month: 'Monate', quarter: 'Quartale', year: 'Jahre',
};
const NUMERIC = new RegExp(`^\\s*(?:(\\d{4})([-/.])(\\d{1,2})\\2(\\d{1,2})|(\\d{1,2})([-/.])(\\d{1,2})\\6(\\d{4}|(?<!-)\\d{2})|(\\d{1,2})\\.(\\d{1,2})\\.|(\\d{1,2})/(\\d{1,2}))${END}`, 'u');
const wrap = (day: number | null, ok?: Check): DateHit | null => (day === null ? null : { day, ok });
const at = (minutes: number | null, ok?: Check): TimeHit | null => (minutes === null ? null : { time: hhmm(minutes), ok });
const yearDay = (d: number, m: number): { day: Day } | null =>
  m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(2024, m, 0)).getUTCDate() ? { day: { k: 'date', d, m } } : null;
const skipSpace = (t: string, i: number) => i + /^\s*/.exec(t.slice(i))![0].length;

/** Weekday names inside a sentence. Most short forms are ordinary words or names: they need "am", "bis", a time or the end. */
const weekdayIsMeant: Check = ({ before, word, after, pre, timed }) => {
  if (word.length > 4 && !/\s/.test(word)) return !/\b(?:black|good)\s*$/i.test(before);
  const name = word.split(/\s+/).at(-1)!, short = name.replace('.', '').toLowerCase();
  const capital = /^\p{Lu}\p{Ll}/u.test(name), end = atEnd(after), english = /^(?:sat|sun|wed)$/.test(short);
  if (/\s/.test(word)) return !english || capital || end; // "this sun is hot"
  if (english && /\bthe\s*$/i.test(before + pre)) return false; // "in the sun at noon"
  if (pre) return true;
  // "so 10 Uhr" = around 10; "sat in the evening", "in the evening sun": only next to a clock time
  if (timed) return capital || (short !== 'so' && (!english || /^\s*,?\s*(?:at|@)?\s*\d/i.test(after) || /(?:\d|[ap]\.?m\.?)\s*,?\s*$/i.test(before)));
  if (short.length > 2 && !/^(?:sat|sun|wed|mon|tue)$/.test(short)) return true;
  if (/(?<!\p{L})(?:bis|ab|by|until|till)\s*$/iu.test(before)) return capital || short.length > 2;
  if (!end || /(?<!\p{L})(?:an|mit|für|bei|zu|to|with|for|herr|frau|mr|mrs|the)\s*$/iu.test(before)) return false; // "Mail an Mo"
  return (capital || /^(?:mon|tue)$/.test(short)) && (!(english || /^(?:so|do)$/.test(short)) || /[^\s\uFFFC]/u.test(before));
};

const longest = <T extends Candidate>(list: T[]) => list.reduce<T | null>((best, c) => (!best || c.end > best.end ? c : best), null);
const ORIGIN = /(?<!\p{L})(?:von|vom|from|since|seit|last|letzte[nmrs]?)\s+(?:(?:the|dem|der)\s+)?$/iu;
const DATE_LIMIT = 150; // LIMITS.date_string

/** The rule stored in `Due.string`. */
export function parseRule(text: string, lang: Lang, ctx: NowContext): Rule | null {
  const p = new Parser(text, lang, ctx, false);
  return p.recurring().find((c) => !text.slice(c.end).trim())?.rule() ?? null;
}

/**
 * The whole text is a date. A trailing duration ("Fri 9:00 for 1h") is accepted but not returned: use findDates for it.
 * null = not a date, or "no date".
 */
export function parseDate(text: string, lang: Lang, ctx: NowContext): Due | null {
  if (!text.trim() || text.length > DATE_LIMIT) return null;
  const p = new Parser(text, lang, ctx, false);
  const recurring = p.recurring();
  p.i = 0;
  for (const c of [...recurring, ...p.oneTime()]) {
    p.i = c.end;
    p.duration();
    if (!text.slice(p.i).trim()) {
      const due = c.due();
      if (due) return due;
    }
  }
  return null;
}

export interface FoundDate { start: number; end: number; due?: Due; duration?: Duration }
/** Dates and durations inside a sentence, left to right. An entry with neither `due` nor `duration` is "no date". */
export function findDates(text: string, lang: Lang, ctx: NowContext): FoundDate[] {
  const p = new Parser(text, lang, ctx, true);
  const out: FoundDate[] = [];
  const words = /(?<=^|[\s([{"'„“‚‘,;\uFFFC])[\p{L}\p{N}+@]/gu;
  const ends = (end: number) => /^(?:$|[\s\uFFFC]|[.,;:!?)\]}"'“”’‘…]+(?:$|[\s\uFFFC]))/u.test(text.slice(end));
  for (let m = words.exec(text); m; m = words.exec(text)) {
    const start = m.index;
    const run = <T>(f: () => T): T => { p.i = start; return f(); };
    let hit: FoundDate | null = null;
    if (run(() => p.eat('none')) && ends(p.i)) hit = { start, end: p.i };
    const minutes = hit ? null : run(p.duration);
    if (minutes && ends(p.i)) hit = { start, end: p.i, duration: { amount: minutes, unit: 'minute' } };
    if (!hit) {
      const usable = [...run(() => p.recurring()), ...run(() => p.oneTime())].filter((c) => c.ok && ends(c.end) && c.end - start <= DATE_LIMIT);
      for (let c = longest(usable); c && !hit; c = longest(usable)) {
        const due = c.due();
        if (due) hit = { start, end: c.end, due, ...(c.minutes && { duration: { amount: c.minutes, unit: 'minute' as const } }) };
        else usable.splice(usable.indexOf(c), 1);
      }
    }
    if (hit) {
      // "Mail von Freitag", "Rechnung vom 27.1.", "last Friday" tell where something comes from; "from 5pm" is a time
      const origin = hit.due && !hit.due.is_recurring && ORIGIN.test(text.slice(0, start)) && !run(() => p.time(false));
      if (!origin) out.push(hit);
      words.lastIndex = hit.end;
    }
  }
  return out;
}

/** "1h30m" as minutes; `rest` is what follows. Used by the reminder shorthand. */
export function leadingMinutes(text: string, lang: Lang, ctx: NowContext): { minutes: number; rest: string } | null {
  const p = new Parser(text, lang, ctx, false);
  const minutes = p.minutes();
  return minutes === null ? null : { minutes, rest: text.slice(p.i).trim() };
}
