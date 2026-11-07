import { inTransaction } from '../config/transactions.js';
import { legalNameOf, Shop, ShopVerification } from '../models/index.js';
import { logAdminAction } from './adminLog.js';
import { decryptString, encryptString } from '../utils/encryption.js';
import { HttpError } from '../utils/HttpError.js';
import { matchNames } from '../utils/nameMatch.js';
import { findBank } from './banks.js';
import { payoutAccountHash } from './referrals.js';

// A seller's payout account (decisions 8.2, 8.3, 8.6): a bank from
// Flutterwave's list, a name check, and a hold after any change until an
// admin approves it. Payouts only ever go to an account whose review status
// is "verified" (services/payouts.js checks it when the run is made and again
// just before sending).
//
// Name check: the name the bank has for the account is compared with the
// legal name on the seller's verified ID (utils/nameMatch.js) when the account
// is saved, and again before the first payout if the bank couldn't be reached.
// The result (match / partial / mismatch) is kept on the account. Only admins
// see either name; the seller is only told that it doesn't match.

// Seller sets or changes their payout account. Returns the updated shop.
export async function setPayoutAccount(shop, { bankCode, accountNumber, accountName }, flutterwave) {
  const bank = await findBank(flutterwave, bankCode);
  if (!bank) throw new HttpError(400, 'Please check the highlighted fields.', { bankCode: 'Choose your bank from the list.' });
  const verification = await ShopVerification.findOne({ shop: shop._id });
  if (!verification) throw new HttpError(409, 'Your shop has no application details yet.');

  const previousHash = verification.payoutAccountHash ?? payoutAccountHash(decryptString(verification.payoutAccountNumberEncrypted));
  const numberChanged = previousHash !== payoutAccountHash(accountNumber);
  const bankChanged = Boolean(shop.payout?.bankCode) && shop.payout.bankCode !== bank.code;
  // Picking a bank from the list for the first time, for the same account, is
  // not a change. A different number or bank is: payouts pause until an admin approves.
  const changed = numberChanged || bankChanged;
  const keepReview = !changed && shop.payout?.review?.status === 'verified' && shop.payout.bankCode === bank.code;

  verification.payoutAccountNumberEncrypted = encryptString(accountNumber);
  verification.payoutAccountHash = payoutAccountHash(accountNumber);
  await verification.save();

  const saved = await Shop.findByIdAndUpdate(
    shop._id,
    {
      $set: {
        'payout.method': 'bank',
        'payout.bankCode': bank.code,
        'payout.provider': bank.name,
        'payout.accountName': accountName,
        'payout.accountLast4': accountNumber.slice(-4),
        ...(keepReview ? {} : { 'payout.review': { status: changed ? 'changed' : 'unverified' } }),
      },
    },
    { returnDocument: 'after' }
  );
  if (keepReview) return saved;
  // A new or changed account: check the name again (approval was reset above).
  await checkAccountName(saved, flutterwave);
  return Shop.findById(shop._id);
}

// Asks the bank (through Flutterwave) for the account holder's name and
// compares it with the ID name. Stores the result on the account:
//   match / partial / mismatch  the bank answered with a name
//   unchecked                   no name came back (lookup failed, returned
//                               nothing, or isn't available); never a match
// Returns the review status. Only a match can be approved automatically
// before the first payout; partial or mismatch hold a new account as
// "name_mismatch"; unchecked leaves it waiting (the payout job and the
// admin's "Re-check name" try again). A changed account stays "changed" until
// an admin approves it. Returns null when the name couldn't be checked.
export async function checkAccountName(shop, flutterwave, { beforePayout = false } = {}) {
  const verification = await ShopVerification.findOne({ shop: shop._id });
  if (!verification || !shop.payout?.bankCode) return null;
  let resolvedName = '';
  try {
    const resolved = await flutterwave.resolveAccount({ accountNumber: decryptString(verification.payoutAccountNumberEncrypted), bankCode: shop.payout.bankCode });
    resolvedName = String(resolved?.accountName ?? '').trim();
  } catch (err) {
    console.warn(`[payouts] Couldn't check the account name for shop ${shop.id}: ${err.message}`);
  }
  const nameMatch = resolvedName ? matchNames(legalNameOf(verification), resolvedName) : 'unchecked';
  const current = shop.payout.review?.status ?? 'unverified';
  let status = current;
  if (current === 'unverified' && nameMatch !== 'unchecked') status = nameMatch === 'match' ? (beforePayout ? 'verified' : 'unverified') : 'name_mismatch';
  await Shop.updateOne(
    { _id: shop._id, 'payout.bankCode': shop.payout.bankCode, 'payout.accountLast4': shop.payout.accountLast4, 'payout.review.status': current },
    { $set: { 'payout.review.status': status, 'payout.review.nameMatch': nameMatch, 'payout.review.resolvedName': resolvedName || null, 'payout.review.checkedAt': new Date() } }
  );
  return nameMatch === 'unchecked' ? null : status;
}

