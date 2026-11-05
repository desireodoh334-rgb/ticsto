import mongoose from 'mongoose';
import { Dispute, Order, Refund } from '../models/index.js';
import { DISPUTE_STATUSES } from '../models/Dispute.js';
import { addEvidence, addMessage, decideDispute, disputeFor } from '../services/disputes.js';
import { getPrivate } from '../services/privateStorage.js';
import { markRefundSent, recordOrderRefund } from '../services/refunds.js';
import { HttpError } from '../utils/HttpError.js';

const validId = (id, what) => {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, `${what} not found.`);
  return id;
};
const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

export function refundView(r) {
  return { id: r.id, kind: r.kind, status: r.status, currency: r.currency, amountMinor: r.amountMinor, createdAt: r.createdAt, sentAt: r.sentAt };
}

// What each party sees. Admins also see who wrote what, the decision reason
// and the refund references; buyers and sellers see TICSTO's messages as "TICSTO".
async function disputeView(dispute, role, userId) {
  const isAdmin = role === 'admin';
  const order = await Order.findById(dispute.order).populate('shop', 'name slug').populate('buyer', 'name email');
  const refunds = await Refund.find({ order: dispute.order }).sort({ createdAt: 1 });
  return {
    id: dispute.id,
    status: dispute.status,
    isOpen: dispute.isOpen,
    reason: dispute.reason,
    description: dispute.description,
    createdAt: dispute.createdAt,
    sellerRespondBy: dispute.sellerRespondBy,
    sellerRespondedAt: dispute.sellerRespondedAt,
    yourRole: role,
    order: order && {
      id: order.id,
      orderNumber: order.orderNumber,
      checkoutId: role === 'buyer' || isAdmin ? order.checkoutId : undefined,
      status: order.status,
      shop: order.shop && { name: order.shop.name, slug: order.shop.slug },
      buyer: order.buyer && (role === 'buyer' || isAdmin ? { name: order.buyer.name, ...(isAdmin && { email: order.buyer.email }) } : { name: order.buyer.name }),
      items: (order.items ?? []).map((i) => ({ title: i.title, qty: i.qty })),
      charge: order.charge?.currency ? { currency: order.charge.currency, totalMinor: order.charge.totalMinor, subtotalMinor: order.charge.subtotalMinor, shippingMinor: order.charge.shippingMinor } : null,
      shippedAt: order.shippedAt,
      trackingNote: order.tracking?.note,
    },
    messages: (dispute.messages ?? []).map((m) => ({ id: m.id, role: m.role, body: m.body, at: m.at, mine: String(m.author) === String(userId) })),
    evidence: (dispute.evidence ?? []).map((e) => ({ id: e.id, role: e.role, caption: e.caption, mimeType: e.mimeType, size: e.size, at: e.at, mine: String(e.uploadedBy) === String(userId) })),
    resolution: dispute.resolution?.outcome
      ? { outcome: dispute.resolution.outcome, refundMinor: dispute.resolution.refundMinor, currency: dispute.resolution.currency, at: dispute.resolution.at, ...(isAdmin && { reason: dispute.resolution.reason }) }
      : null,
    refunds: refunds.map((r) => ({ ...refundView(r), ...(isAdmin && { flutterwaveRef: r.flutterwaveRef, reason: r.reason }) })),
  };
}

// ---- Buyer, seller and admin ----

export async function getDispute(req, res) {
  const { dispute, role } = await disputeFor(validId(req.params.id, 'Dispute'), req.user);
  res.json({ dispute: await disputeView(dispute, role, req.user._id) });
}

// The latest dispute on an order, for its buyer, seller or an admin.
export async function getDisputeForOrder(req, res) {
  const latest = await Dispute.findOne({ order: validId(req.params.orderId, 'Dispute') }).sort({ createdAt: -1 });
  if (!latest) throw new HttpError(404, 'Dispute not found.');
  const { dispute, role } = await disputeFor(latest._id, req.user);
  res.json({ dispute: await disputeView(dispute, role, req.user._id) });
}

export async function postMessage(req, res) {
  const { dispute, role } = await disputeFor(validId(req.params.id, 'Dispute'), req.user);
  const updated = await addMessage(dispute, req.user, role, req.body.body);
  res.status(201).json({ dispute: await disputeView(updated, role, req.user._id) });
}

