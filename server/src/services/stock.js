import { business } from '../config/business.js';
import { inTransaction } from '../config/transactions.js';
import { Order, Product } from '../models/index.js';
import { plural } from '../utils/plural.js';

export class StockError extends Error {
  constructor(productId) {
    super('Not enough stock');
    this.productId = productId;
  }
}

// Takes `qty` of each product out of stock. Each update only succeeds if
// enough stock is left, so two buyers can never both get the last item.
// All-or-nothing: if any line fails, the ones already taken are put back.
export async function takeStock(lines) {
  const taken = [];
  for (const { productId, qty } of lines) {
    const res = await Product.updateOne({ _id: productId, status: 'approved', stock: { $gte: qty } }, { $inc: { stock: -qty } });
    if (res.modifiedCount !== 1) {
      await returnStock(taken);
      throw new StockError(productId);
    }
    taken.push({ productId, qty });
  }
}

// One at a time: this can run inside a transaction (a late payment), where
// operations must not run in parallel.
export async function returnStock(lines) {
  for (const { productId, qty } of lines) await Product.updateOne({ _id: productId }, { $inc: { stock: qty } });
}

export const reservationExpiry = (from = new Date()) => new Date(from.getTime() + business.stockReservationMinutes * 60_000);

// Gives an unpaid order's reserved stock back and cancels the order.
// The reservation is flipped first, atomically, so stock is returned at most
// once even if the expiry job, a cancel and a payment race each other.
// The cancellation and the stock returned are saved in one transaction.
export function releaseReservation(orderId, note) {
  return inTransaction(() => cancelAndReturnStock(orderId, note));
}

async function cancelAndReturnStock(orderId, note) {
  const now = new Date();
  const order = await Order.findOneAndUpdate(
    { _id: orderId, status: 'pending_payment', 'reservation.status': 'held' },
    {
      $set: { 'reservation.status': 'released', 'reservation.releasedAt': now, status: 'cancelled', cancelledAt: now },
      $push: { statusHistory: { status: 'cancelled', at: now, note } },
    },
    { returnDocument: 'after' }
  );
  if (!order) return false;
  await returnStock(order.items.map((i) => ({ productId: i.product, qty: i.qty })));
  return true;
}

// Run every minute: releases reservations whose time is up.
export async function releaseExpiredReservations(now = new Date()) {
  const expired = await Order.find(
    { status: 'pending_payment', 'reservation.status': 'held', 'reservation.expiresAt': { $lte: now } },
    { _id: 1 }
  ).limit(200);
  let released = 0;
  for (const { _id } of expired) {
    if (await releaseReservation(_id, `Payment not completed within ${plural(business.stockReservationMinutes, 'minute')}`)) released++;
  }
  return released;
}

// Called when a payment for this order succeeds (step 6).
// - Reservation still held: the stock is now the buyer's.
// - Reservation already released (payment came late): try to take the stock
//   again. If it's gone, flag the order so an admin refunds the buyer.
// Safe to call more than once.
export async function claimStockForPaidOrder(orderId) {
  const held = await Order.findOneAndUpdate({ _id: orderId, 'reservation.status': 'held' }, { $set: { 'reservation.status': 'consumed' } });
  if (held) return { ok: true };

  const order = await Order.findById(orderId);
  if (!order) throw new Error(`Order ${orderId} not found`);
  if (order.reservation.status === 'consumed') return { ok: true };

  try {
    await takeStock(order.items.map((i) => ({ productId: i.product, qty: i.qty })));
    await Order.updateOne({ _id: orderId }, { $set: { 'reservation.status': 'consumed' } });
    return { ok: true };
  } catch (err) {
    if (!(err instanceof StockError)) throw err;
    const reason = 'Paid after the stock reservation expired, and the stock has since sold out.';
    await Order.updateOne(
      { _id: orderId, flags: { $not: { $elemMatch: { type: 'refund_needed', resolvedAt: null } } } },
      { $push: { flags: { type: 'refund_needed', reason } } }
    );
    console.warn(`[orders] REFUND NEEDED for order ${order.orderNumber}: ${reason}`);
    return { ok: false, refundNeeded: true };
  }
}
