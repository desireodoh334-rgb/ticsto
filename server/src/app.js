import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import healthRoutes from './routes/health.routes.js';
import { authRoutes } from './routes/auth.routes.js';
import { shopRoutes } from './routes/shop.routes.js';
import adminRoutes from './routes/admin.routes.js';
import productRoutes from './routes/product.routes.js';
import sellerProductRoutes from './routes/sellerProduct.routes.js';
import sellerOrderRoutes from './routes/sellerOrder.routes.js';
import { cloudinaryStore } from './services/imageStore.js';
import { checkoutRoutes } from './routes/checkout.routes.js';
import { payoutRoutes } from './routes/payout.routes.js';
import { disputeRoutes } from './routes/dispute.routes.js';
import { reviewRoutes } from './routes/review.routes.js';
import { listingReportRoutes } from './routes/listingReport.routes.js';
import { blogRoutes } from './blog/routes.js';
import { flutterwaveClient } from './services/flutterwave.js';
import { createMailer } from './services/mailer/index.js';
import { createSms } from './services/sms/index.js';
import { loadUser } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';
import { globalLimiter, securityHeaders } from './middleware/security.js';

export function createApp({
  authRateLimit,
  applyRateLimit,
  checkoutRateLimit,
  verifyEmailRateLimit,
  phoneCodeRateLimit,
  globalRateLimit,
  loginFailuresPerAccount,
  trustProxy = env.trustProxy,
  imageStore = cloudinaryStore,
  flutterwave = flutterwaveClient,
  payoutsEnabled = env.payoutsEnabled,
  mailer = createMailer(),
  sms = createSms(),
  phoneVerification = env.phoneVerification,
} = {}) {
  const app = express();
  app.locals.imageStore = imageStore;
  app.locals.flutterwave = flutterwave;
  app.locals.payoutsEnabled = payoutsEnabled; // seller payouts (step 8): nothing is sent unless true
  app.locals.mailer = mailer; // services/mailer
  app.locals.sms = sms; // services/sms
  app.locals.phoneVerification = phoneVerification; // PHONE_VERIFICATION=on: SMS code needed before a shop goes live

  app.disable('x-powered-by');
  // The client's real IP behind a proxy (TRUST_PROXY), for rate limits.
  app.set('trust proxy', trustProxy);
  app.use(securityHeaders);
  // credentials: the browser sends the session cookie to the API.
  app.use(cors({ origin: env.clientUrl, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(loadUser);
  app.use('/api', globalLimiter(globalRateLimit));

  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes({ rateLimitPerWindow: authRateLimit, verifyEmailRateLimit, loginFailuresPerAccount }));
  app.use('/api/shops', shopRoutes({ applyRateLimit, phoneCodeRateLimit }));
  app.use('/api/products', productRoutes);
  app.use('/api/seller/products', sellerProductRoutes);
  app.use('/api/seller/orders', sellerOrderRoutes);
  app.use('/api', checkoutRoutes({ checkoutRateLimit }));
  app.use('/api', payoutRoutes());
  app.use('/api', disputeRoutes());
  app.use('/api', reviewRoutes());
  app.use('/api', listingReportRoutes());
  app.use(blogRoutes());
  app.use('/api/admin', adminRoutes);

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
