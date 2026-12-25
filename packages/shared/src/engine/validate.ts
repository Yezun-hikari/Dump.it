import { parseDate, type NowContext } from '../dates.ts';
import { isOrderKey } from '../order.ts';
import {
  COLORS, LIMITS, type Color, type Deadline, type Due, type Duration, type ErrorCode, type FileRef, type ID, type Lang,
  type Priority, type Reminder,
} from '../types.ts';

export class CommandError extends Error {
  code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'CommandError';
    this.code = code;
  }
}

export const invalid = (message: string) => new CommandError('invalid', message);

/** Checks one untrusted value and returns it (texts trimmed). `name` is for the error message. */
export type Check<T> = (value: unknown, name: string) => T;
export type Spec = Record<string, Check<unknown>>;
type OptionalKeys<S extends Spec> = { [K in keyof S]: undefined extends ReturnType<S[K]> ? K : never }[keyof S];
export type Args<S extends Spec> =
  { [K in Exclude<keyof S, OptionalKeys<S>>]: ReturnType<S[K]> } & { [K in OptionalKeys<S>]?: ReturnType<S[K]> };

const MAX_ITEMS = 10_000;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function plainObject(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw invalid(`${name} must be an object`);
  return value as Record<string, unknown>;
}

/** Keys that are absent or undefined stay absent in the result, so it can be used as a patch. */
export function parse<S extends Spec>(value: unknown, spec: S, name = 'args'): Args<S> {
  const input = plainObject(value, name);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(input)) if (!Object.hasOwn(spec, key)) throw invalid(`Unknown field ${key.slice(0, 50)}`);
  for (const [key, check] of Object.entries(spec)) {
    const result = check(Object.hasOwn(input, key) ? input[key] : undefined, key);
    if (result !== undefined) out[key] = result;
  }
  return out as Args<S>;
}

export const obj = <S extends Spec>(spec: S): Check<Args<S>> => (v, name) => parse(v, spec, name);
export const opt = <T>(check: Check<T>): Check<T | undefined> => (v, name) => (v === undefined ? undefined : check(v, name));
export const nullable = <T>(check: Check<T>): Check<T | null> => (v, name) => (v === null ? null : check(v, name));

export const oneOf = <const T extends string | number>(...values: readonly T[]): Check<T> => (v, name) => {
  if (!values.includes(v as T)) throw invalid(`${name} has an unknown value`);
  return v as T;
};
export const bool: Check<boolean> = (v, name) => {
  if (typeof v !== 'boolean') throw invalid(`${name} must be true or false`);
  return v;
};
export const num = (min: number, max: number): Check<number> => (v, name) => {
  if (typeof v !== 'number' || !(v >= min && v <= max)) throw invalid(`${name} must be a number from ${min} to ${max}`);
  return v;
};
export const int = (min: number, max: number): Check<number> => (v, name) => {
  if (!Number.isInteger(num(min, max)(v, name))) throw invalid(`${name} must be a whole number`);
  return v as number;
};
/** Text that may contain line breaks and may be empty. */
export const text = (max: number): Check<string> => (v, name) => {
  if (typeof v !== 'string') throw invalid(`${name} must be a text`);
  if (v.length > max) throw new CommandError('limit', `${name} is longer than ${max} characters`);
  if (v.includes('\0')) throw invalid(`${name} contains an invalid character`);
  return v;
};
/** Trimmed, not empty. */
export const title = (max: number): Check<string> => (v, name) => {
  if (typeof v !== 'string') throw invalid(`${name} must be a text`);
  const trimmed = v.trim();
  if (!trimmed) throw invalid(`${name} must not be empty`);
  return text(max)(trimmed, name);
};
export const label: Check<string> = (v, name) => {
  const result = title(LIMITS.label_name)(v, name);
  if (/[\x00-\x1f\x7f]/.test(result)) throw invalid(`${name} contains an invalid character`);
  return result;
};
export const matching = (pattern: RegExp, what: string): Check<string> => (v, name) => {
  if (typeof v !== 'string' || !pattern.test(v) || FORBIDDEN_KEYS.has(v)) throw invalid(`${name} must be ${what}`);
  return v;
};
/** Reference to something that exists. Derived rows have a colon in their id. */
export const id: Check<ID> = matching(/^[\w:-]{1,300}$/, 'an id');
/** Id of a new object: without a colon, so it can never look like a derived one. */
export const newId: Check<ID> = matching(/^[\w-]{1,64}$/, 'an id');
/** Id of a command. Undo appends to it, so it may be longer and contain colons. */
export const uuid = matching(/^[\w:-]{1,200}$/, 'an id');
export const secret = matching(/^[\w-]{32,64}$/, 'a random token of 32 to 64 characters');

