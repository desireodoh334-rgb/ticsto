import mongoose from 'mongoose';
import { PAYOUT_METHODS } from './Shop.js';
import { cents, currencyCode } from './shared.js';

export const PAYOUT_STATUSES = ['pending', 'processing', 'paid', 'failed'];

// One payout per order, created when that order's escrow is released.
const payoutSchema = new mongoose.Schema(
  {
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },

    // What the seller is owed, in USD (= order.amounts.sellerNetCents)
    amountUsdCents: cents({ required: true }),

    // What is actually sent, in the seller's currency: the order's
    // charge.sellerNetMinor, at the exchange rate locked at checkout (copied
    // from order.charge). Not re-converted at payout time (decision 6.1).
    currency: currencyCode({ required: true }),
    fxRate: { type: Number, min: 0 },
    fxLockedAt: Date,
    amountLocalMinor: cents(),

    method: { type: String, enum: PAYOUT_METHODS, required: true },
    // Idempotency key sent to Flutterwave so a retry can't pay twice
    reference: { type: String, required: true, unique: true },
    flutterwaveTransferId: String,

    status: { type: String, enum: PAYOUT_STATUSES, default: 'pending' },
    failureReason: String,
    attempts: { type: Number, default: 0, min: 0 },
    processedAt: Date,
  },
  { timestamps: true }
);

payoutSchema.index({ shop: 1, createdAt: -1 });
payoutSchema.index({ status: 1, createdAt: 1 });

export const Payout = mongoose.model('Payout', payoutSchema);
