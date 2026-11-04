// How an order's money is split after refunds (decisions 9.3, 9.4).
//
// A refund comes out of the items first, then shipping. TICSTO's commission is
// only on the items part the seller keeps: the order's commission scaled to
// the items kept, rounded half up in whole numbers. Everything else is the
// seller's net, so refund + commission + seller net = the order's total.
export function settle(charge, refundMinor) {
  const items = charge.subtotalMinor;
  const shipping = charge.shippingMinor ?? 0;
  const refund = Math.min(Math.max(0, refundMinor), items + shipping);
  const fromItems = Math.min(refund, items);
  const keptItemsMinor = items - fromItems;
  const keptShippingMinor = shipping - (refund - fromItems);
  const commissionMinor =
    items > 0 ? Number((BigInt(charge.commissionMinor) * BigInt(keptItemsMinor) * 2n + BigInt(items)) / (2n * BigInt(items))) : 0;
  return {
    refundMinor: refund,
    keptItemsMinor,
    commissionMinor,
    sellerNetMinor: keptItemsMinor + keptShippingMinor - commissionMinor,
  };
}

// The order's split as it stands now (before any refund: the checkout charge).
export const currentSettlement = (order) =>
  order.settlement?.sellerNetMinor != null
    ? { refundMinor: order.settlement.refundMinor ?? 0, keptItemsMinor: order.settlement.keptItemsMinor, commissionMinor: order.settlement.commissionMinor, sellerNetMinor: order.settlement.sellerNetMinor }
    : settle(order.charge, 0);

// What the seller is owed for an order (payouts use this).
export const orderSellerNet = (order) => (order.settlement?.sellerNetMinor != null ? order.settlement.sellerNetMinor : order.charge.sellerNetMinor);
