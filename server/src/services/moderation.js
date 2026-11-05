import { Shop, User } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';
import { logAdminAction } from './adminLog.js';

// Suspending shops and banning accounts (decision 9.2). Every action needs a
// reason and is written to the admin action log.
//
// A suspended shop's products disappear from the site and it can't take new
// orders (public pages and the cart only use approved shops). Money already
// owed stays owed and payouts stop (8.7). The seller can still see and ship
// orders that were already paid.

export async function suspendShop(shopId, admin, reason) {
  const shop = await Shop.findOneAndUpdate(
    { _id: shopId, status: 'approved' },
    { status: 'suspended', suspendedAt: new Date(), suspendReason: reason },
    { returnDocument: 'after' }
  );
  if (!shop) throw new HttpError(409, 'Only an approved shop can be suspended.');
  await logAdminAction(admin, 'shop_suspended', 'shop', shop._id, { reason });
  return shop;
}

export async function reinstateShop(shopId, admin, reason) {
  const shop = await Shop.findById(shopId);
  if (!shop || shop.status !== 'suspended') throw new HttpError(409, 'Only a suspended shop can be reinstated.');
  const owner = await User.findById(shop.owner);
  if (owner && !owner.isActive) throw new HttpError(409, 'The shop owner’s account is banned. Unban the account first.');
  const updated = await Shop.findOneAndUpdate(
    { _id: shopId, status: 'suspended' },
    { status: 'approved', $unset: { suspendedAt: 1, suspendReason: 1 } },
    { returnDocument: 'after' }
  );
  if (!updated) throw new HttpError(409, 'Only a suspended shop can be reinstated.');
  await logAdminAction(admin, 'shop_reinstated', 'shop', shop._id, { reason });
  return updated;
}

// A banned account can't sign in and is signed out everywhere. Its shop is
// suspended (or, if still waiting for review, turned down). Admins can't be
// banned this way, and nobody can ban themselves.
export async function banUser(userId, admin, reason) {
  const target = await User.findById(userId);
  if (!target) throw new HttpError(404, 'Account not found.');
  if (target.role === 'admin') throw new HttpError(409, 'Admin accounts can’t be banned here.');
  if (String(target._id) === String(admin._id ?? admin)) throw new HttpError(409, 'You can’t ban your own account.');
  const user = await User.findOneAndUpdate(
    { _id: userId, isActive: true, role: { $ne: 'admin' } },
    { $set: { isActive: false, bannedAt: new Date(), banReason: reason }, $inc: { sessionVersion: 1 } },
    { returnDocument: 'after' }
  );
  if (!user) throw new HttpError(409, 'This account is already banned.');
  await logAdminAction(admin, 'user_banned', 'user', user._id, { reason });

  const shop = await Shop.findOne({ owner: user._id });
  if (shop?.status === 'approved') await suspendShop(shop._id, admin, `Owner’s account banned: ${reason}`);
  if (shop?.status === 'pending') {
    await Shop.updateOne({ _id: shop._id, status: 'pending' }, { status: 'rejected', rejectionReason: 'The account was closed by TICSTO.', reviewedBy: admin._id ?? admin, reviewedAt: new Date() });
    await logAdminAction(admin, 'shop_rejected', 'shop', shop._id, { reason: `Owner’s account banned: ${reason}` });
  }
  return user;
}

// Lifts the ban. The shop stays suspended until an admin reinstates it.
export async function unbanUser(userId, admin, reason) {
  const user = await User.findOneAndUpdate(
    { _id: userId, isActive: false },
    { $set: { isActive: true }, $unset: { bannedAt: 1, banReason: 1 } },
    { returnDocument: 'after' }
  );
  if (!user) throw new HttpError(409, 'This account isn’t banned.');
  await logAdminAction(admin, 'user_unbanned', 'user', user._id, { reason });
  return user;
}
