import mongoose from 'mongoose';
import { cents, imageSchema } from './shared.js';

export const PRODUCT_STATUSES = ['draft', 'pending', 'approved', 'rejected', 'archived'];

const productSchema = new mongoose.Schema(
  {
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    category: { type: mongoose.Schema.Types.ObjectId, ref: 'Category', required: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    slug: { type: String, required: true, lowercase: true, trim: true },
    description: { type: String, trim: true, maxlength: 5000 },
    images: [imageSchema],
    priceUsdCents: cents({ required: true }),
    stock: { type: Number, min: 0, default: 0, validate: Number.isInteger },
    sku: { type: String, trim: true },

    // Products go through the admin approval queue before buyers can see them.
    status: { type: String, enum: PRODUCT_STATUSES, default: 'draft' },
    submittedAt: Date,
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
    rejectionReason: { type: String, trim: true },

    ratingAvg: { type: Number, min: 0, max: 5, default: 0 },
    ratingCount: { type: Number, min: 0, default: 0 },
  },
  { timestamps: true }
);

productSchema.index({ shop: 1, slug: 1 }, { unique: true });
productSchema.index({ shop: 1, status: 1 });
productSchema.index({ status: 1, category: 1, priceUsdCents: 1 });
productSchema.index({ status: 1, submittedAt: 1 }); // admin approval queue
productSchema.index({ title: 'text', description: 'text' }, { weights: { title: 5, description: 1 } });

export const Product = mongoose.model('Product', productSchema);
