import { createHash, createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
export const newSecret = (prefix = '') => prefix + randomBytes(32).toString('base64url');
export const safeEqual = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

const derive = (password: string, salt: Buffer, N: number, r: number, p: number) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, 32, { N, r, p, maxmem: 256 * N * r }, (error, key) => (error ? reject(error) : resolve(key))),
  );

export async function hashPassword(password: string, N: number): Promise<string> {
  const salt = randomBytes(16);
  return ['scrypt', N, 8, 2, salt.toString('base64'), (await derive(password, salt, N, 8, 2)).toString('base64')].join('$');
}

/** Without a stored hash it does the same work and returns false, so the duration does not reveal whether the account exists. */
export async function verifyPassword(password: string, stored: string | undefined, N: number): Promise<boolean> {
  if (!stored) return hashPassword(password, N).then(() => false);
  const [, n, r, p, salt, hash] = stored.split('$');
  return timingSafeEqual(await derive(password, Buffer.from(salt!, 'base64'), Number(n), Number(r), Number(p)), Buffer.from(hash!, 'base64'));
}

// ---------- TOTP, RFC 6238 with SHA-1, 6 digits, 30 seconds ----------
const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** 32 characters = 160 bit. */
export const newTotpSecret = () => Array.from(randomBytes(32), (byte) => BASE32[byte % 32]).join('');

function base32Decode(text: string): Buffer {
  const bits = Array.from(text, (c) => BASE32.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
}

export function totp(secret: string, step: number, digits = 6): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const value = mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff;
  return String(value % 10 ** digits).padStart(digits, '0');
}

/** Returns the matching time step, which the caller stores as `last` so that no code works twice; null = wrong code. */
export function verifyTotp(secret: string, code: string, last: number, time = Date.now()): number | null {
  const current = Math.floor(time / 30_000);
  for (const step of [current - 1, current, current + 1]) {
    if (step > last && safeEqual(totp(secret, step), code)) return step;
  }
  return null;
}

const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const newRecoveryCodes = () =>
  Array.from({ length: 10 }, () => Array.from({ length: 8 }, () => RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)]).join(''));
