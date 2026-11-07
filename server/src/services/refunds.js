import { Order, Payout, Refund } from '../models/index.js';
import { inTransaction } from '../config/transactions.js';
import { HttpError } from '../utils/HttpError.js';
import { logAdminAction } from './adminLog.js';
import { accountBalances, recordRefundAfterCompletion, recordRefundFromEscrow, recordRefundSent, recordUnmatchedRefund } from './ledger.js';
import { adjustReferralCredit } from './referralCredits.js';
import { currentSettlement, settle } from './settlement.js';

// Recording refunds (decisions 9.3, 9.4). The money itself is sent by an admin
// in the Flutterwave dashboard; TICSTO records the decision ("owed") and then
// that it was sent, with Flutterwave's reference. Every step needs a typed
// reason and goes to the admin action log.

const money = (minor, currency) => new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(minor / 100);

// What a seller is owed and not yet tied to a payout: the ledger's "owed"
// balance, less payouts waiting for approval or failed (their money is still
// in "owed" but already promised to those payouts). Can be below zero after a
// refund on a completed order.
export async function sellerAvailableMinor(shopId, currency) {
  const [balance] = await accountBalances({ shop: shopId, account: 'seller_payable', currency });
  const owed = balance ? 0 - balance.balanceMinor : 0;
  const pending = await Payout.find({ shop: shopId, currency, status: { $in: ['awaiting_approval', 'failed'] } }, { amountMinor: 1, referralMinor: 1 });
  // Only the earnings part of a payout comes from "owed"; referral credits have their own account.
  return owed - pending.reduce((n, p) => n + p.amountMinor - (p.referralMinor ?? 0), 0);
}

const amountError = (message) => new HttpError(400, 'Please check the highlighted fields.', { amountMinor: message });

function historyEntry(status, admin, note) {
  return { status, at: new Date(), by: admin._id ?? admin, note };
}

// Refunds a payment that isn't part of the order (flag payment_mismatch or
// duplicate_payment): the money arrived, and goes straight back.
async function refundUnmatched(order, flag, admin, { amountMinor, reason, requestId }) {
  const amount = amountMinor ?? flag.amountMinor;
  if (!Number.isInteger(amount) || amount < 1 || (flag.amountMinor && amount > flag.amountMinor)) throw amountError('Enter an amount up to what was paid.');
  if (!flag.currency) throw amountError('This flag has no recorded currency; refund it in the Flutterwave dashboard and resolve it there.');
  const now = new Date();
  const claimed = await Order.updateOne(
    { _id: order._id, flags: { $elemMatch: { _id: flag._id, resolvedAt: null } } },
    { $set: { 'flags.$.resolvedAt': now, 'flags.$.resolvedBy': admin._id ?? admin } }
  );
  if (!claimed.modifiedCount) throw new HttpError(409, 'This flag is already resolved.');
  const [refund] = await Refund.create([{ order: order._id, shop: order.shop, buyer: order.buyer, flag: flag._id, kind: 'unmatched', currency: flag.currency, amountMinor: amount, reason, decidedBy: admin._id ?? admin, requestId }]);
  await recordUnmatchedRefund(refund, order.orderNumber);
  return refund;
}

// Paid after the stock sold out (flag refund_needed): the whole order is
// refunded from escrow before it ships.
async function refundSoldOut(order, flag, admin, { reason, requestId }) {
  const total = order.charge.totalMinor;
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, status: 'paid', 'escrow.status': 'held', flags: { $elemMatch: { _id: flag._id, resolvedAt: null } } },
    {
      $set: { status: 'refunded', 'escrow.status': 'refunded', settlement: settle(order.charge, total), 'flags.$.resolvedAt': new Date(), 'flags.$.resolvedBy': admin._id ?? admin },
      $push: { statusHistory: historyEntry('refunded', admin, `Refunded: ${reason}`) },
    },
    { returnDocument: 'after' }
  );
  if (!updated) throw new HttpError(409, 'Only a paid order that hasn’t shipped can be refunded this way.');
  const [refund] = await Refund.create([{ order: order._id, shop: order.shop, buyer: order.buyer, flag: flag._id, kind: 'sold_out', currency: order.charge.currency, amountMinor: total, reason, decidedBy: admin._id ?? admin, requestId }]);
  await recordRefundFromEscrow(refund, order.orderNumber);
  return refund;
}

