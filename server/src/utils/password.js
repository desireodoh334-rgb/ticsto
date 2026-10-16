import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

// scrypt from Node's standard library: no native dependency, and unlike bcrypt
// it uses the whole password (bcrypt ignores everything after 72 bytes).
const N = 2 ** 15;
const r = 8;
const p = 1;
const KEY_LENGTH = 64;
const maxmem = 64 * 1024 * 1024;

// Stored as "scrypt$N$r$p$salt$hash" so parameters can be raised later
// without breaking existing passwords.
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, KEY_LENGTH, { N, r, p, maxmem });
  return ['scrypt', N, r, p, salt.toString('base64'), hash.toString('base64')].join('$');
}

export async function verifyPassword(password, stored) {
  const [algo, n, rr, pp, saltB64, hashB64] = String(stored).split('$');
  if (algo !== 'scrypt' || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scryptAsync(password, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n),
    r: Number(rr),
    p: Number(pp),
    maxmem,
  });
  return timingSafeEqual(actual, expected);
}

// Compared against when the email is unknown, so a login attempt takes about
// the same time whether or not the account exists.
export const DUMMY_HASH = await hashPassword(randomBytes(16).toString('hex'));
