import './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../src/utils/password.js';

test('assertAuthConfig rejects a missing, example or short JWT_SECRET', async () => {
  for (const value of ['', 'change-me-to-a-long-random-string', 'too-short']) {
    process.env.JWT_SECRET = value;
    // Fresh copy of env.js so it re-reads process.env
    const { assertAuthConfig } = await import(`../src/config/env.js?case=${encodeURIComponent(value)}`);
    assert.throws(assertAuthConfig, /JWT_SECRET/);
  }
});

test('password hashes verify only the original password', async () => {
  const hash = await hashPassword('correct horse battery');
  assert.equal(await verifyPassword('correct horse battery', hash), true);
  assert.equal(await verifyPassword('correct horse batterz', hash), false);
  assert.notEqual(hash, await hashPassword('correct horse battery'), 'salted');
});

test('passwords longer than 72 bytes are fully checked', async () => {
  const base = 'x'.repeat(100);
  const hash = await hashPassword(base + 'A');
  assert.equal(await verifyPassword(base + 'B', hash), false);
});
