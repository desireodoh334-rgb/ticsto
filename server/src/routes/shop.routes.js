import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { getMeta, getMyShop, getPublicShopBySlug, sendMyPhoneCode, submitApplication, updateShipping, verifyMyPhone } from '../controllers/shop.controller.js';
import { requireApprovedShop, requireAuth, requireRole } from '../middleware/auth.js';
import { uploadFiles } from '../middleware/upload.js';
import { validateBody } from '../middleware/validate.js';
import { limiter } from '../middleware/security.js';
import { Shop } from '../models/index.js';
import { applicationSchema, phoneCodeSchema, shippingSchema } from '../validators/shop.schemas.js';

// A first application must include the ID photo; a resubmission may keep the old one.
async function missingIdPhoto(req) {
  if (req.files?.governmentId?.[0]) return {};
  const resubmitting = await Shop.exists({ owner: req.user.id, status: 'rejected' });
  return resubmitting ? {} : { governmentId: 'Upload a photo of your government ID.' };
}

export function shopRoutes({ applyRateLimit = 10, phoneCodeRateLimit = 5 } = {}) {
  const router = Router();

  const applyLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: applyRateLimit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({ error: { message: 'Too many submissions. Please wait an hour and try again.' } }),
  });

  router.get('/meta', getMeta);
  router.get('/mine', requireAuth, getMyShop);
  router.post(
    '/application',
    requireAuth,
    applyLimiter,
    uploadFiles([
      { name: 'governmentId', maxCount: 1 },
      { name: 'businessRegistration', maxCount: 1 },
    ]),
    validateBody(applicationSchema, missingIdPhoto),
    submitApplication
  );
  // SMS codes: a few per account per hour (PHONE_VERIFICATION=on only).
  const codeLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: phoneCodeRateLimit,
    keyGenerator: (req) => `user:${req.user.id}`,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: { message: 'We’ve sent several codes already. Please try again in an hour.' } }),
  });
  router.post('/mine/phone/send-code', requireAuth, codeLimiter, sendMyPhoneCode);
  // Entering codes: each code allows 5 tries; this caps tries across codes too.
  const verifyCodeLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: Math.max(10, phoneCodeRateLimit * 2), key: (req) => `user:${req.user.id}`, message: 'Too many tries. Please wait 15 minutes.' });
  router.post('/mine/phone/verify', requireAuth, verifyCodeLimiter, validateBody(phoneCodeSchema), verifyMyPhone);
  router.patch('/mine/shipping', requireRole('seller'), requireApprovedShop, validateBody(shippingSchema), updateShipping);
  router.get('/:slug', getPublicShopBySlug);

  return router;
}
