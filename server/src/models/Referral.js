import mongoose from 'mongoose';

// A seller referred by another seller's code (decisions R.1–R.5). Recorded when
// the referred seller first applies, and locked after that. Earnings (2% of the
// referred shop's item subtotals, 12 months) are built after step 9.
export const REFERRAL_STATUSES = ['active', 'cancelled'];

const referralSchema = new mongoose.Schema(
  {
    referrerShop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, index: true },
    referredShop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true, unique: true },
    code: { type: String, required: true },
    status: { type: String, enum: REFERRAL_STATUSES, default: 'active' },
    cancelledAt: Date,
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    cancelReason: { type: String, trim: true, maxlength: 1000 },
  },
  { timestamps: true }
);

export const Referral = mongoose.model('Referral', referralSchema);
