import { createHmac } from 'node:crypto';
import { env } from '../config/env.js';

// Keyed hash (HMAC-SHA256 with DATA_ENCRYPTION_KEY) for comparing private
// values, e.g. "do these two shops use the same payout account?", without
// storing or showing the value. Without the key, the hash can't be reversed
// by trying every 10-digit account number.
export function secretHash(purpose, value) {
  return createHmac('sha256', Buffer.from(env.dataEncryptionKey, 'base64')).update(`ticsto:${purpose}:${value}`).digest('hex');
}
