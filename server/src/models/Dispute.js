import mongoose from 'mongoose';
import { cents } from './shared.js';

export const DISPUTE_REASONS = ['not_received', 'not_as_described', 'damaged', 'other'];
export const DISPUTE_STATUSES = ['open', 'under_review', 'resolved', 'closed'];
export const DISPUTE_OUTCOMES = ['refund_full', 'refund_partial', 'release_to_seller'];

const OPEN_STATUSES = ['open', 'under_review'];

const evidenceSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    caption: String,
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const messageSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

// Opening a dispute freezes the order's escrow (handled in the escrow service).
const disputeSchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },

    reason: { type: String, enum: DISPUTE_REASONS, required: true },
    description: { type: String, required: true, trim: true, maxlength: 2000 },
    evidence: [evidenceSchema],
    messages: [messageSchema],

    status: { type: String, enum: DISPUTE_STATUSES, default: 'open' },
    // Kept in sync with status; backs the "one open dispute per order" index
    isOpen: { type: Boolean, default: true },

    resolution: {
      outcome: { type: String, enum: DISPUTE_OUTCOMES },
      refundCents: cents(),
      resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      note: String,
      at: Date,
    },
  },
  { timestamps: true }
);

disputeSchema.pre('validate', function () {
  this.isOpen = OPEN_STATUSES.includes(this.status);
});

disputeSchema.index({ order: 1 }, { unique: true, partialFilterExpression: { isOpen: true } });
disputeSchema.index({ status: 1, createdAt: 1 });
disputeSchema.index({ shop: 1, createdAt: -1 });
disputeSchema.index({ buyer: 1, createdAt: -1 });

export const Dispute = mongoose.model('Dispute', disputeSchema);