export const list = <T>(check: Check<T>, max = MAX_ITEMS): Check<T[]> => (v, name) => {
  if (!Array.isArray(v)) throw invalid(`${name} must be a list`);
  if (v.length > max) throw new CommandError('limit', `${name} has more than ${max} entries`);
  return Array.from(v, (item) => check(item, name));
};
export const set = <T>(check: Check<T>, max = MAX_ITEMS): Check<T[]> => (v, name) => [...new Set(list(check, max)(v, name))];
export const record = <T>(key: Check<string>, value: Check<T>): Check<Record<string, T>> => (v, name) => {
  const entries = Object.entries(plainObject(v, name));
  if (entries.length > MAX_ITEMS) throw new CommandError('limit', `${name} has too many entries`);
  return Object.fromEntries(entries.map(([k, item]) => [key(k, name), value(item, name)]));
};

export const orderKey: Check<string> = (v, name) => {
  if (typeof v !== 'string' || v.length > 250 || !isOrderKey(v)) throw invalid(`${name} must be an order key`);
  return v;
};
export const orderItems = list(obj({ id, order_key: orderKey }));

export const lang = oneOf<Lang>('en', 'de');
export const priority = oneOf<Priority>(1, 2, 3, 4);
export const color = oneOf(...(Object.keys(COLORS) as Color[]));
export const labels = set(label, LIMITS.labels_per_task);

export function isLocalDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(v)) return false;
  const time = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(v);
}
const isTime = (v: string) => /^([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(v);

export const instant: Check<string> = (v, name) => {
  const match = typeof v === 'string' ? /^(.{10})T(.{8})(\.\d{3})?Z$/.exec(v) : null;
  if (!match || !isLocalDate(match[1]) || !isTime(match[2]!)) throw invalid(`${name} must be a UTC time`);
  return new Date(v as string).toISOString();
};
/** Format of `Due.date`, only for comparison. */
export const dueDate = matching(/^\d{4}-\d\d-\d\d(T\d\d:\d\d:\d\d(\.\d{3})?Z?)?$/, 'the date of a task');
export const clock: Check<string> = (v, name) => {
  if (typeof v !== 'string' || !isTime(`${v}:00`)) throw invalid(`${name} must be a time like 08:00`);
  return v;
};
export const timezone: Check<string> = (v, name) => {
  try {
    if (typeof v === 'string' && v.length <= 64) {
      new Intl.DateTimeFormat('en', { timeZone: v });
      return v;
    }
  } catch { /* not a zone, see below */ }
  throw invalid(`${name} must be a time zone`);
};

export const hasTime = (due: Due | null) => due !== null && due.date.length > 10;

const dueShape = obj({
  date: text(30), timezone: nullable(timezone), string: text(LIMITS.date_string), lang, is_recurring: bool,
});
export const due = (now: NowContext): Check<Due> => (v, name) => {
  const result = dueShape(v, name);
  const [day, time] = [result.date.slice(0, 10), result.date.slice(11)];
  if (result.date.endsWith('Z')) {
    instant(result.date, `${name}.date`);
    if (!result.timezone) throw invalid(`${name}.timezone is missing`);
  } else {
    if (!isLocalDate(day) || (result.date.length > 10 && (result.date[10] !== 'T' || !isTime(time))))
      throw invalid(`${name}.date must be a date`);
    if (result.timezone) throw invalid(`${name}.timezone needs a UTC time`);
  }
  // Without this check a broken rule would silently end the series at the next completion.
  if (result.is_recurring && !parseDate(result.string, result.lang, now)?.is_recurring)
    throw invalid(`${name}.string is not a recurring date`);
  return result;
};
export const deadline: Check<Deadline> = (v, name) => {
  const result = obj({ date: text(10), lang })(v, name);
  if (!isLocalDate(result.date)) throw invalid(`${name}.date must be a date`);
  return result;
};
export const duration: Check<Duration> = obj({ amount: int(1, 100_000), unit: oneOf('minute', 'day') });
export const location: Check<NonNullable<Reminder['location']>> = obj({
  name: text(500), lat: num(-90, 90), lng: num(-180, 180), radius_m: num(1, 100_000), trigger: oneOf('enter', 'leave'),
});
export const file: Check<FileRef> = (v, name) => {
  const result = obj({
    id, name: title(500), size: int(0, Number.MAX_SAFE_INTEGER), mime: text(200), duration_s: opt(num(0, 1e7)),
  })(v, name);
  return result as FileRef;
};
export const emoji = matching(/^(?=.*[^\x00-\x7f])\S{1,64}$/u, 'an emoji');
