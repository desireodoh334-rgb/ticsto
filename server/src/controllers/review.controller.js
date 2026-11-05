import mongoose from 'mongoose';
import { Order, Product, Review, Shop } from '../models/index.js';
import { createReview, editReview, REPLY_EDIT_DAYS, REVIEW_EDIT_DAYS, reviewDeadline, replyToReview, setReviewHidden } from '../services/reviews.js';
import { HttpError } from '../utils/HttpError.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const validId = (id, what) => {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, `${what} not found.`);
  return id;
};

// "Adaeze Okafor" -> "Adaeze O." (reviews never show full names or emails)
export function reviewerName(name) {
  const [first = 'A buyer', last] = String(name ?? '').trim().split(/\s+/);
  return last ? `${first} ${last[0].toUpperCase()}.` : first;
}

function publicReview(r) {
  return {
    id: r.id,
    rating: r.rating,
    body: r.body ?? '',
    reviewer: reviewerName(r.buyer?.name),
    product: r.product?.title ? { id: r.product.id, title: r.product.title } : undefined,
    createdAt: r.createdAt,
    edited: Boolean(r.editedAt),
    sellerReply: r.sellerReply?.body ? { body: r.sellerReply.body, at: r.sellerReply.at, edited: Boolean(r.sellerReply.editedAt) } : null,
  };
}

const PAGE = 20;
async function visibleReviews(filter, page) {
  const p = Math.max(1, Math.min(500, Number.parseInt(page, 10) || 1));
  const [rows, total] = await Promise.all([
    Review.find({ ...filter, status: 'visible' }).sort({ createdAt: -1 }).skip((p - 1) * PAGE).limit(PAGE).populate('buyer', 'name').populate('product', 'title'),
    Review.countDocuments({ ...filter, status: 'visible' }),
  ]);
  return { reviews: rows.map(publicReview), page: p, pageSize: PAGE, total };
}

// ---- Public ----

export async function productReviews(req, res) {
  const product = await Product.findOne({ _id: validId(req.params.id, 'Product'), status: 'approved' }, { ratingAvg: 1, ratingCount: 1 });
  if (!product) throw new HttpError(404, 'We couldn’t find that product.');
  res.json({ ratingAvg: product.ratingAvg, ratingCount: product.ratingCount, ...(await visibleReviews({ product: product._id }, req.query.page)) });
}

export async function shopReviews(req, res) {
  const shop = await Shop.findOne({ slug: String(req.params.slug).toLowerCase(), status: 'approved' }, { ratingAvg: 1, ratingCount: 1 });
  if (!shop) throw new HttpError(404, 'We couldn’t find that shop.');
  res.json({ ratingAvg: shop.ratingAvg, ratingCount: shop.ratingCount, ...(await visibleReviews({ shop: shop._id }, req.query.page)) });
}

// ---- Buyer ----

// Each product in one of the buyer's orders: their review, and what they can do.
export async function orderReviews(req, res) {
  const order = await Order.findOne({ _id: validId(req.params.id, 'Order'), buyer: req.user._id });
  if (!order) throw new HttpError(404, 'Order not found.');
  const reviews = await Review.find({ order: order._id, buyer: req.user._id });
  const deadline = reviewDeadline(order);
  const now = Date.now();
  res.json({
    canReviewUntil: deadline && deadline.getTime() > now ? deadline : null,
    items: order.items.map((i) => {
      const r = reviews.find((x) => String(x.product) === String(i.product));
      return {
        productId: i.product,
        title: i.title,
        review: r
          ? {
              id: r.id,
              rating: r.rating,
              body: r.body ?? '',
              hidden: r.status === 'hidden',
              canEditUntil: r.status === 'visible' && now - r.createdAt.getTime() <= REVIEW_EDIT_DAYS * DAY_MS ? new Date(r.createdAt.getTime() + REVIEW_EDIT_DAYS * DAY_MS) : null,
              sellerReply: r.sellerReply?.body ? { body: r.sellerReply.body, at: r.sellerReply.at } : null,
            }
          : null,
      };
    }),
  });
}

export async function postReview(req, res) {
  const review = await createReview(req.user._id, { orderId: validId(req.params.id, 'Order'), ...req.body });
  res.status(201).json({ review: { id: review.id, rating: review.rating, body: review.body ?? '' } });
}

export async function putReview(req, res) {
  const review = await editReview(validId(req.params.id, 'Review'), req.user._id, req.body);
  res.json({ review: { id: review.id, rating: review.rating, body: review.body ?? '' } });
}

// ---- Seller ----

export async function sellerReviews(req, res) {
  const rows = await Review.find({ shop: req.shop._id }).sort({ createdAt: -1 }).limit(200).populate('buyer', 'name').populate('product', 'title');
  const now = Date.now();
  res.json({
    ratingAvg: req.shop.ratingAvg,
    ratingCount: req.shop.ratingCount,
    reviews: rows.map((r) => ({
      ...publicReview(r),
      hidden: r.status === 'hidden',
      canReply: !r.sellerReply?.at || now - r.sellerReply.at.getTime() <= REPLY_EDIT_DAYS * DAY_MS,
    })),
  });
}

export async function postReply(req, res) {
  const review = await replyToReview(validId(req.params.id, 'Review'), req.user._id, req.body.body);
  res.json({ reply: { body: review.sellerReply.body, at: review.sellerReply.at } });
}

// ---- Admin ----

export async function adminReviews(req, res) {
  const filter = req.query.status === 'hidden' ? { status: 'hidden' } : req.query.status === 'visible' ? { status: 'visible' } : {};
  if (req.query.maxRating && Number(req.query.maxRating) >= 1) filter.rating = { $lte: Number(req.query.maxRating) };
  const rows = await Review.find(filter).sort({ createdAt: -1 }).limit(200).populate('buyer', 'name email').populate('product', 'title').populate('shop', 'name');
  res.json({
    reviews: rows.map((r) => ({
      ...publicReview(r),
      status: r.status,
      hiddenReason: r.hiddenReason,
      buyer: r.buyer && { name: r.buyer.name, email: r.buyer.email },
      shop: r.shop && { id: r.shop.id, name: r.shop.name },
    })),
  });
}

export async function hideReview(req, res) {
  const review = await setReviewHidden(validId(req.params.id, 'Review'), req.user, true, req.body.reason);
  res.json({ review: { id: review.id, status: review.status } });
}

export async function showReview(req, res) {
  const review = await setReviewHidden(validId(req.params.id, 'Review'), req.user, false, req.body.reason);
  res.json({ review: { id: review.id, status: review.status } });
}
