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
  },
  { _id: false }
);

// All amounts are USD cents.
//   commissionCents = subtotalCents * commissionRate   (shipping is not commissioned)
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

const paymentSchema = new mongoose.Schema(
  {
    provider: { type: String, default: 'flutterwave' },
    // One payment can cover several orders (same checkoutId), so txRef is not unique per order.
    txRef: { type: String, required: true },
    flwTransactionId: String,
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
    autoReleaseAt: Date,
    releasedAt: Date,
    releaseReason: { type: String, enum: ESCROW_RELEASE_REASONS },
  },
  { _id: false }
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

    // The local-currency estimate shown to the buyer at checkout (display only)
    display: {
      currency: currencyCode({ default: 'USD' }),
      fxRate: { type: Number, min: 0, default: 1 },
    },

    shippingAddress: { type: addressSchema, required: true },
    tracking: {
      carrier: String,
      trackingNumber: String,
      url: String,
    },

    payment: { type: paymentSchema, required: true },
    status: { type: String, enum: ORDER_STATUSES, default: 'pending_payment' },
    escrow: { type: escrowSchema, default: () => ({}) },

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
orderSchema.index({ 'escrow.status': 1, 'escrow.autoReleaseAt': 1 }); // auto-release job

export const Order = mongoose.model('Order', orderSchema);
