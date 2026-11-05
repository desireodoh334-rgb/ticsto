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
    // Calendar day in Lagos, YYYY-MM-DD. At most one active run per day
    // (waiting, approved or sent); a rejected run that sent nothing stops
    // counting, so the day can be run again.
    day: { type: String, required: true },
    active: { type: Boolean, default: true },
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
payoutRunSchema.index({ day: 1 }, { unique: true, partialFilterExpression: { active: true }, name: 'one_active_run_per_day' });

export const PayoutRun = mongoose.model('PayoutRun', payoutRunSchema);

// Databases made before rejected runs could be re-run have a plain unique
// index on day, and runs without "active". Run once at startup.
export async function migratePayoutRunIndexes() {
  await PayoutRun.updateMany({ active: { $exists: false }, status: 'rejected' }, { active: false });
  await PayoutRun.updateMany({ active: { $exists: false } }, { active: true });
  const indexes = await PayoutRun.collection.indexes().catch(() => []);
  if (indexes.some((i) => i.name === 'day_1' && i.unique)) await PayoutRun.collection.dropIndex('day_1');
  await PayoutRun.createIndexes();
}
