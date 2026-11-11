import mongoose from 'mongoose';
import { SHOP_STATUSES } from '../models/Shop.js';
import { legalNameOf, Referral, Shop, ShopVerification, User } from '../models/index.js';
import { cancelReferral, ensureReferralCode } from '../services/referrals.js';
import { referrerTotals } from '../services/referralCredits.js';
import { adminActionsFor, logAdminAction } from '../services/adminLog.js';
import { getPrivate } from '../services/privateStorage.js';
import { HttpError } from '../utils/HttpError.js';
import { waiveNewSellerHold } from '../services/escrow.js';

const EXTENSIONS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };

function shopId(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Shop not found.');
  return req.params.id;
}

function adminListItem(shop) {
  return {
    id: shop.id,
    name: shop.name,
    slug: shop.slug,
    country: shop.country,
    status: shop.status,
    submittedAt: shop.submittedAt,
    reviewedAt: shop.reviewedAt,
    owner: shop.owner && { id: shop.owner.id, name: shop.owner.name, email: shop.owner.email, emailVerified: Boolean(shop.owner.emailVerified) },
  };
}

export async function listShops(req, res) {
  const status = SHOP_STATUSES.includes(req.query.status) ? req.query.status : 'pending';
  // Oldest first, so the queue is worked in order.
  const shops = await Shop.find({ status }).sort({ submittedAt: 1 }).limit(200).populate('owner', 'name email emailVerified');
  res.json({ status, shops: shops.map(adminListItem) });
}

export async function getShop(req, res) {
  const shop = await Shop.findById(shopId(req)).populate('owner', 'name email emailVerified').populate('reviewedBy', 'name');
  if (!shop) throw new HttpError(404, 'Shop not found.');
  const [verification, referral, referredCount, actions] = await Promise.all([
    ShopVerification.findOne({ shop: shop.id }),
    Referral.findOne({ referredShop: shop.id }).populate('referrerShop', 'name slug'),
    Referral.countDocuments({ referrerShop: shop.id, status: 'active' }),
    adminActionsFor('shop', shop._id),
  ]);
  const referralTotals = shop.referralCode ? await referrerTotals(shop._id) : null;

  res.json({
    shop: {
      ...adminListItem(shop),
      referralCode: shop.referralCode,
      suspendedAt: shop.suspendedAt,
      suspendReason: shop.suspendReason,
      actions,
      referredShopCount: referredCount,
      referralTotals,
      referral: referral && {
        code: referral.code,
        status: referral.status,
        createdAt: referral.createdAt,
        referrer: referral.referrerShop && { id: referral.referrerShop.id, name: referral.referrerShop.name, slug: referral.referrerShop.slug },
        cancelledAt: referral.cancelledAt,
        cancelReason: referral.cancelReason,
      },
      description: shop.description ?? '',
      rejectionReason: shop.rejectionReason,
      reviewedBy: shop.reviewedBy?.name,
      payout: shop.payout && {
        currency: shop.payout.currency,
        method: shop.payout.method,
        provider: shop.payout.provider,
        accountName: shop.payout.accountName,
        accountLast4: shop.payout.accountLast4,
      },
      // Seller trust checks: email always required before going live; the
      // phone code only when PHONE_VERIFICATION=on.
      checks: {
        emailVerified: Boolean(shop.owner?.emailVerified),
        phoneVerified: Boolean(verification?.phoneVerified),
        phoneVerificationRequired: Boolean(req.app.locals.phoneVerification),
      },
      newSellerHold: shop.newSellerHoldWaived?.at ? { waived: true, at: shop.newSellerHoldWaived.at, reason: shop.newSellerHoldWaived.reason } : { waived: false },
      verification: verification && {
        legalName: legalNameOf(verification),
        phone: verification.phone,
        address: verification.address,
        // Metadata only; the file is fetched from the document endpoint.
        documents: verification.documents.map((d) => ({
          id: d.id,
          kind: d.kind,
          mimeType: d.mimeType,
          size: d.size,
          uploadedAt: d.uploadedAt,
        })),
      },
    },
  });
}

