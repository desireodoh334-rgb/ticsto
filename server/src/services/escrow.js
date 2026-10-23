import { business } from '../config/business.js';
import { Dispute, Order } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';
import { recordRelease } from './ledger.js';

// Escrow after payment:
//   paid     escrow held; the seller ships
//   shipped  escrow held; releases ESCROW_DAYS after shipping, or earlier when
//            the buyer confirms delivery
//   completed escrow released: seller's net payable (step 8 pays it out)
//   disputed escrow frozen; nothing is released until the dispute is resolved (step 9)
// Every change is one conditional update, so two requests (or the job and a
// buyer) can never both act on the same order.

const DAY_MS = 24 * 60 * 60 * 1000;
const UNRESOLVED_REFUND = { $elemMatch: { type: 'refund_needed', resolvedAt: null } };

export async function markShipped(orderId, shopId, { note } = {}, by) {
  const now = new Date();
  const order = await Order.findOneAndUpdate(
    { _id: orderId, shop: shopId, status: 'paid', 'escrow.status': 'held', flags: { $not: UNRESOLVED_REFUND } },
    {
      $set: {
        status: 'shipped',
        shippedAt: now,
        'escrow.autoReleaseAt': new Date(now.getTime() + business.escrowDays * DAY_MS),
        ...(note && { 'tracking.note': note }),
      },
      $push: { statusHistory: { status: 'shipped', at: now, by, ...(note && { note }) } },
    },
    { returnDocument: 'after' }
  );
  if (order) return order;

  const current = await Order.findOne({ _id: orderId, shop: shopId });
  if (!current) throw new HttpError(404, 'Order not found.');
  if (current.flags.some((f) => f.type === 'refund_needed' && !f.resolvedAt)) throw new HttpError(409, 'Don’t ship this order: TICSTO is refunding the buyer.');
  if (current.status === 'shipped') throw new HttpError(409, 'This order is already marked as shipped.');
  if (current.status === 'disputed') throw new HttpError(409, 'The buyer reported a problem with this order. TICSTO will be in touch before anything else happens.');
  throw new HttpError(409, 'Only paid orders can be marked as shipped.');
}

async function release(filter, reason, by) {
  const now = new Date();
  const order = await Order.findOneAndUpdate(
    { ...filter, status: 'shipped', 'escrow.status': 'held' },
    {
      $set: {
        status: 'completed',
        completedAt: now,
        ...(reason === 'buyer_confirmed' && { deliveredAt: now }),
        'escrow.status': 'released',
        'escrow.releasedAt': now,
        'escrow.releaseReason': reason,
      },
      $push: {
        statusHistory: {
          $each: [
            ...(reason === 'buyer_confirmed' ? [{ status: 'delivered', at: now, by, note: 'Buyer confirmed delivery' }] : []),
            { status: 'completed', at: now, by, note: reason === 'auto' ? `Released automatically ${business.escrowDays} days after shipping` : 'Released early: buyer confirmed delivery' },
          ],
        },
      },
    },
    { returnDocument: 'after' }
  );
  if (order) await recordRelease(order, { reason, by });
  return order;
}

// The buyer confirms they received the order: escrow is released early.
export async function confirmDelivery(orderId, buyerId) {
  const order = await release({ _id: orderId, buyer: buyerId }, 'buyer_confirmed', buyerId);
  if (order) return order;
  const current = await Order.findOne({ _id: orderId, buyer: buyerId });
  if (!current) throw new HttpError(404, 'Order not found.');
  if (current.status === 'completed') throw new HttpError(409, 'You’ve already confirmed this order.');
  if (current.status === 'disputed') throw new HttpError(409, 'You reported a problem with this order. TICSTO will resolve it before payment is released.');
  throw new HttpError(409, 'You can confirm delivery once the seller has shipped the order.');
}

// Releases escrow for shipped orders whose ESCROW_DAYS have passed. Run by a job.
export async function releaseDueEscrow(now = new Date()) {
  const due = await Order.find({ status: 'shipped', 'escrow.status': 'held', 'escrow.autoReleaseAt': { $lte: now } }, { _id: 1 }).limit(500);
  let released = 0;
  for (const { _id } of due) {
    if (await release({ _id, 'escrow.autoReleaseAt': { $lte: now } }, 'auto')) released++;
  }
  return released;
}

// The buyer reports a problem: escrow is frozen and a dispute is opened.
// Resolving disputes (refund or release) comes in step 9.
export async function openDispute(orderId, buyerId, { reason, description }) {
  const now = new Date();
  const order = await Order.findOneAndUpdate(
    { _id: orderId, buyer: buyerId, status: { $in: ['paid', 'shipped'] }, 'escrow.status': 'held' },
    {
      $set: { status: 'disputed', 'escrow.status': 'frozen', 'escrow.frozenAt': now },
      $push: { statusHistory: { status: 'disputed', at: now, by: buyerId, note: 'Buyer reported a problem; payment to the seller is on hold' } },
    },
    { returnDocument: 'after' }
  );
  if (!order) {
    const current = await Order.findOne({ _id: orderId, buyer: buyerId });
    if (!current) throw new HttpError(404, 'Order not found.');
    if (current.status === 'disputed') throw new HttpError(409, 'You’ve already reported a problem with this order.');
    if (current.status === 'completed') throw new HttpError(409, 'Payment for this order has already been released to the seller. Please contact TICSTO support.');
    throw new HttpError(409, 'You can report a problem once the order is paid.');
  }
  const dispute = await Dispute.create({ order: order._id, buyer: buyerId, shop: order.shop, reason, description });
  console.warn(`[orders] DISPUTE opened for order ${order.orderNumber}: escrow frozen`);
  return { order, dispute };
}