export async function uploadEvidence(req, res) {
  const { dispute, role } = await disputeFor(validId(req.params.id, 'Dispute'), req.user);
  const caption = typeof req.body.caption === 'string' ? req.body.caption.trim().slice(0, 200) || undefined : undefined;
  const updated = await addEvidence(dispute, req.user, role, req.files?.files ?? [], caption);
  res.status(201).json({ dispute: await disputeView(updated, role, req.user._id) });
}

// Streams one evidence file to the buyer, the seller or an admin. No public URL.
export async function getEvidenceFile(req, res) {
  const { dispute } = await disputeFor(validId(req.params.id, 'Dispute'), req.user);
  const item = mongoose.isValidObjectId(req.params.evidenceId) ? dispute.evidence.id(req.params.evidenceId) : null;
  if (!item) throw new HttpError(404, 'File not found.');
  const file = await getPrivate(item.storageKey);
  res.set({
    'Content-Type': item.mimeType,
    'Content-Length': file.length,
    'Content-Disposition': `inline; filename="evidence.${EXTENSIONS[item.mimeType] ?? 'bin'}"`,
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'",
  });
  res.send(file);
}

// Disputes on the seller's orders.
export async function listSellerDisputes(req, res) {
  const disputes = await Dispute.find({ shop: req.shop._id }).sort({ createdAt: -1 }).limit(100).populate('order', 'orderNumber status');
  res.json({
    disputes: disputes.map((d) => ({ id: d.id, status: d.status, isOpen: d.isOpen, reason: d.reason, createdAt: d.createdAt, sellerRespondBy: d.sellerRespondBy, sellerRespondedAt: d.sellerRespondedAt, order: d.order && { orderNumber: d.order.orderNumber, status: d.order.status } })),
  });
}

// ---- Admin ----

export async function listDisputes(req, res) {
  const status = DISPUTE_STATUSES.includes(req.query.status) ? req.query.status : null;
  const filter = req.query.open === '0' ? { isOpen: false } : status ? { status } : { isOpen: true };
  // Oldest first, so the queue is worked in order.
  const disputes = await Dispute.find(filter).sort({ createdAt: filter.isOpen ? 1 : -1 }).limit(200).populate('order', 'orderNumber status charge').populate('shop', 'name');
  res.json({
    disputes: disputes.map((d) => ({
      id: d.id,
      status: d.status,
      isOpen: d.isOpen,
      reason: d.reason,
      createdAt: d.createdAt,
      sellerRespondBy: d.sellerRespondBy,
      sellerRespondedAt: d.sellerRespondedAt,
      evidenceCount: d.evidence?.length ?? 0,
      shop: d.shop && { name: d.shop.name },
      order: d.order && { id: d.order.id, orderNumber: d.order.orderNumber, status: d.order.status, currency: d.order.charge?.currency, totalMinor: d.order.charge?.totalMinor },
      outcome: d.resolution?.outcome,
    })),
  });
}

export async function decide(req, res) {
  const { dispute } = await decideDispute(validId(req.params.id, 'Dispute'), req.user, req.body);
  res.json({ dispute: await disputeView(dispute, 'admin', req.user._id) });
}

export async function listRefunds(req, res) {
  const status = req.query.status === 'sent' ? 'sent' : 'owed';
  const refunds = await Refund.find({ status }).sort({ createdAt: status === 'owed' ? 1 : -1 }).limit(200).populate('order', 'orderNumber payment').populate('buyer', 'name email').populate('shop', 'name');
  res.json({
    refunds: refunds.map((r) => ({
      ...refundView(r),
      reason: r.reason,
      flutterwaveRef: r.flutterwaveRef,
      order: r.order && { id: r.order.id, orderNumber: r.order.orderNumber, flwTransactionId: r.order.payment?.flwTransactionId },
      buyer: r.buyer && { name: r.buyer.name, email: r.buyer.email },
      shop: r.shop && { name: r.shop.name },
    })),
  });
}

export async function refundSent(req, res) {
  const refund = await markRefundSent(validId(req.params.id, 'Refund'), req.user, req.body);
  res.json({ refund: refundView(refund) });
}

export async function refundOrder(req, res) {
  const refund = await recordOrderRefund(validId(req.params.id, 'Order'), req.user, req.body);
  res.status(201).json({ refund: refundView(refund) });
}
