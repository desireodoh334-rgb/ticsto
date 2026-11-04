import mongoose from 'mongoose';

export const REVIEW_STATUSES = ['visible', 'hidden'];

// Only allowed for completed orders (checked in the review service).
const reviewSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop', required: true },
    buyer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true },

    rating: { type: Number, required: true, min: 1, max: 5, validate: Number.isInteger },
    body: { type: String, trim: true, maxlength: 2000 },

    status: { type: String, enum: REVIEW_STATUSES, default: 'visible' },
    editedAt: Date,
    // Admins hide a review with a reason (decision 9.5); only admins see the reason.
    hiddenAt: Date,
    hiddenBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    hiddenReason: { type: String, trim: true, maxlength: 1000 },
    // One public reply from the seller, editable for 7 days after it's first posted
    sellerReply: {
      body: { type: String, trim: true, maxlength: 1000 },
      at: Date,
      editedAt: Date,
    },
  },
  { timestamps: true }
);

reviewSchema.index({ buyer: 1, product: 1, order: 1 }, { unique: true });
reviewSchema.index({ product: 1, status: 1, createdAt: -1 });
reviewSchema.index({ shop: 1, status: 1 });

async function aggregateRating(model, match) {
  const [result] = await model.aggregate([
    { $match: { ...match, status: 'visible' } },
    { $group: { _id: null, avg: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  return {
    ratingAvg: result ? Math.round(result.avg * 10) / 10 : 0,
    ratingCount: result ? result.count : 0,
  };
}

// Recompute the product's and shop's rating from visible reviews.
// Called after save; the review service should also call it after hiding/editing a review.
reviewSchema.statics.recalcRatings = async function (productId, shopId) {
  const [productRating, shopRating] = await Promise.all([
    aggregateRating(this, { product: productId }),
    aggregateRating(this, { shop: shopId }),
  ]);
  await Promise.all([
    mongoose.model('Product').updateOne({ _id: productId }, productRating),
    mongoose.model('Shop').updateOne({ _id: shopId }, shopRating),
  ]);
};

reviewSchema.post('save', async function () {
  await this.constructor.recalcRatings(this.product, this.shop);
});

export const Review = mongoose.model('Review', reviewSchema);
