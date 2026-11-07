import { inTransaction } from '../config/transactions.js';
import { createHash, randomBytes } from 'node:crypto';
import { Referral, Shop, ShopVerification, User } from '../models/index.js';
import { decryptString } from '../utils/encryption.js';
import { HttpError } from '../utils/HttpError.js';
import { secretHash } from '../utils/secretHash.js';
import { reverseUnpaidCredits } from './referralCredits.js';

// Referral codes look like TIC-7KQ2MX: no 0/O or 1/I, so they're easy to read out.
const CODE_CHARS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const newCode = () => `TIC-${[...randomBytes(6)].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join('')}`;

export const normaliseCode = (code) => String(code ?? '').trim().toUpperCase().replace(/\s+/g, '');

// Gives an approved shop its referral code (once).
export async function ensureReferralCode(shop) {
  if (shop.referralCode || shop.status !== 'approved') return shop;
  for (let i = 0; i < 5; i++) {
    try {
      const updated = await Shop.findOneAndUpdate({ _id: shop._id, referralCode: { $exists: false } }, { referralCode: newCode() }, { returnDocument: 'after' });
      return updated ?? (await Shop.findById(shop._id));
    } catch (err) {
      if (err.code !== 11000) throw err; // code already taken: try another
    }
  }
  throw new Error('Could not create a unique referral code');
}

export const payoutAccountHash = (accountNumber) => secretHash('payout-account', accountNumber);
const phoneKey = (phone) => String(phone ?? '').replace(/\D/g, '').slice(-10);
const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

export const UNKNOWN_CODE = 'We don’t recognise this referral code. Check it with the seller who gave it to you.';
export const SELF_REFERRAL = 'This referral code can’t be used for your shop.';

// Checks a referral code entered on a seller application. Returns the
// referring shop, or throws a 400 on the referralCode field. Self-referral
// (decision R.4) is refused when the applicant and the referrer share the user
// account, email, phone, payout account number, or the same government ID
// file. The message doesn't say which check matched.
export async function checkReferralCode(code, { user, phone, accountNumber, governmentIdFile }) {
  const fail = (message) => new HttpError(400, 'Please check the highlighted fields.', { referralCode: message });
  const referrer = await Shop.findOne({ referralCode: normaliseCode(code), status: 'approved' });
  if (!referrer) throw fail(UNKNOWN_CODE);

  const [owner, verification] = await Promise.all([User.findById(referrer.owner), ShopVerification.findOne({ shop: referrer._id })]);
  const applicantPhones = new Set([phoneKey(phone), phoneKey(user.phone)].filter((p) => p.length >= 7));
  const referrerPhones = [phoneKey(verification?.phone), phoneKey(owner?.phone)];
  const referrerAccountHash = verification?.payoutAccountHash ?? (verification ? payoutAccountHash(decryptString(verification.payoutAccountNumberEncrypted)) : null);
  const referrerIdHashes = (verification?.documents ?? []).filter((d) => d.kind === 'government_id').map((d) => d.sha256);

  const same =
    String(referrer.owner) === String(user._id ?? user.id) ||
    (owner?.email && owner.email.toLowerCase() === String(user.email).toLowerCase()) ||
    referrerPhones.some((p) => applicantPhones.has(p)) ||
    (referrerAccountHash && referrerAccountHash === payoutAccountHash(accountNumber)) ||
    (governmentIdFile && referrerIdHashes.includes(sha256(governmentIdFile)));
  if (same) throw fail(SELF_REFERRAL);
  return referrer;
}

export async function recordReferral(referrer, referredShop) {
  try {
    return await Referral.create({ referrerShop: referrer._id, referredShop: referredShop._id, code: referrer.referralCode });
  } catch (err) {
    if (err.code === 11000) return Referral.findOne({ referredShop: referredShop._id }); // already recorded: locked
    throw err;
  }
}

// The referral's status and the reversal of its unpaid credits (with their
// ledger entries) are saved together.
export function cancelReferral(referredShopId, by, reason) {
  return inTransaction(async () => {
    const referral = await Referral.findOneAndUpdate(
      { referredShop: referredShopId, status: 'active' },
      { status: 'cancelled', cancelledAt: new Date(), cancelledBy: by, cancelReason: reason },
      { returnDocument: 'after' }
    );
    if (!referral) throw new HttpError(409, 'There is no active referral for this shop.');
    await reverseUnpaidCredits(referral._id); // decision 9.7: unpaid credits reversed, paid ones stay
    return referral;
  });
}
