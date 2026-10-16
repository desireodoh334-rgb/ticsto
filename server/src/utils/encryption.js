import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';

// AES-256-GCM. Output layout: [version 1 byte][iv 12][auth tag 16][ciphertext].
// The version byte lets the key or algorithm be rotated later.
const VERSION = 1;
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function key() {
  const k = env.dataEncryptionKey ? Buffer.from(env.dataEncryptionKey, 'base64') : null;
  if (!k || k.length !== 32) throw new Error('DATA_ENCRYPTION_KEY is not set to a 32-byte base64 key');
  return k;
}

export function encrypt(plain) {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), body]);
}

export function decrypt(blob) {
  if (blob[0] !== VERSION) throw new Error('Unknown encryption version');
  const iv = blob.subarray(1, 1 + IV_LENGTH);
  const tag = blob.subarray(1 + IV_LENGTH, 1 + IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(blob.subarray(1 + IV_LENGTH + TAG_LENGTH)), decipher.final()]);
}

// For short strings stored in MongoDB (e.g. payout account numbers).
export const encryptString = (text) => encrypt(Buffer.from(text, 'utf8')).toString('base64');
export const decryptString = (b64) => decrypt(Buffer.from(b64, 'base64')).toString('utf8');
