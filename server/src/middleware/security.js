import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

// Security headers on every response (no extra dependency). Routes that send
// HTML (the blog) set their own Content-Security-Policy, which replaces the
// strict default below.
export function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-site',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...(env.isProduction && { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' }),
  });
  next();
}

const tooMany = (message) => (_req, res) => res.status(429).json({ error: { message } });

// A rate limiter with TICSTO's JSON answer. `key` picks what is counted
// (default: the client IP, which needs TRUST_PROXY behind a proxy).
export function limiter({ windowMs, limit, message, key, skipSuccessfulRequests = false, skip }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests,
    ...(key && { keyGenerator: key }),
    ...(skip && { skip }),
    handler: tooMany(message),
  });
}

// Every API request, per IP: a ceiling against scraping and floods. The
// Flutterwave webhook and the health check aren't counted.
export function globalLimiter(limit = 1000) {
  return limiter({
    windowMs: 15 * 60 * 1000,
    limit,
    message: 'Too many requests. Please wait a few minutes and try again.',
    skip: (req) => req.path === '/payments/flutterwave/webhook' || req.path.startsWith('/health'),
  });
}
