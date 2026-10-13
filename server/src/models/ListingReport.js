import mongoose from 'mongoose';

export const REPORT_REASONS = ['counterfeit', 'prohibited_item', 'misleading', 'offensive', 'scam', 'other'];
export const REPORT_STATUSES = ['open', 'reviewing', 'action_taken', 'dismissed'];

// A user flags a product listing for admin review.
const listingReportSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    reporter: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },

    reason: { type: String, enum: REPORT_REASONS, required: true },
    details: { type: String, trim: true, maxlength: 2000 },

    status: { type: String, enum: REPORT_STATUSES, default: 'open' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
    adminNote: { type: String, trim: true },
  },
  { timestamps: true }
);

listingReportSchema.index({ status: 1, createdAt: 1 }); // admin queue
listingReportSchema.index({ product: 1, status: 1 });
listingReportSchema.index({ reporter: 1, product: 1 });

export const ListingReport = mongoose.model('ListingReport', listingReportSchema);
