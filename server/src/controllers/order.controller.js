import { business } from '../config/business.js';
import mongoose from 'mongoose';
import { Dispute, LedgerEntry, Order, Refund, Shop, User } from '../models/index.js';
import { ORDER_STATUSES, ESCROW_STATUSES, ORDER_FLAG_TYPES } from '../models/Order.js';
import { confirmDelivery, markShipped, openDispute } from '../services/escrow.js';
import { HttpError } from '../utils/HttpError.js';
import { fixStoredPlurals } from '../utils/plural.js';
import { buyerOrderView, chargeView } from './checkout.controller.js';

const orderId = (req) => {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Order not found.');
  return req.params.id;
};
const unresolved = (o, type) => o.flags.some((f) => f.type === type && !f.resolvedAt);

// ---- Seller ----

// Orders a seller deals with: paid and later (never unpaid or cancelled ones).
const SELLER_VISIBLE = ['paid', 'shipped', 'delivered', 'completed', 'disputed', 'refunded', 'partially_refunded'];

function sellerOrderView(o) {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    status: o.status,
    createdAt: o.createdAt,
    paidAt: o.payment.paidAt,
    items: o.items.map((i) => ({ productId: i.product, title: i.title, image: i.image, unitPriceUsdCents: i.unitPriceUsdCents, qty: i.qty })),
    // Needed to post the parcel
    shippingAddress: o.shippingAddress,
    charge: chargeView(o),
    shippedAt: o.shippedAt,
    trackingNote: o.tracking?.note,
    deliveredAt: o.deliveredAt,
    confirmationDisputeHours: business.confirmationDisputeHours,
    escrow: { status: o.escrow.status, autoReleaseAt: o.escrow.autoReleaseAt, releasedAt: o.escrow.releasedAt, releaseReason: o.escrow.releaseReason },
    // Extra days added to the automatic release because the shop is new
    newSellerHoldDays: o.escrow.newSellerHoldDays || 0,
    refundHold: unresolved(o, 'refund_needed'),
    // After a refund: what the seller keeps (refund + commission + net = total)
    settlement: o.settlement?.sellerNetMinor != null ? { refundMinor: o.settlement.refundMinor, commissionMinor: o.settlement.commissionMinor, sellerNetMinor: o.settlement.sellerNetMinor } : null,
  };
}

export async function listSellerOrders(req, res) {
  const status = SELLER_VISIBLE.includes(req.query.status) ? req.query.status : { $in: SELLER_VISIBLE };
  const orders = await Order.find({ shop: req.shop._id, status }).sort({ createdAt: -1 }).limit(200);
  res.json({ orders: orders.map(sellerOrderView) });
}

export async function shipOrder(req, res) {
  const order = await markShipped(orderId(req), req.shop._id, { note: req.body.note }, req.user.id);
  res.json({ order: sellerOrderView(order) });
}

// ---- Buyer ----

export async function confirmOrderDelivery(req, res) {
  const order = await confirmDelivery(orderId(req), req.user.id);
  res.json({ order: buyerOrderView(await order.populate('shop', 'name slug')) });
}

export async function reportProblem(req, res) {
  const { order } = await openDispute(orderId(req), req.user.id, req.body);
  res.status(201).json({ order: buyerOrderView(await order.populate('shop', 'name slug')) });
}

// ---- Admin ----

const PAGE_SIZE = 50;
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Admin views must load for any order, including ones written before a field
// existed (e.g. step 5 orders have no charge) or with fields missing: every
// read is guarded and falls back to an empty value.
const list = (v) => (Array.isArray(v) ? v : []);
const num = (v) => (Number.isFinite(v) ? v : null);

export function adminOrderView(o) {
  const payment = o.payment ?? {};
  const escrow = o.escrow ?? {};
  return {
    id: o.id,
    orderNumber: o.orderNumber ?? '(no number)',
    checkoutId: o.checkoutId,
    status: o.status ?? 'pending_payment',
    createdAt: o.createdAt,
    buyer: o.buyer ? { name: o.buyer.name, email: o.buyer.email } : null,
    shop: o.shop ? { name: o.shop.name, slug: o.shop.slug } : null,
    totalCents: num(o.amounts?.totalCents),
    charge: chargeView(o),
    paid: payment.status === 'successful',
    payment: { status: payment.status ?? 'pending', flwTransactionId: payment.flwTransactionId, paidAt: payment.paidAt, processorFeeMinor: num(o.charge?.processorFeeMinor) ?? 0 },
    escrow: {
      status: escrow.status ?? 'pending',
      heldAt: escrow.heldAt,
      autoReleaseAt: escrow.autoReleaseAt,
      newSellerHoldDays: escrow.newSellerHoldDays || 0,
      frozenAt: escrow.frozenAt,
      releasedAt: escrow.releasedAt,
      releaseReason: escrow.releaseReason,
    },
    shippedAt: o.shippedAt,
    trackingNote: o.tracking?.note,
    flags: list(o.flags)
      .filter((f) => f && !f.resolvedAt)
      .map((f) => ({ id: f._id ? String(f._id) : undefined, type: f.type, reason: f.reason, at: f.at, amountMinor: num(f.amountMinor), currency: f.currency })),
  };
}

