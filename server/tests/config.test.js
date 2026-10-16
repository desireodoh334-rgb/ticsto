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

test('SELLER_COUNTRIES accepts supported countries and rejects others', async () => {
  process.env.SELLER_COUNTRIES = 'ng, gh';
  const ok = await import('../src/config/business.js?case=ok');
  assert.deepEqual(ok.business.sellerCountries, ['NG', 'GH']);

  process.env.SELLER_COUNTRIES = 'NG,XX';
  await assert.rejects(import('../src/config/business.js?case=bad'), /SELLER_COUNTRIES/);
  delete process.env.SELLER_COUNTRIES;
});

test('assertEncryptionConfig requires a 32-byte key', async () => {
  const saved = process.env.DATA_ENCRYPTION_KEY;
  for (const value of ['', 'short', Buffer.alloc(16).toString('base64')]) {
    process.env.DATA_ENCRYPTION_KEY = value;
    const { assertEncryptionConfig } = await import(`../src/config/env.js?enc=${encodeURIComponent(value)}`);
    assert.throws(assertEncryptionConfig, /DATA_ENCRYPTION_KEY/);
  }
  process.env.DATA_ENCRYPTION_KEY = saved;
});

test('encrypted data fails to decrypt if tampered with', async () => {
  const { encrypt, decrypt } = await import('../src/utils/encryption.js');
  const blob = encrypt(Buffer.from('account 0123456789'));
  assert.equal(decrypt(blob).toString(), 'account 0123456789');
  blob[blob.length - 1] ^= 1;
  assert.throws(() => decrypt(blob));
});

test('ALLOW_CROSS_BORDER and STOCK_RESERVATION_MINUTES are read and checked', async () => {
  process.env.ALLOW_CROSS_BORDER = 'true';
  process.env.STOCK_RESERVATION_MINUTES = '20';
  const on = await import('../src/config/business.js?case=xb-on');
  assert.equal(on.business.allowCrossBorder, true);
  assert.equal(on.business.stockReservationMinutes, 20);

  process.env.ALLOW_CROSS_BORDER = 'yes please';
  await assert.rejects(import('../src/config/business.js?case=xb-bad'), /ALLOW_CROSS_BORDER/);
  delete process.env.ALLOW_CROSS_BORDER;
  delete process.env.STOCK_RESERVATION_MINUTES;

  const off = await import('../src/config/business.js?case=xb-default');
  assert.equal(off.business.allowCrossBorder, false, 'domestic only by default');
  assert.equal(off.business.stockReservationMinutes, 15);
});
