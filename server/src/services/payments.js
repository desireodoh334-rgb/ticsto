import { timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';
import { inTransaction } from '../config/transactions.js';
import { Order } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';
import { recordPayment } from './ledger.js';
import { claimStockForPaidOrder } from './stock.js';
import { plural } from '../utils/plural.js';

// Flutterwave redirect checkout, test mode only.
//
// Rule: an order is only marked paid after TICSTO asks Flutterwave directly
// (verifyTransaction) and the answer matches this checkout: status
// "successful", our tx_ref, the right currency and at least the right amount.
// The browser redirect and the webhook only say "go and check"; their own
// contents are never trusted.

export const PAYMENT_OPTIONS = 'card,banktransfer,ussd';
const TX_REF = /^ticsto-([0-9a-f-]{36})-(\d+)$/;

const toMinor = (major) => Math.round(Number(major) * 100);
const toMajor = (minor) => Number((minor / 100).toFixed(2));

export function checkoutTotals(orders) {
  return {
    currency: orders[0].charge.currency,
    totalMinor: orders.reduce((n, o) => n + o.charge.totalMinor, 0),
  };
}

// Creates a Flutterwave payment link for an unpaid checkout.
export async function startPayment(orders, buyer, flutterwave) {
  const now = new Date();
  if (orders.some((o) => !o.charge?.currency)) throw new HttpError(409, 'This order was placed before online payment was available. Please check out again.');
  if (orders.every((o) => o.payment.status === 'successful')) throw new HttpError(409, 'This order is already paid.');
  if (orders.some((o) => o.status !== 'pending_payment' || o.reservation.status !== 'held' || o.reservation.expiresAt <= now)) {
    throw new HttpError(409, 'Time’s up: this order can no longer be paid. Please check out again.');
  }

  const checkoutId = orders[0].checkoutId;
  const attempt = Math.max(...orders.map((o) => o.payment.attempts)) + 1;
  const txRef = `ticsto-${checkoutId}-${attempt}`;
  const { currency, totalMinor } = checkoutTotals(orders);

  const { link } = await flutterwave.createPayment({
    tx_ref: txRef,
    amount: toMajor(totalMinor),
    currency,
    redirect_url: `${env.clientUrl}/checkout/${checkoutId}`,
    payment_options: PAYMENT_OPTIONS,
    customer: { email: buyer.email, name: buyer.name, ...(buyer.phone && { phonenumber: buyer.phone }) },
    customizations: { title: 'TICSTO', description: `${plural(orders.length, 'order')}: ${orders.map((o) => o.orderNumber).join(', ')}` },
    meta: { checkoutId },
  });

  await Order.updateMany({ checkoutId }, { $set: { 'payment.txRef': txRef, 'payment.attempts': attempt } });
  return { link };
}

// Spreads Flutterwave's fee across the orders by their totals; the last order
// takes the rounding remainder so the parts add up exactly.
function splitFee(orders, feeMinor, totalMinor) {
  let given = 0;
  return orders.map((o, i) => {
    const share = i === orders.length - 1 ? feeMinor - given : Math.floor((feeMinor * o.charge.totalMinor) / totalMinor);
    given += share;
    return share;
  });
}

async function flagMismatch(checkoutId, reason, tx) {
  // Recorded once, on the first order of the checkout, with what arrived, so
  // the refund (decision 9.3) is for the right amount.
  const [first] = await Order.find({ checkoutId }).sort({ _id: 1 }).limit(1);
  await Order.updateOne(
    { _id: first._id, flags: { $not: { $elemMatch: { type: 'payment_mismatch', flwTransactionId: String(tx.id) } } } },
    { $push: { flags: { type: 'payment_mismatch', reason, amountMinor: toMinor(tx.amount), currency: tx.currency, flwTransactionId: String(tx.id) } } }
  );
  console.warn(`[payments] PAYMENT MISMATCH for checkout ${checkoutId}: ${reason}`);
}

// Verifies a transaction with Flutterwave and, if it checks out, marks the
// checkout's orders paid. Safe to call any number of times, from the redirect
// and the webhook at once.
// Returns { status: 'paid' | 'failed' | 'pending' | 'mismatch', checkoutId }.
export async function confirmPayment(transactionId, flutterwave, { checkoutId: expectedCheckoutId } = {}) {
  // Already paid: nothing to check, so a repeated check (a refresh, a second
  // tab, the page asking twice) never depends on reaching Flutterwave again.
  if (expectedCheckoutId) {
    const existing = await Order.find({ checkoutId: expectedCheckoutId }, { 'payment.status': 1 });
    if (existing.length && existing.every((o) => o.payment.status === 'successful')) return { status: 'paid', checkoutId: expectedCheckoutId };
  }

  const tx = await flutterwave.verifyTransaction(transactionId);
  const match = TX_REF.exec(tx?.tx_ref ?? '');
  if (!match) throw new HttpError(400, 'This payment isn’t for a TICSTO order.');
  const checkoutId = match[1];
  if (expectedCheckoutId && checkoutId !== expectedCheckoutId) throw new HttpError(400, 'This payment belongs to a different order.');

  const orders = await Order.find({ checkoutId }).sort({ _id: 1 });
  if (!orders.length) throw new HttpError(404, 'Order not found.');
  if (orders.some((o) => !o.charge?.currency)) throw new HttpError(409, 'This order was placed before online payment was available.');

  if (tx.status !== 'successful') return { status: tx.status === 'failed' ? 'failed' : 'pending', checkoutId };

  const { currency, totalMinor } = checkoutTotals(orders);
  const paidMinor = toMinor(tx.amount);
  if (tx.currency !== currency || paidMinor < totalMinor) {
    await flagMismatch(checkoutId, `Flutterwave transaction ${tx.id}: paid ${tx.currency} ${toMajor(paidMinor)}, expected ${currency} ${toMajor(totalMinor)}.`, tx);
    return { status: 'mismatch', checkoutId };
  }

  const fees = splitFee(orders, toMinor(tx.app_fee ?? 0), totalMinor);
  const now = new Date();
  // All orders of the checkout become paid, with their stock and ledger
  // entries, in one transaction. Only the first confirmation changes anything:
  // a repeat (the webhook and the redirect together, a retried webhook) finds
  // the orders already paid and does nothing.
  const changed = await inTransaction(async () => {
    let n = 0;
    for (const [i, order] of orders.entries()) {
      const updated = await Order.findOneAndUpdate(
        { _id: order._id, 'payment.status': { $ne: 'successful' } },
        {
          $set: {
            'payment.status': 'successful',
            'payment.flwTransactionId': String(tx.id),
            'payment.txRef': tx.tx_ref,
            'payment.currency': tx.currency,
            'payment.amountMinor': i === orders.length - 1 ? paidMinor - orders.slice(0, -1).reduce((m, o) => m + o.charge.totalMinor, 0) : order.charge.totalMinor,
            'payment.paidAt': now,
            'charge.processorFeeMinor': fees[i],
            status: 'paid',
            'escrow.status': 'held',
            'escrow.heldAt': now,
          },
          $push: { statusHistory: { status: 'paid', at: now, note: `Flutterwave transaction ${tx.id}` } },
        },
        { returnDocument: 'after' }
      );
      if (!updated) continue;
      n++;
      await claimStockForPaidOrder(updated._id);
      await recordPayment(updated);
    }
    return n;
  });

  // A second, different successful payment for an order that was already
  // paid (e.g. the buyer paid twice): the money must go back.
  if (!changed && orders[0].payment.flwTransactionId && orders[0].payment.flwTransactionId !== String(tx.id)) {
    const reason = `Paid twice: Flutterwave transaction ${tx.id} arrived after the checkout was already paid by transaction ${orders[0].payment.flwTransactionId}. Refund ${tx.currency} ${toMajor(paidMinor)}.`;
    const res = await Order.updateOne(
      { _id: orders[0]._id, 'flags.flwTransactionId': { $ne: String(tx.id) } },
      { $push: { flags: { type: 'duplicate_payment', reason, amountMinor: paidMinor, currency: tx.currency, flwTransactionId: String(tx.id) } } }
    );
    if (res.modifiedCount) console.warn(`[payments] REFUND NEEDED for checkout ${checkoutId}: ${reason}`);
  }
  return { status: 'paid', checkoutId };
}

// Flutterwave signs webhooks by sending our secret hash in the verif-hash header.
export function webhookHashMatches(received) {
  const expected = env.flutterwave.webhookHash;
  if (!expected || typeof received !== 'string') return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
