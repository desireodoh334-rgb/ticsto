import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import {
  cancelCheckout,
  checkoutConfig,
  createCheckout,
  flutterwaveWebhook,
  getCheckout,
  myOrders,
  payCheckout,
  quote,
  verifyCheckout,
} from '../controllers/checkout.controller.js';
import { confirmOrderDelivery, reportProblem } from '../controllers/order.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { checkoutSchema, disputeSchema, quoteSchema, verifySchema } from '../validators/checkout.schemas.js';

export function checkoutRoutes({ checkoutRateLimit = 20 } = {}) {
  const router = Router();

  // Each checkout holds stock, so limit how often one person can start one.
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: checkoutRateLimit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: { message: 'Too many checkout attempts. Please wait a few minutes and try again.' } }),
  });

  router.get('/config', checkoutConfig);
  router.post('/cart/quote', validateBody(quoteSchema), quote);
  router.post('/checkout', requireAuth, limiter, validateBody(checkoutSchema), createCheckout);
  router.get('/checkout/:checkoutId', requireAuth, getCheckout);
  router.post('/checkout/:checkoutId/cancel', requireAuth, cancelCheckout);
  router.post('/checkout/:checkoutId/pay', requireAuth, limiter, payCheckout);
  router.post('/checkout/:checkoutId/verify', requireAuth, validateBody(verifySchema), verifyCheckout);
  router.post('/payments/flutterwave/webhook', flutterwaveWebhook);
  router.get('/orders/mine', requireAuth, myOrders);
  router.post('/orders/:id/confirm-delivery', requireAuth, confirmOrderDelivery);
  router.post('/orders/:id/dispute', requireAuth, validateBody(disputeSchema), reportProblem);

  return router;
}
