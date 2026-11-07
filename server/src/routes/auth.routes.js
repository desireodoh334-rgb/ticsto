import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { login, logout, me, register, sendVerification, updateMe, verifyEmail } from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { loginSchema, registerSchema, updateMeSchema } from '../validators/auth.schemas.js';

export function authRoutes({ rateLimitPerWindow = 20, verifyEmailRateLimit = 3 } = {}) {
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

  // Verification emails: a few per account per hour, so the form can't be
  // used to flood someone's inbox.
  const sendLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    limit: verifyEmailRateLimit,
    keyGenerator: (req) => `user:${req.user.id}`,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ error: { message: 'We’ve sent several emails already. Please check your inbox (and spam folder), or try again in an hour.' } }),
  });

  router.post('/register', limiter, validateBody(registerSchema), register);
  // No body validation here: the service checks the token and answers with a
  // specific message (invalid, expired, already used), never a generic one.
  router.post('/verify-email', limiter, verifyEmail);
  router.post('/verify-email/send', requireAuth, sendLimiter, sendVerification);
  router.post('/login', limiter, validateBody(loginSchema), login);
  router.post('/logout', logout);
  router.get('/me', requireAuth, me);
  router.patch('/me', requireAuth, validateBody(updateMeSchema), updateMe);

  return router;
}
