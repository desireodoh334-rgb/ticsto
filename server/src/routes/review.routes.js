import { Router } from 'express';
import { adminReviews, hideReview, orderReviews, postReply, postReview, productReviews, putReview, sellerReviews, shopReviews, showReview } from '../controllers/review.controller.js';
import { requireApprovedOrSuspendedShop, requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { reasonSchema } from '../validators/admin.schemas.js';
import { createReviewSchema, editReviewSchema, replySchema } from '../validators/review.schemas.js';

export function reviewRoutes() {
  const router = Router();
  const seller = [requireRole('seller'), requireApprovedOrSuspendedShop];
  const admin = requireRole('admin');

  router.get('/products/:id/reviews', productReviews);
  router.get('/shops/:slug/reviews', shopReviews);

  router.get('/orders/:id/reviews', requireAuth, orderReviews);
  router.post('/orders/:id/reviews', requireAuth, validateBody(createReviewSchema), postReview);
  router.put('/reviews/:id', requireAuth, validateBody(editReviewSchema), putReview);

  router.get('/seller/reviews', ...seller, sellerReviews);
  router.put('/seller/reviews/:id/reply', ...seller, validateBody(replySchema), postReply);

  router.get('/admin/reviews', admin, adminReviews);
  router.post('/admin/reviews/:id/hide', admin, validateBody(reasonSchema), hideReview);
  router.post('/admin/reviews/:id/show', admin, validateBody(reasonSchema), showReview);

  return router;
}
