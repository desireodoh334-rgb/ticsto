import mongoose from 'mongoose';
import { cents, currencyCode } from './shared.js';

// One Flutterwave transfer to one seller, covering all their released orders
// in a payout run (decision 8.1: batched, not one payout per order). The amount
// is the sum of those orders' charge.sellerNetMinor: the seller's net in their
// currency at each order's locked checkout rate, never re-converted (6.1).
//
//   awaiting_approval  in a run an admin hasn't approved yet
//   processing         sent; Flutterwave hasn't confirmed the result yet
//   paid               Flutterwave confirmed SUCCESSFUL
//   failed             Flutterwave confirmed FAILED (or refused it), and it
//                      won't be retried automatically; an admin decides
//   unknown            no answer when sending: it may or may not exist at
//                      Flutterwave, so it is NEVER retried automatically (8.8)
//   cancelled          the run was rejected; the orders go back to "owed"
export const PAYOUT_STATUSES = ['awaiting_approval', 'processing', 'paid', 'failed', 'unknown', 'cancelled'];

const attemptSchema = new mongoose.Schema(
  {
    // Sent to Flutterwave as the transfer reference: the same attempt can never
    // create two transfers. ticsto-po-<payoutId>-<n>
    reference: { type: String, required: true },
    flutterwaveTransferId: String,
    status: { type: String, enum: ['sending', 'processing', 'successful', 'failed', 'refused', 'unknown'], required: true },
    by: { type: String, enum: ['run', 'auto_retry', 'admin_retry'], required: true },
    message: String,
    sentAt: { type: Date, default: Date.now },
    finishedAt: Date,
  },
  { _id: false }
);

const payoutSchema = new mongoose.Schema(
  {
    run: { type: mongoose.Schema.Types.ObjectId, ref: 'PayoutRun', required: true, index: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    orders: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Order' }],

    currency: currencyCode({ required: true }),
    // amountMinor = earningsMinor (the seller's own sales) + referralMinor
    // (referral credits), shown to the seller as separate lines (9.7)
    amountMinor: cents({ required: true, min: 1 }),
    earningsMinor: cents(),
    referralMinor: cents({ default: 0 }),
    referralCredits: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ReferralCredit' }],

    // Where it goes, as it was when the run was made (bank account number is
    // decrypted only when sending)
    bankCode: { type: String, required: true },
    bankName: String,
    accountName: String,
    accountLast4: String,

    status: { type: String, enum: PAYOUT_STATUSES, default: 'awaiting_approval' },
    attempts: [attemptSchema],
    // Flutterwave's transfer fee, paid by TICSTO (8.5)
    feeMinor: cents({ default: 0 }),
    paidAt: Date,
    failureReason: String,
    resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    resolutionNote: String,
  },
  { timestamps: true }
);

payoutSchema.index({ shop: 1, createdAt: -1 });
payoutSchema.index({ status: 1, updatedAt: 1 });
payoutSchema.index({ 'attempts.reference': 1 });
payoutSchema.index({ 'attempts.flutterwaveTransferId': 1 });

export const Payout = mongoose.model('Payout', payoutSchema);