// Filters (all optional): status, escrow, flagged=1, q (order number, buyer
// email or shop name), from / to (YYYY-MM-DD, by order date), page.
export async function listAllOrders(req, res) {
  const q = req.query;
  const filter = {};
  if (ORDER_STATUSES.includes(q.status)) filter.status = q.status;
  if (ESCROW_STATUSES.includes(q.escrow)) filter['escrow.status'] = q.escrow;
  if (q.flagged === '1') filter.flags = { $elemMatch: { type: { $in: ORDER_FLAG_TYPES }, resolvedAt: null } };
  const day = (v) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00Z`) : null);
  const from = day(q.from);
  const to = day(q.to);
  if (from || to) filter.createdAt = { ...(from && { $gte: from }), ...(to && { $lt: new Date(to.getTime() + 86_400_000) }) };
  const search = typeof q.q === 'string' ? q.q.trim().slice(0, 100) : '';
  if (search) {
    const re = new RegExp(escapeRegex(search), 'i');
    const [users, shops] = await Promise.all([
      User.find({ email: re }, { _id: 1 }).limit(100),
      Shop.find({ name: re }, { _id: 1 }).limit(100),
    ]);
    filter.$or = [{ orderNumber: re }, { buyer: { $in: users.map((u) => u._id) } }, { shop: { $in: shops.map((s) => s._id) } }];
  }
  const page = Math.max(1, Math.min(1000, Number.parseInt(q.page, 10) || 1));
  const [orders, total] = await Promise.all([
    Order.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .populate('buyer', 'name email')
      .populate('shop', 'name slug'),
    Order.countDocuments(filter),
  ]);
  res.json({ orders: orders.map(adminOrderView), page, pageSize: PAGE_SIZE, total });
}

// One order with its history and ledger entries.
export async function getOrderForAdmin(req, res) {
  const order = await Order.findById(orderId(req)).populate('buyer', 'name email').populate('shop', 'name slug');
  if (!order) throw new HttpError(404, 'Order not found.');
  const [ledger, refunds, disputes] = await Promise.all([
    LedgerEntry.find({ order: order._id }).sort({ createdAt: 1, _id: 1 }),
    Refund.find({ order: order._id }).sort({ createdAt: 1 }),
    Dispute.find({ order: order._id }, { status: 1, isOpen: 1, createdAt: 1, 'resolution.outcome': 1 }).sort({ createdAt: 1 }),
  ]);
  res.json({
    refunds: refunds.map((r) => ({ id: r.id, kind: r.kind, status: r.status, currency: r.currency, amountMinor: r.amountMinor, reason: r.reason, flutterwaveRef: r.flutterwaveRef, createdAt: r.createdAt, sentAt: r.sentAt })),
    disputes: disputes.map((d) => ({ id: d.id, status: d.status, isOpen: d.isOpen, outcome: d.resolution?.outcome, createdAt: d.createdAt })),
    order: {
      ...adminOrderView(order),
      settlement: order.settlement?.sellerNetMinor != null ? { refundMinor: order.settlement.refundMinor, commissionMinor: order.settlement.commissionMinor, sellerNetMinor: order.settlement.sellerNetMinor } : null,
      items: list(order.items)
        .filter(Boolean)
        .map((i) => ({ title: i.title, qty: i.qty, unitPriceUsdCents: num(i.unitPriceUsdCents), commissionCents: num(i.commissionCents) })),
      shippingAddress: order.shippingAddress ?? null,
      statusHistory: list(order.statusHistory)
        .filter(Boolean)
        .map((h) => ({ status: h.status, at: h.at, note: fixStoredPlurals(h.note) })),
    },
    ledger: ledger.map((e) => ({
      id: e.id,
      transactionId: e.transactionId,
      type: e.type,
      account: e.account,
      direction: e.direction,
      amountMinor: e.amountMinor,
      currency: e.currency,
      description: e.description,
      at: e.createdAt,
    })),
  });
}
