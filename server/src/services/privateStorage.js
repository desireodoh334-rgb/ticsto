import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { env } from '../config/env.js';
import { decrypt, encrypt } from '../utils/encryption.js';

// Private file storage for seller ID and business documents.
//
// Files are encrypted (AES-256-GCM) before they're written, named with a random
// id, and only ever read back through the admin API. Nothing here is reachable
// by URL. This driver writes to local disk (PRIVATE_UPLOAD_DIR); a private cloud
// bucket driver with the same three functions replaces it before deployment.

const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function pathFor(key) {
  if (!KEY_PATTERN.test(key)) throw new Error('Invalid storage key');
  return join(env.privateUploadDir, key);
}

export async function putPrivate(buffer) {
  await mkdir(env.privateUploadDir, { recursive: true, mode: 0o700 });
  const key = randomUUID();
  await writeFile(pathFor(key), encrypt(buffer), { mode: 0o600, flag: 'wx' });
  return key;
}

export async function getPrivate(key) {
  return decrypt(await readFile(pathFor(key)));
}

export async function removePrivate(key) {
  await rm(pathFor(key), { force: true });
}
