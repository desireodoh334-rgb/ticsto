import mongoose from 'mongoose';
import { cents } from './shared.js';

export const DISPUTE_REASONS = ['not_received', 'not_as_described', 'damaged', 'other'];
export const DISPUTE_STATUSES = ['open', 'under_review', 'resolved', 'closed'];
export const DISPUTE_OUTCOMES = ['refund_full', 'refund_partial', 'release_to_seller'];

const OPEN_STATUSES = ['open', 'under_review'];

export const DISPUTE_ROLES = ['buyer', 'seller', 'admin'];
export const MAX_EVIDENCE_PER_PERSON = 5;

// Photos or PDFs, stored privately and encrypted like seller ID documents
// (services/privateStorage.js). Only the buyer, the seller and admins can
// open them, through the dispute's evidence endpoint (decision 9.3).
const evidenceSchema = new mongoose.Schema(
  {
    storageKey: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    sha256: { type: String, required: true },
    caption: { type: String, trim: true, maxlength: 200 },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: DISPUTE_ROLES, required: true },
    at: { type: Date, default: Date.now },
  },
  { _id: true }
);

const messageSchema = new mongoose.Schema(
  {
    author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    role: { type: String, enum: DISPUTE_ROLES, required: true },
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
    // The seller has 3 days to respond; an admin can decide at any time (9.3).
    sellerRespondBy: Date,
    sellerRespondedAt: Date,
    // Kept in sync with status; backs the "one open dispute per order" index
    isOpen: { type: Boolean, default: true },

    // The admin's decision, in the order's charge currency (minor units)
    resolution: {
      outcome: { type: String, enum: DISPUTE_OUTCOMES },
      refundMinor: cents(),
      currency: String,
      resolvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      reason: String,
      at: Date,
      requestId: String, // the admin page's submit, so a repeat returns this decision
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
