import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const SESSION_COOKIE = 'ticsto_session';
const ALGORITHM = 'HS256';

// The token only identifies the user and their session version. Role, active
// status and the current session version are read from the database on every
// request, so changes apply immediately.
export function signSession(userId, sessionVersion = 0) {
  const token = jwt.sign({ sv: sessionVersion }, env.jwtSecret, {
    algorithm: ALGORITHM,
    subject: String(userId),
    expiresIn: env.jwtExpiresIn,
  });
  const { exp } = jwt.decode(token);
  return { token, expiresAt: new Date(exp * 1000) };
}

// Returns { userId, sessionVersion }, or null if the token is missing, invalid
// or expired. Tokens from before session versions existed count as version 0.
export function verifySession(token) {
  if (!token) return null;
  try {
    const payload = jwt.verify(token, env.jwtSecret, { algorithms: [ALGORITHM] });
    return payload.sub ? { userId: payload.sub, sessionVersion: payload.sv ?? 0 } : null;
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
