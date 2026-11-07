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
    // The admin page's submit: a repeat of the same request returns this refund
    requestId: { type: String, maxlength: 100 },
    sentRequestId: { type: String, maxlength: 100 },
  },
  { timestamps: true }
);

refundSchema.index({ status: 1, createdAt: 1 });
// The same event can't be refunded twice: one refund per dispute and per order
// flag, and one per admin request.
refundSchema.index({ dispute: 1 }, { unique: true, partialFilterExpression: { dispute: { $type: 'objectId' } }, name: 'one_refund_per_dispute' });
refundSchema.index({ order: 1, flag: 1 }, { unique: true, partialFilterExpression: { flag: { $type: 'objectId' } }, name: 'one_refund_per_flag' });
refundSchema.index({ order: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } }, name: 'one_refund_per_request' });

export const Refund = mongoose.model('Refund', refundSchema);
