import { Order, Review, Shop } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';
import { logAdminAction } from './adminLog.js';

// Reviews (decision 9.5): one per product per completed order, within 90 days
// of completion; the buyer can edit theirs for 30 days. The seller can post
// one public reply, editable for 7 days. Admins can hide a review (with a
// reason), which removes it from the ratings.
const DAY_MS = 24 * 60 * 60 * 1000;
export const REVIEW_WINDOW_DAYS = 90;
export const REVIEW_EDIT_DAYS = 30;
export const REPLY_EDIT_DAYS = 7;

const within = (from, days, now) => from && now - new Date(from).getTime() <= days * DAY_MS;

// Whether the buyer can still write a review for this order.
export function reviewDeadline(order) {
  return order.status === 'completed' && order.completedAt ? new Date(order.completedAt.getTime() + REVIEW_WINDOW_DAYS * DAY_MS) : null;
}

export async function createReview(buyerId, { orderId, productId, rating, body }, now = Date.now()) {
  const order = await Order.findOne({ _id: orderId, buyer: buyerId });
  if (!order) throw new HttpError(404, 'Order not found.');
  if (order.status !== 'completed') throw new HttpError(409, 'You can review an order once it’s completed.');
  if (!within(order.completedAt, REVIEW_WINDOW_DAYS, now)) throw new HttpError(409, `Reviews can be written within ${REVIEW_WINDOW_DAYS} days of an order being completed.`);
  if (!order.items.some((i) => String(i.product) === String(productId))) throw new HttpError(404, 'That product isn’t in this order.');
  try {
    const review = await Review.create({ product: productId, shop: order.shop, buyer: buyerId, order: order._id, rating, body });
    return review;
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, 'You’ve already reviewed this product for this order. You can edit your review instead.');
    throw err;
  }
}

export async function editReview(reviewId, buyerId, { rating, body }, now = Date.now()) {
  const review = await Review.findOne({ _id: reviewId, buyer: buyerId });
  if (!review) throw new HttpError(404, 'Review not found.');
  if (review.status === 'hidden') throw new HttpError(409, 'This review was hidden by TICSTO and can’t be edited.');
  if (!within(review.createdAt, REVIEW_EDIT_DAYS, now)) throw new HttpError(409, `Reviews can be edited for ${REVIEW_EDIT_DAYS} days after they’re written.`);
  review.set({ rating, body, editedAt: new Date(now) });
  await review.save(); // recalculates the ratings
  return review;
}

export async function replyToReview(reviewId, sellerUserId, body, now = Date.now()) {
  const review = await Review.findById(reviewId);
  if (!review || !(await Shop.exists({ _id: review.shop, owner: sellerUserId }))) throw new HttpError(404, 'Review not found.');
  if (review.sellerReply?.at && !within(review.sellerReply.at, REPLY_EDIT_DAYS, now)) throw new HttpError(409, `Replies can be edited for ${REPLY_EDIT_DAYS} days after they’re posted.`);
  const update = review.sellerReply?.at ? { 'sellerReply.body': body, 'sellerReply.editedAt': new Date(now) } : { sellerReply: { body, at: new Date(now) } };
  return Review.findByIdAndUpdate(review._id, { $set: update }, { returnDocument: 'after' });
}

export async function setReviewHidden(reviewId, admin, hidden, reason) {
  const review = await Review.findOneAndUpdate(
    { _id: reviewId, status: hidden ? 'visible' : 'hidden' },
    hidden
      ? { $set: { status: 'hidden', hiddenAt: new Date(), hiddenBy: admin._id ?? admin, hiddenReason: reason } }
      : { $set: { status: 'visible' }, $unset: { hiddenAt: 1, hiddenBy: 1, hiddenReason: 1 } },
    { returnDocument: 'after' }
  );
  if (!review) throw new HttpError(409, hidden ? 'This review is already hidden.' : 'This review isn’t hidden.');
  await Review.recalcRatings(review.product, review.shop);
  await logAdminAction(admin, hidden ? 'review_hidden' : 'review_shown', 'review', review._id, { reason });
  return review;
}
