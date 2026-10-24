import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, errorText } from '../../api/client.js';
import { formatDate, formatMoney, formatUsd } from '../../utils/money.js';
import { pluralOr } from '../../utils/plural.js';
import { escrowText, flagsOf, flagText, NO_PAYMENT, personText, totalText } from './orderDisplay.js';

const SHAPES = [
  {},
  { charge: null },
  { charge: {} },
  { charge: { currency: 'NGN' } },
  { charge: { totalMinor: 5 } },
  { escrow: null, payment: null, flags: null },
  { totalCents: 'abc', createdAt: 'not a date' },
];

test('orders with missing fields never break the admin list, and show placeholders', () => {
  for (const o of SHAPES) {
    assert.equal(totalText(o), '—');
    assert.equal(escrowText(o), NO_PAYMENT);
    assert.deepEqual(flagsOf(o), []);
    assert.equal(personText(o.buyer, 'Unknown buyer').name, 'Unknown buyer');
  }
  assert.equal(totalText(null), '—');
  assert.equal(escrowText(undefined), NO_PAYMENT);
  assert.equal(formatDate('not a date'), '');
});

test('a step 5 order shows its US$ total and "No payment yet"', () => {
  const o = { totalCents: 1500, charge: null, payment: { status: 'pending' }, escrow: { status: 'pending' } };
  assert.equal(totalText(o), '$15.00');
  assert.equal(escrowText(o), 'No payment yet');
});

test('paid orders show ₦ totals and escrow state', () => {
  const o = { paid: true, charge: { currency: 'NGN', totalMinor: 225_000_00 }, totalCents: 1500, escrow: { status: 'held', autoReleaseAt: '2026-11-07T10:00:00Z' } };
  assert.equal(totalText(o), '₦225,000.00');
  assert.equal(escrowText(o), 'Held, releases 7 Nov 2026');
  assert.equal(flagText({ type: 'payment_mismatch' }), 'Payment mismatch');
});

test('money formatting shows "—" for missing amounts or currencies', () => {
  assert.equal(formatMoney(undefined, 'NGN'), '—');
  assert.equal(formatMoney(100, undefined), '—');
  assert.equal(formatUsd(undefined), '—');
});

test('only API messages are shown; anything else gets a plain message', () => {
  assert.equal(errorText(new ApiError(404, 'Order not found.')), 'Order not found.');
  assert.equal(errorText(new TypeError("Cannot read properties of undefined (reading 'currency')")), 'Something went wrong. Please try again.');
  assert.equal(errorText(undefined), 'Something went wrong. Please try again.');
});

test('"1 hour", "48 hours", or a fallback when the number is missing', () => {
  assert.equal(pluralOr(1, 'hour', 'a short time'), '1 hour');
  assert.equal(pluralOr(48, 'hour', 'a short time'), '48 hours');
  assert.equal(pluralOr(undefined, 'hour', 'a short time'), 'a short time');
});
