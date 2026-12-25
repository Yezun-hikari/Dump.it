const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const HEADS = DIGITS.slice(10);

/** Any key strictly between `a` ('' = lowest) and `b` (null = highest). */
function middle(a: string, b: string | null): string {
  if (b !== null) {
    let n = 0;
    while (n < b.length && (a[n] ?? '0') === b[n]) n++;
    if (n > 0) return b.slice(0, n) + middle(a.slice(n), b.slice(n));
  }
  const low = a ? DIGITS.indexOf(a[0]!) : 0;
  const high = b === null ? DIGITS.length : DIGITS.indexOf(b[0]!);
  if (high - low > 1) return DIGITS[Math.round((low + high) / 2)]!;
  if (b !== null && b.length > 1) return b[0]!;
  return DIGITS[low]! + middle(a.slice(1), null);
}

/**
 * Next (step 1) or previous (step -1) counter value. The first letter encodes the number of digits
 * (Z = 1, Y = 2 ... downwards; a = 1, b = 2 ... upwards), so repeated appending keeps keys short.
 */
function count(key: string, step: 1 | -1): string | null {
  let head = HEADS.indexOf(key[0]!);
  if (head < 0) return null;
  const digitCount = (h: number) => (h < 26 ? 26 - h : h - 25);
  const wrapTo = step === 1 ? 0 : DIGITS.length - 1;
  let digits = Array.from({ length: digitCount(head) }, (_, i) => Math.max(0, DIGITS.indexOf(key[i + 1] ?? '0')));
  do {
    let i = digits.length - 1;
    while (i >= 0 && digits[i] === DIGITS.length - 1 - wrapTo) digits[i--] = wrapTo;
    if (i >= 0) digits[i]! += step;
    else {
      head += step;
      if (head < 0 || head >= HEADS.length) return null;
      digits = Array<number>(digitCount(head)).fill(wrapTo);
    }
  } while (digits.at(-1) === 0); // a key ending in 0 would leave no room directly before it
  return HEADS[head]! + digits.map((d) => DIGITS[d]).join('');
}

export function isOrderKey(key: string): boolean {
  return /^[0-9A-Za-z]*[1-9A-Za-z]$/.test(key);
}

/** A key that sorts (with `<`) between `a` and `b`; null = open end. */
export function keyBetween(a: string | null, b: string | null): string {
  for (const key of [a, b]) if (key !== null && !isOrderKey(key)) throw new Error(`Invalid order key: ${key}`);
  if (a !== null && b !== null) {
    if (a >= b) throw new Error(`Order keys not ascending: ${a} >= ${b}`);
    return middle(a, b);
  }
  if (a !== null) return count(a, 1) ?? middle(a, null);
  if (b !== null) return count(b, -1) ?? middle('', b);
  return 'a1';
}
