import mongoose from 'mongoose';
import { FEE_PAYERS } from '../config/business.js';
import { addressSchema, cents, currencyCode } from './shared.js';

export const ORDER_STATUSES = [
  'pending_payment',
  'paid', // funds held in escrow, waiting for the seller to ship
  'shipped', // escrow timer running
  'delivered', // buyer confirmed delivery
  'completed', // escrow released to seller
  'disputed',
  'refunded',
  'partially_refunded',
  'cancelled',
];
export const PAYMENT_STATUSES = ['pending', 'successful', 'failed', 'refunded'];
export const ESCROW_STATUSES = ['pending', 'held', 'frozen', 'released', 'refunded'];
export const ESCROW_RELEASE_REASONS = ['buyer_confirmed', 'auto', 'admin', 'dispute_resolved'];

// Copied from the product at checkout so later edits don't change past orders.
const orderItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    title: { type: String, required: true },
    image: String,
    unitPriceUsdCents: cents({ required: true }),
    qty: { type: Number, required: true, min: 1, validate: Number.isInteger },
    // Rate used for this line (shop override > category > default) and the result.
    commissionRate: { type: Number, required: true, min: 0, max: 1 },
    commissionCents: cents({ required: true }),
  },
  { _id: false }
);

// All amounts are USD cents.
//   commissionCents = sum of each item's commission (shipping is not commissioned);
//                     commissionRate = commissionCents / subtotalCents, for display
//   totalCents      = subtotalCents + shippingCents (+ processorFeeCents if feePayer = buyer)
//   sellerNetCents  = subtotalCents + shippingCents - commissionCents (- processorFeeCents if feePayer = seller)
const amountsSchema = new mongoose.Schema(
  {
    subtotalCents: cents({ required: true }),
    shippingCents: cents({ default: 0 }),
    totalCents: cents({ required: true }),
    commissionRate: { type: Number, required: true, min: 0, max: 1 },
    commissionCents: cents({ required: true }),
    processorFeeCents: cents({ default: 0 }),
    feePayer: { type: String, enum: FEE_PAYERS, required: true },
    sellerNetCents: cents({ required: true }),
  },
  { _id: false }
);

const chargeSchema = new mongoose.Schema(
  {
    currency: currencyCode({ required: true }),
    fxRate: { type: Number, required: true, min: 0 }, // charge currency per 1 US$
    // 'test_fallback': TEST_FALLBACK_NGN_RATE was used (test mode only)
    fxSource: { type: String, enum: ['flutterwave', 'manual', 'fixed', 'test_fallback'], required: true },
    fxLockedAt: { type: Date, required: true },
    subtotalMinor: cents({ required: true }),
    shippingMinor: cents({ required: true }),
    totalMinor: cents({ required: true }),
    commissionMinor: cents({ required: true }),
    sellerNetMinor: cents({ required: true }),
    // This order's share of Flutterwave's fee, known once the payment is verified
    processorFeeMinor: cents({ default: 0 }),
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    provider: { type: String, default: 'flutterwave' },
    // One payment can cover several orders (same checkoutId), so txRef is not
    // unique per order. Each attempt gets a new reference:
    // ticsto-<checkoutId>-<attempt>
    txRef: { type: String, required: true },
    attempts: { type: Number, default: 0, min: 0 },
    flwTransactionId: String,
    // As verified with Flutterwave
    currency: currencyCode(),
    amountMinor: cents(),
    status: { type: String, enum: PAYMENT_STATUSES, default: 'pending' },
    paidAt: Date,
  },
  { _id: false }
);

const escrowSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ESCROW_STATUSES, default: 'pending' },
    heldAt: Date,
    // Set when the seller marks the order shipped: shippedAt + ESCROW_DAYS
    // (+ the new-seller hold days, if any)
    autoReleaseAt: Date,
    // New-seller hold: extra days added to the automatic release when the
    // order shipped (NEW_SELLER_EXTRA_ESCROW_DAYS at that time). Stored so a
    // later config change never alters it. Absent/0 = no hold.
    newSellerHoldDays: { type: Number, min: 0 },
    frozenAt: Date, // a dispute was opened; nothing is released until it's resolved (step 9)
    releasedAt: Date,
    releaseReason: { type: String, enum: ESCROW_RELEASE_REASONS },
  },
  { _id: false }
);

