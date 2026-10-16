import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { login, logout, me, register, updateMe } from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { loginSchema, registerSchema, updateMeSchema } from '../validators/auth.schemas.js';

export function authRoutes({ rateLimitPerWindow = 20 } = {}) {
  const router = Router();

  // Slows down password guessing: attempts per IP per 15 minutes, shared by
  // register and login.
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: rateLimitPerWindow,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) =>
      res.status(429).json({ error: { message: 'Too many attempts. Please wait 15 minutes and try again.' } }),
  });

  router.post('/register', limiter, validateBody(registerSchema), register);
  router.post('/login', limiter, validateBody(loginSchema), login);
  router.post('/logout', logout);
  router.get('/me', requireAuth, me);
  router.patch('/me', requireAuth, validateBody(updateMeSchema), updateMe);

  return router;
}
