import { business } from '../config/business.js';

// Commission rate for a shop and category: the shop's override wins, then the
// category's, then the default (COMMISSION_RATE).
export function commissionRateFor(shop, category) {
  if (shop?.commissionRateOverride != null) return shop.commissionRateOverride;
  if (category?.commissionRate != null) return category.commissionRate;
  return business.commissionRate;
}

// amount * rate, rounded half up, in whole-number arithmetic. The rate is
// converted to basis points first, so 5% of 2550 is exactly 128, not
// 127.49999… or 127.50000…1 depending on floating point.
export function commissionCents(amountCents, rate) {
  const basisPoints = Math.round(rate * 10_000);
  return Math.floor((amountCents * basisPoints + 5_000) / 10_000);
}

// Amounts for one shop's order (all USD cents). `lines` are
// { unitPriceUsdCents, qty, commissionRate }. Commission is worked out per
// line, since lines can be in categories with different rates. The processor
// fee is only known once Flutterwave reports it (step 6), so it starts at 0.
export function orderAmounts(lines, shippingCents) {
  let subtotalCents = 0;
  let commission = 0;
  const items = lines.map((line) => {
    const lineTotal = line.unitPriceUsdCents * line.qty;
    const lineCommission = commissionCents(lineTotal, line.commissionRate);
    subtotalCents += lineTotal;
    commission += lineCommission;
    return { ...line, commissionCents: lineCommission };
  });
  return {
    items,
    amounts: {
      subtotalCents,
      shippingCents,
      totalCents: subtotalCents + shippingCents,
      commissionRate: subtotalCents ? commission / subtotalCents : 0,
      commissionCents: commission,
      processorFeeCents: 0,
      feePayer: business.processorFeePayer,
      sellerNetCents: subtotalCents + shippingCents - commission,
    },
  };
}
