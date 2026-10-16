import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const SESSION_COOKIE = 'ticsto_session';
const ALGORITHM = 'HS256';

// The token only identifies the user. Role and active status are read from the
// database on every request, so changes apply immediately.
export function signSession(userId) {
  const token = jwt.sign({}, env.jwtSecret, {
    algorithm: ALGORITHM,
    subject: String(userId),
    expiresIn: env.jwtExpiresIn,
  });
  const { exp } = jwt.decode(token);
  return { token, expiresAt: new Date(exp * 1000) };
}

// Returns the user id, or null if the token is missing, invalid or expired.
export function verifySession(token) {
  if (!token) return null;
  try {
    return jwt.verify(token, env.jwtSecret, { algorithms: [ALGORITHM] }).sub ?? null;
  } catch {
    return null;
  }
}

export function sessionCookieOptions(expiresAt) {
  return {
    httpOnly: true, // page scripts can't read it
    secure: env.isProduction, // HTTPS only in production
    sameSite: 'lax', // not sent on cross-site POSTs
    path: '/',
    ...(expiresAt && { expires: expiresAt }),
  };
}
