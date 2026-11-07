import { createHash } from 'node:crypto';
import { Dispute, Order, Refund, Shop } from '../models/index.js';
import { MAX_EVIDENCE_PER_PERSON } from '../models/Dispute.js';
import { detectFileType } from '../utils/fileType.js';
import { inTransaction } from '../config/transactions.js';
import { HttpError } from '../utils/HttpError.js';
import { logAdminAction } from './adminLog.js';
import { recordRefundFromEscrow, recordRelease, recordSettlementRelease } from './ledger.js';
import { putPrivate, removePrivate } from './privateStorage.js';
import { creditReferral } from './referralCredits.js';
import { settle } from './settlement.js';

// Disputes after a buyer reports a problem (escrow frozen, services/escrow.js),
// up to an admin's decision (decision 9.3). A frozen payment is only ever
// released or refunded here, never by a timer.

const EVIDENCE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

// The dispute and how this user takes part in it, or a 404.
export async function disputeFor(disputeId, user) {
  const dispute = await Dispute.findById(disputeId);
  if (!dispute) throw new HttpError(404, 'Dispute not found.');
  let role = null;
  if (user.role === 'admin') role = 'admin';
  else if (String(dispute.buyer) === String(user._id)) role = 'buyer';
  else if (await Shop.exists({ _id: dispute.shop, owner: user._id })) role = 'seller';
  if (!role) throw new HttpError(404, 'Dispute not found.');
  return { dispute, role };
}

const closed = () => new HttpError(409, 'This dispute has been decided.');

export async function addMessage(dispute, user, role, body) {
  if (!dispute.isOpen) throw closed();
  const now = new Date();
  const updated = await Dispute.findOneAndUpdate(
    { _id: dispute._id, isOpen: true },
    {
      $push: { messages: { author: user._id, role, body, at: now } },
      ...(role === 'seller' && !dispute.sellerRespondedAt && { $set: { sellerRespondedAt: now, status: 'under_review', isOpen: true } }),
    },
    { returnDocument: 'after' }
  );
  if (!updated) throw closed();
  return updated;
}

export async function addEvidence(dispute, user, role, files, caption) {
  if (!dispute.isOpen) throw closed();
  const already = dispute.evidence.filter((e) => String(e.uploadedBy) === String(user._id)).length;
  if (!files.length) throw new HttpError(400, 'Please check the highlighted fields.', { files: 'Choose at least one photo or PDF.' });
  if (already + files.length > MAX_EVIDENCE_PER_PERSON) {
    throw new HttpError(400, 'Please check the highlighted fields.', { files: `You can add up to ${MAX_EVIDENCE_PER_PERSON} files to a dispute (${MAX_EVIDENCE_PER_PERSON - already} left).` });
  }
  const items = [];
  for (const file of files) {
    const type = detectFileType(file.buffer);
    if (!type || !EVIDENCE_TYPES.includes(type.mime)) throw new HttpError(400, 'Please check the highlighted fields.', { files: 'Upload JPEG, PNG or WebP photos, or PDFs.' });
    items.push({ file, type });
  }
  const stored = [];
  try {
    for (const { file, type } of items) {
      stored.push({
        storageKey: await putPrivate(file.buffer),
        mimeType: type.mime,
        size: file.size,
        sha256: createHash('sha256').update(file.buffer).digest('hex'),
        caption,
        uploadedBy: user._id,
        role,
      });
    }
  } catch (err) {
    await Promise.all(stored.map((d) => removePrivate(d.storageKey)));
    throw err;
  }
  const updated = await Dispute.findOneAndUpdate({ _id: dispute._id, isOpen: true }, { $push: { evidence: { $each: stored } } }, { returnDocument: 'after' });
  if (!updated) {
    await Promise.all(stored.map((d) => removePrivate(d.storageKey)));
    throw closed();
  }
  return updated;
}

