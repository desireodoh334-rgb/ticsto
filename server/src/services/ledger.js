import { LedgerEntry } from '../models/index.js';

// Writes the double-entry ledger. Each money movement is one transaction: a set
// of entries whose debits equal its credits. Amounts are in the order's charge
// currency (minor units) at the rate locked at checkout.
//
// Transaction ids are deterministic ("payment:<orderId>"), and the ledger has a
// unique index on (transactionId, account, direction), so recording the same
// movement again (a retried request, the webhook and the redirect together)
// adds nothing. Entries are never edited or deleted.
//
// Accounts used so far:
//   buyer_payments    money TICSTO holds at Flutterwave (debit = in, credit = out)
//   escrow            owed to sellers, not yet released
//   seller_payable    released to the seller, waiting for the payout (step 8)
//   platform_revenue  TICSTO's commission
//   processor_fees    Flutterwave's fee, paid by TICSTO (PROCESSOR_FEE_PAYER=platform)

const isDuplicate = (err) => err?.code === 11000 || (err?.writeErrors?.length && err.writeErrors.every((e) => (e.code ?? e.err?.code) === 11000));

export async function recordTransaction(transactionId, lines, common = {}) {
  const entries = lines.filter((l) => l.amountMinor > 0);
  if (!entries.length) return;
  const sum = (dir) => entries.filter((l) => l.direction === dir).reduce((n, l) => n + l.amountMinor, 0);
  if (sum('debit') !== sum('credit')) throw new Error(`Ledger transaction ${transactionId} doesn't balance`);
  try {
    await LedgerEntry.insertMany(
      entries.map((l) => ({ ...common, ...l, transactionId })),
      { ordered: false }
    );
  } catch (err) {
    if (!isDuplicate(err)) throw err;
  }
}

const orderRefs = (order, extra = {}) => ({ order: order._id, shop: order.shop?._id ?? order.shop, currency: order.charge.currency, ...extra });

// Buyer's money received into escrow, and Flutterwave's fee (TICSTO pays it).
export async function recordPayment(order) {
  const { totalMinor, processorFeeMinor } = order.charge;
  const common = orderRefs(order, { externalRef: order.payment.flwTransactionId });
  await recordTransaction(
    `payment:${order._id}`,
    [
      { type: 'payment_received', account: 'buyer_payments', direction: 'debit', amountMinor: totalMinor },
      { type: 'escrow_hold', account: 'escrow', direction: 'credit', amountMinor: totalMinor },
    ],
    { ...common, description: `Payment for order ${order.orderNumber}` }
  );
  await recordTransaction(
    `fee:${order._id}`,
    [
      { type: 'processor_fee', account: 'processor_fees', direction: 'debit', amountMinor: processorFeeMinor },
      { type: 'processor_fee', account: 'buyer_payments', direction: 'credit', amountMinor: processorFeeMinor },
    ],
    { ...common, description: `Flutterwave fee for order ${order.orderNumber}` }
  );
}

// Escrow released: the seller's net becomes payable, the commission is TICSTO's.
export async function recordRelease(order, { reason, by } = {}) {
  const { totalMinor, commissionMinor, sellerNetMinor } = order.charge;
  await recordTransaction(
    `release:${order._id}`,
    [
      { type: 'escrow_release', account: 'escrow', direction: 'debit', amountMinor: totalMinor },
      { type: 'escrow_release', account: 'seller_payable', direction: 'credit', amountMinor: sellerNetMinor },
      { type: 'commission', account: 'platform_revenue', direction: 'credit', amountMinor: commissionMinor },
    ],
    { ...orderRefs(order), createdBy: by, description: `Escrow released for order ${order.orderNumber} (${reason})` }
  );
}

// Balance per account and currency (debits - credits), e.g. for checks and admin views.
export async function accountBalances(match = {}) {
  const rows = await LedgerEntry.aggregate([
    { $match: match },
    {
      $group: {
        _id: { account: '$account', currency: '$currency' },
        balance: { $sum: { $cond: [{ $eq: ['$direction', 'debit'] }, '$amountMinor', { $multiply: ['$amountMinor', -1] }] } },
      },
    },
  ]);
  return rows.map((r) => ({ account: r._id.account, currency: r._id.currency, balanceMinor: r.balance }));
}
