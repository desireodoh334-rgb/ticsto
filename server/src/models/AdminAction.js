import mongoose from 'mongoose';

// Admin action log (decision 9.1): who did what, when, why, and to which
// record. Append-only, like the ledger: entries are never edited or deleted.
export const ADMIN_ACTIONS = [
  'shop_approved',
  'shop_rejected',
  'shop_suspended',
  'shop_reinstated',
  'user_banned',
  'user_unbanned',
  'product_approved',
  'product_rejected',
  'referral_cancelled',
  'payout_run_approved',
  'payout_run_rejected',
  'payout_retried',
  'payout_settled',
  'payout_account_approved',
  'payout_account_unchecked_approval', // flag: an approval made without a name check (migration)
  'new_seller_hold_waived',
  'dispute_decided',
  'refund_sent',
  'refund_recorded',
  'review_hidden',
  'review_shown',
  'report_dismissed',
  'report_actioned',
];
export const ADMIN_TARGETS = ['shop', 'user', 'product', 'order', 'dispute', 'review', 'report', 'payout', 'payout_run', 'referral'];

const adminActionSchema = new mongoose.Schema(
  {
    admin: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    action: { type: String, enum: ADMIN_ACTIONS, required: true },
    targetType: { type: String, enum: ADMIN_TARGETS, required: true },
    targetId: { type: mongoose.Schema.Types.ObjectId, required: true },
    // Typed by the admin. Required for decisions (validators); approvals may have none.
    reason: { type: String, trim: true, maxlength: 1000 },
    // Extra facts, e.g. { amountMinor, currency } for a refund
    details: { type: mongoose.Schema.Types.Mixed },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

adminActionSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });
adminActionSchema.index({ createdAt: -1 });

function rejectMutation() {
  throw new Error('The admin action log is append-only');
}
adminActionSchema.pre('save', function () {
  if (!this.isNew) rejectMutation();
});
for (const op of ['updateOne', 'updateMany', 'findOneAndUpdate', 'replaceOne', 'findOneAndReplace', 'deleteOne', 'deleteMany', 'findOneAndDelete']) {
  adminActionSchema.pre(op, rejectMutation);
}

export const AdminAction = mongoose.model('AdminAction', adminActionSchema);
