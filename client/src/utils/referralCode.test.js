import { test } from 'node:test';
import assert from 'node:assert/strict';
import { captureReferralCode, clearReferralCode, getReferralCode, REFERRAL_KEY, saveReferralCode } from './referralCode.js';

function memoryStorage() {
  const data = new Map();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
}
const blocked = {
  getItem() {
    throw new Error('blocked');
  },
  setItem() {
    throw new Error('blocked');
  },
  removeItem() {
    throw new Error('blocked');
  },
};
const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 10, 3);

test('a valid code from the link is kept for 30 days, then forgotten', () => {
  const storage = memoryStorage();
  assert.equal(captureReferralCode('?ref=tic-7kq2mx&next=%2Fseller', { now: T0, storage }), true);
  assert.equal(getReferralCode({ now: T0 + 29 * DAY, storage }), 'TIC-7KQ2MX');
  assert.equal(getReferralCode({ now: T0 + 30 * DAY + 1, storage }), '');
  assert.equal(storage.data.has(REFERRAL_KEY), false, 'expired code removed');
});

test('only codes in the TIC-XXXXXX format are saved', () => {
  const storage = memoryStorage();
  for (const bad of ['', 'TIC-123', 'TIC-ABCDEO', 'TIC-ABCDE1', 'XYZ-7KQ2MX', '<script>', 'TIC-7KQ2MX-extra']) {
    assert.equal(saveReferralCode(bad, { now: T0, storage }), false, bad);
  }
  assert.equal(storage.data.size, 0);
  storage.setItem(REFERRAL_KEY, JSON.stringify({ code: 'not-a-code', expiresAt: T0 + DAY }));
  assert.equal(getReferralCode({ now: T0, storage }), '');
});

test('only the code is stored, and it is cleared after applying', () => {
  const storage = memoryStorage();
  saveReferralCode('TIC-7KQ2MX', { now: T0, storage });
  assert.deepEqual(Object.keys(JSON.parse(storage.data.get(REFERRAL_KEY))).sort(), ['code', 'expiresAt']);
  clearReferralCode({ storage });
  assert.equal(getReferralCode({ now: T0, storage }), '');
});

test('blocked or broken storage never breaks the page', () => {
  assert.equal(saveReferralCode('TIC-7KQ2MX', { storage: blocked }), false);
  assert.equal(getReferralCode({ storage: blocked }), '');
  assert.doesNotThrow(() => clearReferralCode({ storage: blocked }));
  const broken = memoryStorage();
  broken.setItem(REFERRAL_KEY, '{not json');
  assert.equal(getReferralCode({ storage: broken }), '');
});
