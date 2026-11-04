import mongoose from 'mongoose';
import { cents, currencyCode } from './shared.js';

// Money owed back to a buyer. Refunds are made by hand in the Flutterwave
// dashboard (decision 6.6): an admin records the decision first ("owed"), then
// marks it "sent" with Flutterwave's reference (decision 9.3).
//
//   kind dispute          a dispute decided as a full or partial refund
//   kind sold_out         paid after the stock sold out (refund_needed flag)
//   kind unmatched        money received but not part of a paid order (paid
//                         twice, or the wrong amount or currency)
//   kind after_completion an order already completed, e.g. a chargeback (9.4)
export const REFUND_KINDS = ['dispute', 'sold_out', 'unmatched', 'after_completion'];
export const REFUND_STATUSES = ['owed', 'sent'];

const refundSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    dispute: { type: mongoose.Schema.Types.ObjectId, ref: 'Dispute' },
    flag: { type: mongoose.Schema.Types.ObjectId }, // the order flag it settles
    kind: { type: String, enum: REFUND_KINDS, required: true },
    currency: currencyCode({ required: true }),
    amountMinor: cents({ required: true, min: 1 }),
    status: { type: String, enum: REFUND_STATUSES, default: 'owed' },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    sentBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    sentAt: Date,
    flutterwaveRef: { type: String, trim: true, maxlength: 100 },
    sentNote: { type: String, trim: true, maxlength: 1000 },
  },
  { timestamps: true }
);

refundSchema.index({ status: 1, createdAt: 1 });

export const Refund = mongoose.model('Refund', refundSchema);
