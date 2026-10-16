import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import healthRoutes from './routes/health.routes.js';
import { authRoutes } from './routes/auth.routes.js';
import { loadUser } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/errorHandler.js';

export function createApp({ authRateLimit } = {}) {
  const app = express();

  app.disable('x-powered-by');
  // credentials: the browser sends the session cookie to the API.
  app.use(cors({ origin: env.clientUrl, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(loadUser);

  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes({ rateLimitPerWindow: authRateLimit }));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
