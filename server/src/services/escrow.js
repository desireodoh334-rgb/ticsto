import { business } from '../config/business.js';
import { inTransaction } from '../config/transactions.js';
import { Dispute, Order } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';
import { recordRelease } from './ledger.js';
import { creditReferral } from './referralCredits.js';
import { plural } from '../utils/plural.js';

// Escrow after payment:
//   paid     escrow held; the seller ships
//   shipped  escrow held; releases ESCROW_DAYS after shipping
//   delivered the buyer confirmed; escrow still held for CONFIRMATION_DISPUTE_HOURS
//            (they can still report a problem), then released
//   completed escrow released: seller's net payable (step 8 pays it out)
//   disputed escrow frozen; nothing is released until the dispute is resolved (step 9)
// Every change is one conditional update, so two requests (or the job and a
// buyer) can never both act on the same order.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const RELEASABLE = ['shipped', 'delivered'];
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

// Releases one order's escrow if it is still held and due. A delivered order
// is released as "buyer_confirmed", a shipped one as "auto".
// The order update, the ledger entry and the referral credit are saved in one
// transaction; a job re-run finds the escrow no longer held and does nothing.
async function release(order, now) {
  const reason = order.status === 'delivered' ? 'buyer_confirmed' : 'auto';
  return inTransaction(async () => {
    const released = await Order.findOneAndUpdate(
      { _id: order._id, status: order.status, 'escrow.status': 'held', 'escrow.autoReleaseAt': { $lte: now } },
      {
        $set: { status: 'completed', completedAt: now, 'escrow.status': 'released', 'escrow.releasedAt': now, 'escrow.releaseReason': reason },
        $push: {
          statusHistory: {
            status: 'completed',
            at: now,
            note:
              reason === 'auto'
                ? `Released automatically ${plural(business.escrowDays, 'day')} after shipping`
                : `Released ${plural(business.confirmationDisputeHours, 'hour')} after the buyer confirmed delivery`,
          },
        },
      },
      { returnDocument: 'after' }
    );
    if (released) {
      await recordRelease(released, { reason });
      await creditReferral(released);
    }
    return released;
  });
}

// The buyer confirms they received the order. The payment is released to the
// seller CONFIRMATION_DISPUTE_HOURS later; until then the buyer can still
// report a problem, which freezes it.
export async function confirmDelivery(orderId, buyerId) {
  const now = new Date();
  const order = await Order.findOneAndUpdate(
    { _id: orderId, buyer: buyerId, status: 'shipped', 'escrow.status': 'held' },
    {
      $set: { status: 'delivered', deliveredAt: now, 'escrow.autoReleaseAt': new Date(now.getTime() + business.confirmationDisputeHours * HOUR_MS) },
      $push: { statusHistory: { status: 'delivered', at: now, by: buyerId, note: `Buyer confirmed delivery; payment released after ${plural(business.confirmationDisputeHours, 'hour')} unless a problem is reported` } },
    },
    { returnDocument: 'after' }
  );
  if (order) return order;
  const current = await Order.findOne({ _id: orderId, buyer: buyerId });
  if (!current) throw new HttpError(404, 'Order not found.');
  if (['delivered', 'completed'].includes(current.status)) throw new HttpError(409, 'You’ve already confirmed this order.');
  if (current.status === 'disputed') throw new HttpError(409, 'You reported a problem with this order. TICSTO will resolve it before payment is released.');
  throw new HttpError(409, 'You can confirm delivery once the seller has shipped the order.');
}

// Releases escrow that is due: shipped orders past ESCROW_DAYS, and delivered
// orders past their confirmation window. Run by a job.
export async function releaseDueEscrow(now = new Date()) {
  const due = await Order.find({ status: { $in: RELEASABLE }, 'escrow.status': 'held', 'escrow.autoReleaseAt': { $lte: now } }, { _id: 1, status: 1 }).limit(500);
  let released = 0;
  for (const order of due) if (await release(order, now)) released++;
  return released;
}

// The buyer reports a problem: escrow is frozen and a dispute is opened.
// Resolving disputes (refund or release) comes in step 9.
export async function openDispute(orderId, buyerId, { reason, description }) {
  const now = new Date();
  const order = await Order.findOneAndUpdate(
    { _id: orderId, buyer: buyerId, status: { $in: ['paid', ...RELEASABLE] }, 'escrow.status': 'held' },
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
  // The seller has 3 days to respond; an admin can decide at any time (9.3).
  const dispute = await Dispute.create({ order: order._id, buyer: buyerId, shop: order.shop, reason, description, sellerRespondBy: new Date(now.getTime() + 3 * DAY_MS) });
  console.warn(`[orders] DISPUTE opened for order ${order.orderNumber}: escrow frozen`);
  return { order, dispute };
}
