import { Shop, User } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';
import { SESSION_COOKIE, verifySession } from '../utils/token.js';

// Sets req.user when the session cookie is valid, the account is active, and
// the token's session version is current (a password reset raises it).
export async function loadUser(req, _res, next) {
  const session = verifySession(req.cookies?.[SESSION_COOKIE]);
  if (session) {
    const user = await User.findById(session.userId).catch(() => null);
    if (user?.isActive && (user.sessionVersion ?? 0) === session.sessionVersion) req.user = user;
  }
  next();
}

export function requireAuth(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please sign in to continue.'));
  next();
}

export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(new HttpError(401, 'Please sign in to continue.'));
    if (!roles.includes(req.user.role)) {
      return next(new HttpError(403, 'You don’t have permission to do that.'));
    }
    next();
  };
}

// For seller routes: the user must own an approved shop. Sets req.shop.
export async function requireApprovedShop(req, res, next) {
  return checkShop(req, res, next, ['approved']);
}

// Seller routes that stay open while the shop is suspended (decision 9.2):
// seeing and shipping orders already paid, and seeing payouts.
export async function requireApprovedOrSuspendedShop(req, res, next) {
  return checkShop(req, res, next, ['approved', 'suspended']);
}

async function checkShop(req, _res, next, allowed) {
  if (!req.user) return next(new HttpError(401, 'Please sign in to continue.'));
  const shop = await Shop.findOne({ owner: req.user.id });
  if (!shop || !allowed.includes(shop.status)) {
    return next(new HttpError(403, shop?.status === 'suspended' ? 'Your shop is suspended. Please contact TICSTO support.' : 'You need an approved shop to do that.'));
  }
  req.shop = shop;
  next();
}
