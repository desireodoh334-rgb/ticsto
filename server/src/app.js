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
import { loadUser } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

export function createApp({ authRateLimit, applyRateLimit, checkoutRateLimit, imageStore = cloudinaryStore, flutterwave = flutterwaveClient, payoutsEnabled = env.payoutsEnabled } = {}) {
  const app = express();
  app.locals.imageStore = imageStore;
  app.locals.flutterwave = flutterwave;
  app.locals.payoutsEnabled = payoutsEnabled; // seller payouts (step 8): nothing is sent unless true

  app.disable('x-powered-by');
  // credentials: the browser sends the session cookie to the API.
  app.use(cors({ origin: env.clientUrl, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(loadUser);

  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes({ rateLimitPerWindow: authRateLimit }));
  app.use('/api/shops', shopRoutes({ applyRateLimit }));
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
