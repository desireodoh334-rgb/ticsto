import { currentSession } from '../config/transactions.js';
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
//   processor_fees    Flutterwave's fees (payments and transfers), paid by TICSTO
//   payout_in_transit sent to the seller's bank, not yet confirmed by Flutterwave
//   seller_paid       confirmed paid to sellers (money out of TICSTO's balance)

const isDuplicate = (err) => err?.code === 11000 || (err?.writeErrors?.length && err.writeErrors.every((e) => (e.code ?? e.err?.code) === 11000));

// Records one ledger transaction, once. Callers run it inside inTransaction()
// together with the order or payout change it belongs to. Inside a MongoDB
// transaction a duplicate-key error would abort everything, so an id that is
// already booked is skipped up front; the unique index still guarantees that
// two attempts racing each other can't both book it (the loser's transaction
// conflicts, is retried, and then finds it booked).
export async function recordTransaction(transactionId, lines, common = {}) {
  const entries = lines.filter((l) => l.amountMinor > 0);
  if (!entries.length) return false;
  const sum = (dir) => entries.filter((l) => l.direction === dir).reduce((n, l) => n + l.amountMinor, 0);
  if (sum('debit') !== sum('credit')) throw new Error(`Ledger transaction ${transactionId} doesn't balance`);
  // Without a transaction (a local standalone mongod in development), the
  // lines go in one by one and a repeat fills in any missing.
  const inTx = Boolean(currentSession());
  if (inTx && (await LedgerEntry.exists({ transactionId }))) return false;
  try {
    await LedgerEntry.insertMany(
      entries.map((l) => ({ ...common, ...l, transactionId })),
      { ordered: inTx }
    );
  } catch (err) {
    if (!isDuplicate(err)) throw err;
    return false;
  }
  return true;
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

// ---- Payouts (step 8). Amounts are the payout's (sum of its orders' net). ----

// A payout carries the seller's earnings and, separately, referral credits.
const earningsPart = (payout) => payout.amountMinor - (payout.referralMinor ?? 0);
const payoutRefs = (payout, extra = {}) => ({ shop: payout.shop?._id ?? payout.shop, payout: payout._id, currency: payout.currency, ...extra });

// Sent to Flutterwave: owed -> in transit. One per attempt.
export async function recordPayoutSent(payout, attempt) {
  await recordTransaction(
    `payout-sent:${payout._id}:${attempt.reference}`,
    [
      { type: 'payout_sent', account: 'seller_payable', direction: 'debit', amountMinor: earningsPart(payout) },
      { type: 'payout_sent', account: 'referral_payable', direction: 'debit', amountMinor: payout.referralMinor ?? 0 },
      { type: 'payout_sent', account: 'payout_in_transit', direction: 'credit', amountMinor: payout.amountMinor },
    ],
    payoutRefs(payout, { externalRef: attempt.reference, description: `Payout sent (${attempt.reference})` })
  );
}

// Flutterwave confirmed it failed, refused it, or an admin confirmed it never
// arrived: in transit -> owed again.
export async function recordPayoutReturned(payout, attempt, why) {
  await recordTransaction(
    `payout-failed:${payout._id}:${attempt.reference}`,
    [
      { type: 'payout_failed', account: 'payout_in_transit', direction: 'debit', amountMinor: payout.amountMinor },
      { type: 'payout_failed', account: 'seller_payable', direction: 'credit', amountMinor: earningsPart(payout) },
      { type: 'payout_failed', account: 'referral_payable', direction: 'credit', amountMinor: payout.referralMinor ?? 0 },
    ],
    payoutRefs(payout, { externalRef: attempt.reference, description: `Payout not completed (${attempt.reference}): ${why}` })
  );
}

// Flutterwave confirmed it arrived: in transit -> paid. TICSTO pays the
// transfer fee (decision 8.5).
export async function recordPayoutPaid(payout, attempt, feeMinor = 0) {
  await recordTransaction(
    `payout-paid:${payout._id}`,
    [
      { type: 'payout_paid', account: 'payout_in_transit', direction: 'debit', amountMinor: payout.amountMinor },
      { type: 'payout_paid', account: 'seller_paid', direction: 'credit', amountMinor: payout.amountMinor },
    ],
    payoutRefs(payout, { externalRef: attempt.flutterwaveTransferId ?? attempt.reference, description: `Payout paid (${attempt.reference})` })
  );
  await recordTransaction(
    `transfer-fee:${payout._id}`,
    [
      { type: 'transfer_fee', account: 'processor_fees', direction: 'debit', amountMinor: feeMinor },
      { type: 'transfer_fee', account: 'buyer_payments', direction: 'credit', amountMinor: feeMinor },
    ],
    payoutRefs(payout, { externalRef: attempt.flutterwaveTransferId, description: `Flutterwave transfer fee (${attempt.reference})` })
  );
}

// ---- Refunds (step 9). Refunds are sent by hand in the Flutterwave dashboard. ----

const refundRefs = (refund, extra = {}) => ({ order: refund.order, shop: refund.shop, currency: refund.currency, ...extra });

// Dispute or sold-out refund while the money is still in escrow:
// escrow -> refund owed to the buyer.
export async function recordRefundFromEscrow(refund, orderNumber) {
  await recordTransaction(
    `refund:${refund._id}`,
    [
      { type: 'refund', account: 'escrow', direction: 'debit', amountMinor: refund.amountMinor },
      { type: 'refund', account: 'refund_payable', direction: 'credit', amountMinor: refund.amountMinor },
    ],
    refundRefs(refund, { description: `Refund decided for order ${orderNumber} (${refund.kind})` })
  );
}

// What's left in escrow after a partial refund goes to the seller and TICSTO.
export async function recordSettlementRelease(order, settlement, { reason } = {}) {
  await recordTransaction(
    `release:${order._id}`,
    [
      { type: 'escrow_release', account: 'escrow', direction: 'debit', amountMinor: settlement.sellerNetMinor + settlement.commissionMinor },
      { type: 'escrow_release', account: 'seller_payable', direction: 'credit', amountMinor: settlement.sellerNetMinor },
      { type: 'commission', account: 'platform_revenue', direction: 'credit', amountMinor: settlement.commissionMinor },
    ],
    { ...orderRefs(order), description: `Escrow released for order ${order.orderNumber} after a partial refund (${reason ?? 'dispute_resolved'})` }
  );
}

// Money that arrived but isn't part of a paid order (paid twice, wrong amount
// or currency): received, and owed straight back.
export async function recordUnmatchedRefund(refund, orderNumber) {
  await recordTransaction(
    `refund:${refund._id}`,
    [
      { type: 'unmatched_payment', account: 'buyer_payments', direction: 'debit', amountMinor: refund.amountMinor },
      { type: 'refund', account: 'refund_payable', direction: 'credit', amountMinor: refund.amountMinor },
    ],
    refundRefs(refund, { description: `Payment not matching order ${orderNumber}, to be refunded` })
  );
}

// Refund on a completed order (decision 9.4): taken back from what the
// seller is owed (which can go below zero if they were already paid) and from
// TICSTO's commission on the refunded items.
export async function recordRefundAfterCompletion(refund, orderNumber, { sellerMinor, commissionMinor }) {
  await recordTransaction(
    `refund:${refund._id}`,
    [
      { type: 'refund', account: 'seller_payable', direction: 'debit', amountMinor: sellerMinor },
      { type: 'refund', account: 'platform_revenue', direction: 'debit', amountMinor: commissionMinor },
      { type: 'refund', account: 'refund_payable', direction: 'credit', amountMinor: refund.amountMinor },
    ],
    refundRefs(refund, { description: `Refund on completed order ${orderNumber}` })
  );
}

// The admin refunded the buyer in the Flutterwave dashboard.
export async function recordRefundSent(refund) {
  await recordTransaction(
    `refund-sent:${refund._id}`,
    [
      { type: 'refund_sent', account: 'refund_payable', direction: 'debit', amountMinor: refund.amountMinor },
      { type: 'refund_sent', account: 'refunds', direction: 'credit', amountMinor: refund.amountMinor },
    ],
    refundRefs(refund, { externalRef: refund.flutterwaveRef, description: `Refund sent (Flutterwave ${refund.flutterwaveRef})` })
  );
}

// ---- Referral credits (decisions R.1–R.5, 9.7). Account: the referrer's shop. ----

// 2% of an order's kept items, credited to the referrer.
export async function recordReferralCredit(credit) {
  await recordTransaction(
    `referral:${credit.order}`,
    [
      { type: 'referral_credit', account: 'referral_expense', direction: 'debit', amountMinor: credit.amountMinor },
      { type: 'referral_credit', account: 'referral_payable', direction: 'credit', amountMinor: credit.amountMinor },
    ],
    { order: credit.order, shop: credit.referrerShop, currency: credit.currency, description: 'Referral credit (2% of the item amount)' }
  );
}

// A credit reduced or cancelled. Not paid yet: taken off the referral
// payable. Already paid: the referrer owes it, taken from future payouts.
export async function recordReferralReversal(credit, amountMinor, key, { alreadyPaid }) {
  await recordTransaction(
    `referral-reversal:${credit._id}:${key}`,
    [
      { type: 'referral_reversal', account: alreadyPaid ? 'seller_payable' : 'referral_payable', direction: 'debit', amountMinor },
      { type: 'referral_reversal', account: 'referral_expense', direction: 'credit', amountMinor },
    ],
    { order: credit.order, shop: credit.referrerShop, currency: credit.currency, description: `Referral credit reversed (${key})` }
  );
}

// Referral credits used to pay back what a referrer owes TICSTO.
export async function recordReferralRecovery(payout, amountMinor) {
  await recordTransaction(
    `referral-recovery:${payout._id}`,
    [
      { type: 'referral_recovery', account: 'referral_payable', direction: 'debit', amountMinor },
      { type: 'referral_recovery', account: 'seller_payable', direction: 'credit', amountMinor },
    ],
    { shop: payout.shop, payout: payout._id, currency: payout.currency, description: 'Referral credits used to repay a refund deduction' }
  );
}
