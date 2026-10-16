import { Shop, User } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';
import { SESSION_COOKIE, verifySession } from '../utils/token.js';

// Sets req.user when the session cookie is valid and the account is active.
export async function loadUser(req, _res, next) {
  const userId = verifySession(req.cookies?.[SESSION_COOKIE]);
  if (userId) {
    const user = await User.findById(userId).catch(() => null);
    if (user?.isActive) req.user = user;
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
export async function requireApprovedShop(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Please sign in to continue.'));
  const shop = await Shop.findOne({ owner: req.user.id });
  if (!shop || shop.status !== 'approved') {
    return next(new HttpError(403, shop?.status === 'suspended' ? 'Your shop is suspended. Please contact TICSTO support.' : 'You need an approved shop to do that.'));
  }
  req.shop = shop;
  next();
}