// The admin's decision. outcome: release_to_seller | refund_full | refund_partial.
// requestId (optional, one per submit in the admin page) makes a repeat of the
// same request, e.g. a double-click, return the decision already made.
// Everything the decision changes (dispute, order, refund, ledger, referral
// credit, admin log) is saved in one transaction.
export async function decideDispute(disputeId, admin, { outcome, refundMinor, reason, requestId }) {
  const current = await Dispute.findById(disputeId);
  if (!current) throw new HttpError(404, 'Dispute not found.');
  if (requestId && current.resolution?.requestId === requestId) return { dispute: current, order: await Order.findById(current.order) };
  const order = await Order.findById(current.order);
  if (!order || order.escrow?.status !== 'frozen') throw new HttpError(409, 'The payment for this order isn’t on hold.');
  const { totalMinor, currency } = order.charge;
  const refundAmount = outcome === 'refund_full' ? totalMinor : outcome === 'refund_partial' ? refundMinor : 0;
  if (outcome === 'refund_partial' && !(Number.isInteger(refundMinor) && refundMinor > 0 && refundMinor < totalMinor)) {
    throw new HttpError(400, 'Please check the highlighted fields.', { refundMinor: 'Enter an amount above zero and below the order total (for the full amount, choose a full refund).' });
  }

  return inTransaction(() => applyDecision(disputeId, order, admin, { outcome, refundAmount, reason, requestId }));
}

async function applyDecision(disputeId, order, admin, { outcome, refundAmount, reason, requestId }) {
  const { currency } = order.charge;
  // The same request, decided meanwhile (two at once): return that decision.
  const repeat = requestId && (await Dispute.findOne({ _id: disputeId, 'resolution.requestId': requestId }));
  if (repeat) return { dispute: repeat, order: await Order.findById(order._id) };
  // Claim the decision first, so it can only be made once.
  const now = new Date();
  const dispute = await Dispute.findOneAndUpdate(
    { _id: disputeId, isOpen: true },
    { status: 'resolved', isOpen: false, resolution: { outcome, refundMinor: refundAmount, currency, resolvedBy: admin._id ?? admin, reason, at: now, ...(requestId && { requestId }) } },
    { returnDocument: 'after' }
  );
  if (!dispute) throw closed();

  const by = admin._id ?? admin;
  const frozen = { _id: order._id, 'escrow.status': 'frozen' };
  let updated;
  if (outcome === 'release_to_seller') {
    updated = await Order.findOneAndUpdate(
      frozen,
      {
        $set: { status: 'completed', completedAt: now, 'escrow.status': 'released', 'escrow.releasedAt': now, 'escrow.releaseReason': 'dispute_resolved' },
        $push: { statusHistory: { status: 'completed', at: now, by, note: `Dispute decided: released to the seller. ${reason}` } },
      },
      { returnDocument: 'after' }
    );
    if (updated) {
      await recordRelease(updated, { reason: 'dispute_resolved', by });
      await creditReferral(updated);
    }
  } else {
    const settlement = settle(order.charge, refundAmount);
    const full = outcome === 'refund_full';
    updated = await Order.findOneAndUpdate(
      frozen,
      {
        $set: {
          status: full ? 'refunded' : 'partially_refunded',
          settlement,
          'escrow.status': full ? 'refunded' : 'released',
          ...(!full && { completedAt: now, 'escrow.releasedAt': now, 'escrow.releaseReason': 'dispute_resolved' }),
        },
        $push: { statusHistory: { status: full ? 'refunded' : 'partially_refunded', at: now, by, note: `Dispute decided: ${full ? 'full' : 'partial'} refund. ${reason}` } },
      },
      { returnDocument: 'after' }
    );
    if (updated) {
      const [refund] = await Refund.create([{ order: order._id, shop: order.shop, buyer: order.buyer, dispute: dispute._id, kind: 'dispute', currency, amountMinor: refundAmount, reason, decidedBy: by }]);
      await recordRefundFromEscrow(refund, order.orderNumber);
      if (!full) {
        await recordSettlementRelease(updated, settlement, { reason: 'dispute_resolved' });
        await creditReferral(updated); // 2% of the items the seller kept
      }
    }
  }
  if (!updated) throw new HttpError(409, 'The order changed meanwhile. Please reload and try again.');
  await logAdminAction(admin, 'dispute_decided', 'dispute', dispute._id, { reason, details: { outcome, refundMinor: refundAmount, currency, orderId: order._id } });
  return { dispute, order: updated };
}
