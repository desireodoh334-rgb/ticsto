import mongoose from 'mongoose';
import { business } from '../config/business.js';
import { legalNameOf, Payout, PayoutRun, Shop, ShopVerification } from '../models/index.js';
import { bankList } from '../services/banks.js';
import { ACCOUNTS_TO_REVIEW, approvalNeedsReason, approvePayoutAccount, nameCheckResult, recheckPayoutAccount, setPayoutAccount } from '../services/payoutAccount.js';
import { referrerTotals } from '../services/referralCredits.js';
import { approvePayoutRun, createPayoutRun, rejectPayoutRun, resolveUnknownPayout, retryPayout, sellerPayoutTotals } from '../services/payouts.js';
import { HttpError } from '../utils/HttpError.js';
import { logAdminAction } from '../services/adminLog.js';

const deps = (req) => ({ flutterwave: req.app.locals.flutterwave, enabled: req.app.locals.payoutsEnabled });
const validId = (id, what) => {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, `${what} not found.`);
  return id;
};

const HOLD_TEXT = {
  below_minimum: 'Below the minimum payout; carried over',
  shop_not_approved: 'Shop not approved (e.g. suspended); money stays owed',
  no_bank: 'Seller hasn’t chosen their bank from the list yet',
  account_review: 'Payout account changed; waiting for admin approval',
  name_mismatch: 'Account name doesn’t match the seller; waiting for admin review',
  name_check_failed: 'Couldn’t check the account name with Flutterwave; tried again next run',
  refund_deduction: 'Owes TICSTO for a refund on a completed order; recovered from future earnings',
};

function payoutView(p) {
  return {
    id: p.id,
    status: p.status,
    currency: p.currency,
    amountMinor: p.amountMinor,
    earningsMinor: p.amountMinor - (p.referralMinor ?? 0),
    referralMinor: p.referralMinor ?? 0,
    feeMinor: p.feeMinor,
    orderCount: p.orders?.length ?? 0,
    bankName: p.bankName,
    accountLast4: p.accountLast4,
    accountName: p.accountName,
    createdAt: p.createdAt,
    paidAt: p.paidAt,
    failureReason: p.failureReason,
    attempts: (p.attempts ?? []).map((a) => ({ reference: a.reference, status: a.status, by: a.by, message: a.message, sentAt: a.sentAt, finishedAt: a.finishedAt })),
  };
}

// What a seller sees about their payout account: never the number or the
// name Flutterwave returned, only the state.
export function payoutAccountView(shop) {
  const p = shop.payout;
  if (!p) return null;
  return {
    bankCode: p.bankCode ?? null,
    bankName: p.provider,
    accountName: p.accountName,
    accountLast4: p.accountLast4,
    needsBank: !p.bankCode,
    review: p.review?.status ?? 'unverified',
    // Only whether it matches, never the name on the ID or at the bank.
    nameMatches: ['match', 'partial', 'mismatch'].includes(p.review?.nameMatch) ? p.review.nameMatch === 'match' : null,
    // match | mismatch | unchecked | null (not checked yet). Partial counts as a mismatch for the seller.
    nameCheck: { match: 'match', partial: 'mismatch', mismatch: 'mismatch', unchecked: 'unchecked' }[p.review?.nameMatch] ?? null,
  };
}

// ---- Everyone signed in: the bank list for the forms ----

export async function listBanks(req, res) {
  res.json({ banks: await bankList(req.app.locals.flutterwave) });
}

// ---- Seller ----

export async function updateMyPayoutAccount(req, res) {
  const shop = await setPayoutAccount(req.shop, req.body, req.app.locals.flutterwave);
  res.json({ account: payoutAccountView(shop) });
}

export async function mySellerPayouts(req, res) {
  const [totals, payouts] = await Promise.all([sellerPayoutTotals(req.shop._id), Payout.find({ shop: req.shop._id, status: { $ne: 'cancelled' } }).sort({ createdAt: -1 }).limit(50)]);
  res.json({
    account: payoutAccountView(req.shop),
    totals,
    minimumMinor: business.payoutMinimumMinor,
    payouts: payouts.map((p) => {
      const { attempts: _attempts, failureReason: _reason, ...rest } = payoutView(p);
      return rest;
    }),
  });
}

// ---- Admin ----

