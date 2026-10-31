import { Shop, ShopVerification } from '../models/index.js';
import { decryptString, encryptString } from '../utils/encryption.js';
import { HttpError } from '../utils/HttpError.js';
import { findBank } from './banks.js';
import { payoutAccountHash } from './referrals.js';

// A seller's payout account (decisions 8.2, 8.3, 8.6): a bank from
// Flutterwave's list, a name check before the first payout, and a hold after
// any change until an admin approves it.

const words = (name) =>
  String(name ?? '')
    .toUpperCase()
    .replace(/[^A-Z\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

// Banks often hold names in a different order or with middle names
// ("OKAFOR ADAEZE CHIOMA" for "Adaeze Okafor"). A match needs two shared
// words, or every word of a one-word name.
export function namesMatch(a, b) {
  const x = new Set(words(a));
  const y = words(b);
  const shared = y.filter((w) => x.has(w)).length;
  return shared >= 2 || (shared >= 1 && (x.size === 1 || y.length === 1));
}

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

  return Shop.findByIdAndUpdate(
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
}

// Checks the account holder's name with Flutterwave before the first payout.
// Returns the new review status: 'verified', 'name_mismatch', or null when the
// check couldn't be done (try again next run).
export async function checkAccountName(shop, flutterwave) {
  const verification = await ShopVerification.findOne({ shop: shop._id });
  if (!verification || !shop.payout?.bankCode) return null;
  let resolved;
  try {
    resolved = await flutterwave.resolveAccount({ accountNumber: decryptString(verification.payoutAccountNumberEncrypted), bankCode: shop.payout.bankCode });
  } catch (err) {
    console.warn(`[payouts] Couldn't check the account name for shop ${shop.id}: ${err.message}`);
    return null;
  }
  const status = namesMatch(verification.legalName, resolved.accountName) ? 'verified' : 'name_mismatch';
  await Shop.updateOne(
    { _id: shop._id, 'payout.bankCode': shop.payout.bankCode, 'payout.review.status': 'unverified' },
    { $set: { 'payout.review.status': status, 'payout.review.resolvedName': resolved.accountName, 'payout.review.checkedAt': new Date() } }
  );
  return status;
}

// An admin approves a held payout account (name mismatch or account change).
export async function approvePayoutAccount(shopId, adminId) {
  const shop = await Shop.findOneAndUpdate(
    { _id: shopId, 'payout.bankCode': { $exists: true }, 'payout.review.status': { $in: ['name_mismatch', 'changed', 'unverified'] } },
    { $set: { 'payout.review.status': 'verified', 'payout.review.approvedBy': adminId, 'payout.review.approvedAt': new Date() } },
    { returnDocument: 'after' }
  );
  if (!shop) throw new HttpError(409, 'This payout account has nothing waiting for approval.');
  return shop;
}