// Accounts an admin should look at: held for a name mismatch or a change, and
// new accounts whose name couldn't be checked.
export const ACCOUNTS_TO_REVIEW = {
  $or: [{ 'payout.review.status': { $in: ['name_mismatch', 'changed'] } }, { 'payout.review.status': 'unverified', 'payout.review.nameMatch': 'unchecked' }],
};

// Only a full match is approved without a reason. Unchecked (or never
// checked), partial and mismatch need a typed reason.
export const nameCheckResult = (shop) => shop.payout?.review?.nameMatch ?? 'unchecked';
export const approvalNeedsReason = (shop) => nameCheckResult(shop) !== 'match';
export const MIN_APPROVAL_REASON = 10;

// An admin approves a held payout account (name mismatch, unchecked name or
// account change). Anything but a full match needs a typed reason; the
// approval is written to the admin action log with it and the result.
export async function approvePayoutAccount(shopId, admin, { reason } = {}) {
  const current = await Shop.findOne({ _id: shopId, 'payout.bankCode': { $exists: true }, 'payout.review.status': { $in: ['name_mismatch', 'changed', 'unverified'] } });
  if (!current) throw new HttpError(409, 'This payout account has nothing waiting for approval.');
  const result = nameCheckResult(current);
  if (approvalNeedsReason(current) && !(reason && reason.trim().length >= MIN_APPROVAL_REASON)) {
    const why = result === 'unchecked' ? 'The account name couldn’t be checked with the bank.' : 'The account name doesn’t match the seller’s ID.';
    throw new HttpError(400, 'Please check the highlighted fields.', { reason: `${why} Type why you are approving it anyway (at least ${MIN_APPROVAL_REASON} characters).` });
  }
  const review = current.payout.review;
  return inTransaction(async () => {
    const shop = await Shop.findOneAndUpdate(
      { _id: shopId, 'payout.review.status': review.status, 'payout.accountLast4': current.payout.accountLast4 },
      { $set: { 'payout.review.status': 'verified', 'payout.review.approvedBy': admin._id ?? admin, 'payout.review.approvedAt': new Date() } },
      { returnDocument: 'after' }
    );
    if (!shop) throw new HttpError(409, 'This payout account changed meanwhile. Please reload and try again.');
    await logAdminAction(admin, 'payout_account_approved', 'shop', shop._id, {
      ...(reason?.trim() && { reason: reason.trim() }),
      details: { nameMatch: result, previousStatus: review.status, accountLast4: shop.payout.accountLast4 },
    });
    return shop;
  });
}

// An admin runs the name check again (e.g. after the bank lookup failed).
export async function recheckPayoutAccount(shopId, flutterwave) {
  const shop = await Shop.findOne({ _id: shopId, 'payout.bankCode': { $exists: true } });
  if (!shop) throw new HttpError(404, 'This shop has no payout account to check.');
  if (shop.payout.review?.status === 'verified') throw new HttpError(409, 'This payout account is already approved.');
  await checkAccountName(shop, flutterwave);
  return Shop.findById(shopId);
}