// Refund on an order that already completed, e.g. a chargeback (9.4).
async function refundAfterCompletion(order, admin, { amountMinor, reason, confirmNegative, requestId }) {
  const { currency, totalMinor } = order.charge;
  const current = currentSettlement(order);
  const remaining = totalMinor - current.refundMinor;
  if (!Number.isInteger(amountMinor) || amountMinor < 1 || amountMinor > remaining) throw amountError(`Enter an amount up to ${money(remaining, currency)} (what hasn’t been refunded yet).`);
  const next = settle(order.charge, current.refundMinor + amountMinor);
  const sellerMinor = current.sellerNetMinor - next.sellerNetMinor;
  const commissionMinor = current.commissionMinor - next.commissionMinor;

  const available = await sellerAvailableMinor(order.shop, currency);
  if (available - sellerMinor < 0 && !confirmNegative) {
    const shortfall = sellerMinor - Math.max(available, 0);
    throw new HttpError(
      409,
      `This seller has already been paid for this. Recording the refund leaves them owing TICSTO ${money(shortfall, currency)}, which will be taken from their next payouts. Confirm to record it.`,
      { confirmNegative: `The seller will owe ${money(shortfall, currency)}.` }
    );
  }

  const updated = await Order.findOneAndUpdate(
    { _id: order._id, 'escrow.status': 'released', 'settlement.refundMinor': order.settlement?.refundMinor ?? { $exists: false } },
    {
      $set: { status: next.refundMinor === totalMinor ? 'refunded' : 'partially_refunded', settlement: next },
      $push: { statusHistory: historyEntry(next.refundMinor === totalMinor ? 'refunded' : 'partially_refunded', admin, `Refund after completion: ${reason}`) },
    },
    { returnDocument: 'after' }
  );
  if (!updated) throw new HttpError(409, 'The order changed meanwhile. Please reload and try again.');
  const [refund] = await Refund.create([{ order: order._id, shop: order.shop, buyer: order.buyer, kind: 'after_completion', currency, amountMinor, reason, decidedBy: admin._id ?? admin, requestId }]);
  await recordRefundAfterCompletion(refund, order.orderNumber, { sellerMinor, commissionMinor });
  await adjustReferralCredit(updated, refund._id); // the 2% follows the items kept
  return refund;
}

// An admin records a refund on an order: for a flag (pass flagId), or on a
// completed order. Disputes are refunded through their decision instead.
// requestId (optional, one per submit in the admin page) makes a repeat of
// the same request, e.g. a double-click, return the refund already recorded.
// The order, the refund, the ledger entries, the referral credit and the
// admin log are saved in one transaction.
export async function recordOrderRefund(orderId, admin, { flagId, amountMinor, reason, confirmNegative = false, requestId }) {
  return inTransaction(async () => {
    if (requestId) {
      const repeat = await Refund.findOne({ order: orderId, requestId });
      if (repeat) return repeat;
    }
    return refundOrder(orderId, admin, { flagId, amountMinor, reason, confirmNegative, requestId });
  });
}

async function refundOrder(orderId, admin, { flagId, amountMinor, reason, confirmNegative, requestId }) {
  const order = await Order.findById(orderId);
  if (!order) throw new HttpError(404, 'Order not found.');
  if (!order.charge?.currency) throw new HttpError(409, 'This order has no payment recorded.');

  let refund;
  if (flagId) {
    const flag = order.flags.id(flagId);
    if (!flag || flag.resolvedAt) throw new HttpError(409, 'This flag is already resolved.');
    if (flag.type === 'refund_needed') refund = await refundSoldOut(order, flag, admin, { reason, requestId });
    else refund = await refundUnmatched(order, flag, admin, { amountMinor, reason, requestId });
  } else {
    if (order.escrow?.status !== 'released') {
      throw new HttpError(409, order.status === 'disputed' ? 'This order has an open dispute: decide it on the dispute page.' : 'Only a completed order can be refunded here.');
    }
    refund = await refundAfterCompletion(order, admin, { amountMinor, reason, confirmNegative, requestId });
  }
  await logAdminAction(admin, 'refund_recorded', 'order', order._id, {
    reason,
    details: { refundId: refund._id, kind: refund.kind, amountMinor: refund.amountMinor, currency: refund.currency, confirmedNegative: Boolean(confirmNegative) },
  });
  return refund;
}

// The admin refunded the buyer in the Flutterwave dashboard.
// A repeat with the same requestId returns the refund as it is.
export async function markRefundSent(refundId, admin, { flutterwaveRef, reason, requestId }) {
  return inTransaction(async () => {
    const refund = await Refund.findOneAndUpdate(
      { _id: refundId, status: 'owed' },
      { status: 'sent', sentBy: admin._id ?? admin, sentAt: new Date(), flutterwaveRef, sentNote: reason, ...(requestId && { sentRequestId: requestId }) },
      { returnDocument: 'after' }
    );
    if (!refund) {
      const repeat = requestId && (await Refund.findOne({ _id: refundId, sentRequestId: requestId }));
      if (repeat) return repeat;
      throw new HttpError(409, 'Only a refund that is still owed can be marked as sent.');
    }
    await recordRefundSent(refund);
    await logAdminAction(admin, 'refund_sent', 'order', refund.order, { reason, details: { refundId: refund._id, flutterwaveRef, amountMinor: refund.amountMinor, currency: refund.currency } });
    return refund;
  });
}