export async function listPayoutRuns(req, res) {
  const runs = await PayoutRun.find().sort({ createdAt: -1 }).limit(30);
  const [attention, accounts] = await Promise.all([
    Payout.find({ status: { $in: ['failed', 'unknown'] } }).sort({ updatedAt: -1 }).limit(100).populate('shop', 'name slug'),
    Shop.find(ACCOUNTS_TO_REVIEW, { name: 1, slug: 1, payout: 1 }).limit(100),
  ]);
  const verifications = await ShopVerification.find({ shop: { $in: accounts.map((s) => s._id) } }, { shop: 1, legalName: 1, legalNameEncrypted: 1 });
  const idNames = new Map(verifications.map((v) => [String(v.shop), legalNameOf(v)]));
  res.json({
    enabled: Boolean(req.app.locals.payoutsEnabled),
    minimumMinor: business.payoutMinimumMinor,
    runs: runs.map((r) => ({ id: r.id, day: r.day, status: r.status, payoutCount: r.payoutCount, totalMinor: r.totalMinor, currency: r.currency, heldCount: r.held.length, createdAt: r.createdAt, decidedAt: r.decidedAt })),
    needsAttention: attention.map((p) => ({ ...payoutView(p), shop: p.shop && { id: p.shop.id, name: p.shop.name } })),
    accountsToReview: accounts.map((s) => ({
      shop: { id: s.id, name: s.name },
      reason: s.payout.review.status,
      bankName: s.payout.provider,
      accountLast4: s.payout.accountLast4,
      accountName: s.payout.accountName,
      // Admins see the name the bank has and the ID name, and how they compare
      resolvedName: s.payout.review.resolvedName,
      idName: idNames.get(String(s._id)) ?? null,
      nameMatch: nameCheckResult(s),
      needsReason: approvalNeedsReason(s),
    })),
  });
}

export async function getPayoutRun(req, res) {
  const run = await PayoutRun.findById(validId(req.params.id, 'Payout run')).populate('held.shop', 'name slug');
  if (!run) throw new HttpError(404, 'Payout run not found.');
  const payouts = await Payout.find({ run: run._id }).populate('shop', 'name slug');
  res.json({
    enabled: Boolean(req.app.locals.payoutsEnabled),
    run: {
      id: run.id,
      day: run.day,
      status: run.status,
      payoutCount: run.payoutCount,
      totalMinor: run.totalMinor,
      currency: run.currency,
      decidedAt: run.decidedAt,
      rejectReason: run.rejectReason,
      held: run.held.map((h) => ({ shop: h.shop && { id: h.shop.id, name: h.shop.name }, reason: h.reason, reasonText: HOLD_TEXT[h.reason], currency: h.currency, amountMinor: h.amountMinor })),
    },
    payouts: payouts.map((p) => ({ ...payoutView(p), shop: p.shop && { id: p.shop.id, name: p.shop.name } })),
  });
}

export async function createRunNow(req, res) {
  const run = await createPayoutRun({ flutterwave: req.app.locals.flutterwave, by: req.user.id });
  res.status(201).json({ run: { id: run.id, day: run.day, status: run.status, payoutCount: run.payoutCount, heldCount: run.held.length } });
}

export async function approveRun(req, res) {
  const run = await approvePayoutRun(validId(req.params.id, 'Payout run'), req.user.id, deps(req));
  await logAdminAction(req.user, 'payout_run_approved', 'payout_run', run._id, { details: { day: run.day } });
  res.json({ run: { id: run.id, status: run.status } });
}

export async function rejectRun(req, res) {
  const run = await rejectPayoutRun(validId(req.params.id, 'Payout run'), req.user.id, req.body.reason);
  await logAdminAction(req.user, 'payout_run_rejected', 'payout_run', run._id, { reason: req.body.reason, details: { day: run.day } });
  res.json({ run: { id: run.id, status: run.status } });
}

export async function retry(req, res) {
  const payout = await retryPayout(validId(req.params.id, 'Payout'), deps(req));
  await logAdminAction(req.user, 'payout_retried', 'payout', payout._id);
  res.json({ payout: payoutView(payout) });
}

export async function resolveUnknown(req, res) {
  const payout = await resolveUnknownPayout(validId(req.params.id, 'Payout'), req.user.id, req.body);
  await logAdminAction(req.user, 'payout_settled', 'payout', payout._id, { reason: req.body.note, details: { outcome: req.body.outcome } });
  res.json({ payout: payoutView(payout) });
}

export async function approveAccount(req, res) {
  const shop = await approvePayoutAccount(validId(req.params.id, 'Shop'), req.user, req.body ?? {});
  res.json({ account: payoutAccountView(shop) });
}

// The referrer's referral totals only (decision R.3): earned, on hold, ready
// for the next payout, paid, reversed, and how many shops they referred.
export async function myReferrals(req, res) {
  res.json({ totals: await referrerTotals(req.shop._id), minimumMinor: business.payoutMinimumMinor });
}

// An admin re-runs the account name check with the bank.
export async function recheckAccount(req, res) {
  const shop = await recheckPayoutAccount(validId(req.params.id, 'Shop'), req.app.locals.flutterwave);
  res.json({ nameMatch: nameCheckResult(shop), resolvedName: shop.payout.review?.resolvedName ?? null, review: shop.payout.review?.status, needsReason: approvalNeedsReason(shop) });
}