// Stock held for this order while the buyer pays (STOCK_RESERVATION_MINUTES).
//   held     -> stock taken from the products, waiting for payment
//   released -> payment didn't arrive in time (or checkout was cancelled); stock returned
//   consumed -> paid; the stock is the buyer's
export const RESERVATION_STATUSES = ['held', 'released', 'consumed'];

// Problems an admin must act on, e.g. a payment that arrived after the
// reserved stock was sold to someone else.
//   payment_mismatch: Flutterwave reported a successful payment for this
//   checkout with the wrong amount or currency; the order is not marked paid.
//   duplicate_payment: a second successful payment for an order already paid;
//   that money isn't part of the order and must go back.
export const ORDER_FLAG_TYPES = ['refund_needed', 'payment_mismatch', 'duplicate_payment'];
const orderFlagSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ORDER_FLAG_TYPES, required: true },
    reason: { type: String, required: true },
    // For payments that aren't part of the order (mismatch, duplicate): what arrived
    amountMinor: { type: Number, min: 0 },
    currency: String,
    flwTransactionId: String,
    at: { type: Date, default: Date.now },
    resolvedAt: Date,
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: true }
);

const statusEventSchema = new mongoose.Schema(
  {
    status: { type: String, enum: ORDER_STATUSES, required: true },
    at: { type: Date, default: Date.now },
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note: String,
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    // Groups the per-shop orders created from one cart/payment
    checkoutId: { type: String, required: true, index: true },
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },

    items: {
      type: [orderItemSchema],
      validate: { validator: (v) => v.length > 0, message: 'Order must have at least one item' },
    },
    amounts: { type: amountsSchema, required: true },

    // What the buyer is charged, in their currency (Nigeria: NGN), using the
    // exchange rate locked at checkout. The seller is paid sellerNetMinor in
    // this same currency at this same rate (step 8), so TICSTO carries no FX
    // risk. Minor units: kobo for NGN, cents for USD.
    charge: { type: chargeSchema, required: true },

    shippingAddress: { type: addressSchema, required: true },
    tracking: {
      carrier: String,
      trackingNumber: String,
      url: String,
      // Optional free text from the seller when marking shipped (courier, tracking number…)
      note: { type: String, trim: true, maxlength: 300 },
    },

    payment: { type: paymentSchema, required: true },
    reservation: {
      status: { type: String, enum: RESERVATION_STATUSES, default: 'held' },
      expiresAt: { type: Date, required: true },
      releasedAt: Date,
    },
    flags: [orderFlagSchema],
    status: { type: String, enum: ORDER_STATUSES, default: 'pending_payment' },
    escrow: { type: escrowSchema, default: () => ({}) },

    // After a refund: how the money was finally split (the order's charge
    // stays as it was at checkout). Payouts and referral credits use this when
    // present. refundMinor + commissionMinor + sellerNetMinor = charge.totalMinor.
    settlement: {
      refundMinor: { type: Number, min: 0 },
      keptItemsMinor: { type: Number, min: 0 },
      commissionMinor: { type: Number, min: 0 },
      sellerNetMinor: { type: Number, min: 0 },
    },

    // The payout that sent this order's seller net (set when a payout run
    // includes it; cleared if that run is rejected)
    payout: { type: mongoose.Schema.Types.ObjectId, ref: 'Payout', default: null },

    shippedAt: Date,
    deliveredAt: Date,
    completedAt: Date,
    cancelledAt: Date,

    statusHistory: [statusEventSchema],
  },
  { timestamps: true }
);

orderSchema.index({ buyer: 1, createdAt: -1 });
orderSchema.index({ shop: 1, status: 1, createdAt: -1 });
orderSchema.index({ 'payment.txRef': 1 });
orderSchema.index({ 'payment.flwTransactionId': 1 });
orderSchema.index({ 'escrow.status': 1, 'escrow.autoReleaseAt': 1 }); // auto-release job
orderSchema.index({ 'reservation.status': 1, 'reservation.expiresAt': 1 }); // reservation expiry job
orderSchema.index({ 'flags.type': 1, 'flags.resolvedAt': 1 });
orderSchema.index({ shop: 1, 'escrow.status': 1, payout: 1 }); // payout runs
orderSchema.index({ 'payment.paidAt': 1 }); // admin dashboard: sales by period
orderSchema.index({ createdAt: 1 }); // admin dashboard: orders by status

export const Order = mongoose.model('Order', orderSchema);
