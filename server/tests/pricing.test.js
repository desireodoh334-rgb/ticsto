import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chargeAmounts } from '../src/services/fx.js';
import { commissionCents, orderAmounts } from '../src/services/pricing.js';

// Pins the commission rule documented in README ("Commission") and NEEDS.md 7.6.

test('5% in whole cents, rounded half up', () => {
  assert.equal(commissionCents(5100, 0.05), 255); // exact
  assert.equal(commissionCents(2550, 0.05), 128); // 127.5 -> 128
  assert.equal(commissionCents(2549, 0.05), 127); // 127.45 -> 127
  assert.equal(commissionCents(10, 0.05), 1); // 0.5 -> 1
});

test('worked out per order line (price × qty), on items only, never shipping', () => {
  const { amounts, items } = orderAmounts(
    [
      { unitPriceUsdCents: 2550, qty: 2, commissionRate: 0.05 }, // 5100 -> 255
      { unitPriceUsdCents: 1050, qty: 1, commissionRate: 0.05 }, // 52.5 -> 53
    ],
    500
  );
  assert.deepEqual(items.map((i) => i.commissionCents), [255, 53]);
  assert.equal(amounts.commissionCents, 308);
  assert.equal(amounts.sellerNetCents, 6150 + 500 - 308);
});

test('per-line rounding can differ by a cent from rounding the whole subtotal', () => {
  const { amounts } = orderAmounts(
    [
      { unitPriceUsdCents: 10, qty: 1, commissionRate: 0.05 },
      { unitPriceUsdCents: 10, qty: 1, commissionRate: 0.05 },
    ],
    0
  );
  assert.equal(amounts.commissionCents, 2, 'per line: 0.5 + 0.5 -> 1 + 1');
  assert.equal(commissionCents(20, 0.05), 1, 'whole subtotal: 1.0');
});

test('then converted at the locked rate, rounded half up to the kobo', () => {
  const c = chargeAmounts({ subtotalCents: 2550, shippingCents: 500, commissionCents: 128 }, 'NGN', { rate: 1530.75, source: 'flutterwave', fetchedAt: new Date() });
  assert.equal(c.commissionMinor, 195_936); // 128 × 1530.75 = 195,936.00
  assert.equal(c.subtotalMinor, 3_903_413); // 2550 × 1530.75 = 3,903,412.5 -> 3,903,413
  assert.equal(c.sellerNetMinor, c.subtotalMinor + c.shippingMinor - c.commissionMinor);
});
