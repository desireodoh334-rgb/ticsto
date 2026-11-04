import mongoose from 'mongoose';
import { cents, currencyCode } from './shared.js';

// A referrer's 2% credit on one completed order of a shop they referred
// (decisions R.1–R.5, 9.7). Paid out of TICSTO's commission.
//   held      waiting out the 30-day hold, then included in the next payout run
//   paid      sent to the referrer in a payout
//   reversed  cancelled in full (refund, or the referral was cancelled)
export const REFERRAL_CREDIT_STATUSES = ['held', 'paid', 'reversed'];

const referralCreditSchema = new mongoose.Schema(
  {
    referral: { type: mongoose.Schema.Types.ObjectId, ref: 'Referral', required: true },
    referrerShop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    referredShop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, unique: true },
    currency: currencyCode({ required: true }),
    // 2% of this (the item amount the seller kept), at the order's locked rate
    baseMinor: cents({ required: true }),
    amountMinor: cents({ required: true }), // current amount, after any reversal
    reversedMinor: cents({ default: 0 }),
    // Part of reversedMinor booked as a debt of the referrer, because the
    // credit was already paid or promised to a payout at the time
    debtMinor: cents({ default: 0 }),
    status: { type: String, enum: REFERRAL_CREDIT_STATUSES, default: 'held' },
    payableAt: { type: Date, required: true }, // credited + 30 days
    payout: { type: mongoose.Schema.Types.ObjectId, ref: 'Payout', default: null },
    paidAt: Date,
  },
  { timestamps: true }
);

referralCreditSchema.index({ referrerShop: 1, status: 1 });
referralCreditSchema.index({ status: 1, payableAt: 1, payout: 1 }); // payout runs

export const ReferralCredit = mongoose.model('ReferralCredit', referralCreditSchema);