// Streams a decrypted document to an admin. No public URL exists for it.
export async function getShopDocument(req, res) {
  const verification = await ShopVerification.findOne({ shop: shopId(req) });
  const doc = mongoose.isValidObjectId(req.params.docId) ? verification?.documents.id(req.params.docId) : null;
  if (!doc) throw new HttpError(404, 'Document not found.');

  const file = await getPrivate(doc.storageKey);
  res.set({
    'Content-Type': doc.mimeType,
    'Content-Length': file.length,
    'Content-Disposition': `inline; filename="${doc.kind}.${EXTENSIONS[doc.mimeType] ?? 'bin'}"`,
    'Cache-Control': 'no-store, private',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'",
  });
  res.send(file);
}

export async function approveShop(req, res) {
  // A shop only goes live once its owner has confirmed their email (and their
  // phone, when PHONE_VERIFICATION=on).
  const pending = await Shop.findOne({ _id: shopId(req), status: 'pending' }).populate('owner', 'emailVerified');
  if (pending && !pending.owner?.emailVerified) throw new HttpError(409, 'The seller hasn’t confirmed their email address yet. The shop can be approved once they have.');
  if (pending && req.app.locals.phoneVerification && !(await ShopVerification.exists({ shop: pending._id, phoneVerified: true }))) {
    throw new HttpError(409, 'The seller hasn’t verified their phone number yet. The shop can be approved once they have.');
  }
  const shop = await Shop.findOneAndUpdate(
    { _id: shopId(req), status: 'pending' },
    { status: 'approved', reviewedBy: req.user.id, reviewedAt: new Date(), $unset: { rejectionReason: 1 } },
    { returnDocument: 'after' }
  );
  if (!shop) throw new HttpError(409, 'Only shops waiting for review can be approved.');

  // The owner becomes a seller. Admins never apply, so only buyers are promoted.
  await User.updateOne({ _id: shop.owner, role: 'buyer' }, { role: 'seller' });
  await ensureReferralCode(shop);
  await logAdminAction(req.user, 'shop_approved', 'shop', shop._id);
  res.json({ shop: { id: shop.id, status: shop.status, reviewedAt: shop.reviewedAt } });
}

export async function rejectShop(req, res) {
  const shop = await Shop.findOneAndUpdate(
    { _id: shopId(req), status: 'pending' },
    { status: 'rejected', rejectionReason: req.body.reason, reviewedBy: req.user.id, reviewedAt: new Date() },
    { returnDocument: 'after' }
  );
  if (!shop) throw new HttpError(409, 'Only shops waiting for review can be rejected.');
  await logAdminAction(req.user, 'shop_rejected', 'shop', shop._id, { reason: shop.rejectionReason });
  res.json({ shop: { id: shop.id, status: shop.status, reviewedAt: shop.reviewedAt, rejectionReason: shop.rejectionReason } });
}

// An admin cancels a referral, e.g. when the two shops turn out to be the same
// person. The referrer earns nothing from this shop from then on.
export async function cancelShopReferral(req, res) {
  const referral = await cancelReferral(shopId(req), req.user.id, req.body.reason);
  await logAdminAction(req.user, 'referral_cancelled', 'shop', referral.referredShop, { reason: req.body.reason, details: { code: referral.code } });
  res.json({ referral: { code: referral.code, status: referral.status, cancelledAt: referral.cancelledAt, cancelReason: referral.cancelReason } });
}

// Waives the new-seller escrow hold for one shop, with a reason (logged).
export async function waiveNewSellerHoldForShop(req, res) {
  const { shop, ordersShortened } = await waiveNewSellerHold(shopId(req), req.user, req.body.reason);
  res.json({ newSellerHold: { waived: true, at: shop.newSellerHoldWaived.at, reason: shop.newSellerHoldWaived.reason }, ordersShortened });
}
