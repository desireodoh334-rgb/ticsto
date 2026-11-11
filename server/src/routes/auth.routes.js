import { Router } from 'express';
import { login, logout, me, register, sendVerification, updateMe, verifyEmail } from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { limiter } from '../middleware/security.js';
import { validateBody } from '../middleware/validate.js';
import { loginSchema, registerSchema, updateMeSchema } from '../validators/auth.schemas.js';

// Rate limits (per IP unless noted; TRUST_PROXY gives the real IP behind a proxy):
//   login            10 per 15 minutes, and 5 failed sign-ins per account per
//                    15 minutes (wherever they come from) before a pause
//   register         10 per hour
//   verify-email     10 per 15 minutes (opening links)
//   resend link      3 per hour per account
// `rateLimitPerWindow` (tests) replaces the per-IP numbers.
export function authRoutes({ rateLimitPerWindow, verifyEmailRateLimit = 3, loginFailuresPerAccount = 5 } = {}) {
  const router = Router();
  const MIN15 = 15 * 60 * 1000;
  const HOUR = 60 * 60 * 1000;
  const wait15 = 'Too many attempts. Please wait 15 minutes and try again.';

  const loginLimiter = limiter({ windowMs: MIN15, limit: rateLimitPerWindow ?? 10, message: wait15 });
  // Slows down guessing one account's password from many IPs: only failed
  // sign-ins count; a correct password doesn't add to it.
  const accountLimiter = limiter({
    windowMs: MIN15,
    limit: loginFailuresPerAccount,
    skipSuccessfulRequests: true,
    key: (req) => `login:${String(req.body?.email ?? '').trim().toLowerCase().slice(0, 254)}`,
    message: 'Too many failed sign-ins for this account. Please wait 15 minutes and try again.',
  });
  const registerLimiter = limiter({ windowMs: rateLimitPerWindow ? MIN15 : HOUR, limit: rateLimitPerWindow ?? 10, message: 'Too many sign-ups from here. Please try again later.' });
  const verifyLimiter = limiter({ windowMs: MIN15, limit: rateLimitPerWindow ?? 10, message: wait15 });
  // Verification emails: a few per account per hour, so the form can't be
  // used to flood someone's inbox.
  const sendLimiter = limiter({
    windowMs: HOUR,
    limit: verifyEmailRateLimit,
    key: (req) => `user:${req.user.id}`,
    message: 'We’ve sent several emails already. Please check your inbox (and spam folder), or try again in an hour.',
  });

  router.post('/register', registerLimiter, validateBody(registerSchema), register);
  // No body validation here: the service checks the token and answers with a
  // specific message (invalid, expired, already used), never a generic one.
  router.post('/verify-email', verifyLimiter, verifyEmail);
  router.post('/verify-email/send', requireAuth, sendLimiter, sendVerification);
  router.post('/login', loginLimiter, accountLimiter, validateBody(loginSchema), login);
  router.post('/logout', logout);
  router.get('/me', requireAuth, me);
  router.patch('/me', requireAuth, validateBody(updateMeSchema), updateMe);

  return router;
}
