import mongoose from 'mongoose';
import { cents } from './shared.js';

// The daily payout run (decision 8.4): every seller whose released orders add
// up to at least the minimum gets one payout. Nothing is sent until an admin
// approves the run.
export const PAYOUT_RUN_STATUSES = ['awaiting_approval', 'approved', 'rejected'];

// Sellers left out of a run, and why (their money stays owed).
export const HOLD_REASONS = ['below_minimum', 'shop_not_approved', 'no_bank', 'account_review', 'name_mismatch', 'name_check_failed', 'refund_deduction'];

const heldSchema = new mongoose.Schema(
  {
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    reason: { type: String, enum: HOLD_REASONS, required: true },
    currency: String,
    amountMinor: cents({ default: 0 }),
  },
  { _id: false }
);

const payoutRunSchema = new mongoose.Schema(
  {
    // Calendar day in Lagos, YYYY-MM-DD; at most one run per day
    day: { type: String, required: true, unique: true },
    status: { type: String, enum: PAYOUT_RUN_STATUSES, default: 'awaiting_approval' },
    payoutCount: { type: Number, default: 0 },
    totalMinor: cents({ default: 0 }),
    currency: String,
    held: [heldSchema],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // empty = the daily job
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    decidedAt: Date,
    rejectReason: String,
  },
  { timestamps: true }
);

payoutRunSchema.index({ status: 1, createdAt: -1 });

export const PayoutRun = mongoose.model('PayoutRun', payoutRunSchema);
