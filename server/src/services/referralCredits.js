import { inTransaction } from '../config/transactions.js';
import { Referral, ReferralCredit, Shop } from '../models/index.js';
import { recordReferralCredit, recordReferralReversal, recordTransaction } from './ledger.js';
import { commissionCents } from './pricing.js';

// Referral credits (decisions R.1–R.5, 9.7): 2% of the item amount the
// referred seller keeps, when an order completes, for 12 months from the day
// the referred shop was approved. Held 30 days, then paid with the referrer's
// payouts. Reversed (in part or in full) when the order is refunded, and the
// unpaid ones when the referral is cancelled.
export const REFERRAL_RATE = 0.02;
export const REFERRAL_MONTHS = 12;
export const REFERRAL_HOLD_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

const keptItems = (order) => order.settlement?.keptItemsMinor ?? order.charge.subtotalMinor;
const creditFor = (order) => commissionCents(keptItems(order), REFERRAL_RATE); // half up, whole kobo

export function referralEndsAt(approvedAt) {
  const end = new Date(approvedAt);
  end.setUTCMonth(end.getUTCMonth() + REFERRAL_MONTHS);
  return end;
}

// Called when an order's payment is released to the seller.
export async function creditReferral(order) {
  if (!order?.charge?.currency) return null;
  const referral = await Referral.findOne({ referredShop: order.shop, status: 'active' });
  if (!referral) return null;
  const shop = await Shop.findById(order.shop, { reviewedAt: 1 });
  const completedAt = order.completedAt ?? new Date();
  if (!shop?.reviewedAt || completedAt > referralEndsAt(shop.reviewedAt)) return null;
  const amountMinor = creditFor(order);
  if (amountMinor <= 0) return null;
  // Checked first: inside a transaction a duplicate-key error would abort it.
  const existing = await ReferralCredit.findOne({ order: order._id });
  if (existing) return existing;
  let credit;
  try {
    credit = await ReferralCredit.create({
      referral: referral._id,
      referrerShop: referral.referrerShop,
      referredShop: order.shop,
      order: order._id,
      currency: order.charge.currency,
      baseMinor: keptItems(order),
      amountMinor,
      payableAt: new Date(completedAt.getTime() + REFERRAL_HOLD_DAYS * DAY_MS),
    });
  } catch (err) {
    if (err.code === 11000) return ReferralCredit.findOne({ order: order._id }); // already credited
    throw err;
  }
  await recordReferralCredit(credit);
  return credit;
}

// Each reduction and its ledger entry are saved together.
function reduce(credit, delta, key) {
  return inTransaction(() => reduceNow(credit, delta, key));
}

async function reduceNow(credit, delta, key) {
  // Paid, or promised to a payout already: the referrer owes it back.
  const alreadyPaid = credit.status === 'paid' || Boolean(credit.payout);
  const updated = await ReferralCredit.findOneAndUpdate(
    { _id: credit._id, amountMinor: credit.amountMinor },
    {
      $inc: { amountMinor: -delta, reversedMinor: delta, ...(alreadyPaid && { debtMinor: delta }) },
      ...(credit.amountMinor - delta === 0 && !alreadyPaid && { $set: { status: 'reversed' } }),
    },
    { returnDocument: 'after' }
  );
  if (updated) await recordReferralReversal(credit, delta, key, { alreadyPaid });
  return updated;
}

// After a refund on a completed order: the credit follows the items kept.
export async function adjustReferralCredit(order, refundId) {
  const credit = await ReferralCredit.findOne({ order: order._id, status: { $ne: 'reversed' } });
  if (!credit) return null;
  const delta = credit.amountMinor - creditFor(order);
  return delta > 0 ? reduce(credit, delta, `refund-${refundId}`) : credit;
}

// The referral was cancelled: credits not yet paid (or promised to a payout)
// are reversed; paid ones stay.
export async function reverseUnpaidCredits(referralId) {
  const credits = await ReferralCredit.find({ referral: referralId, status: 'held', payout: null, amountMinor: { $gt: 0 } });
  for (const c of credits) await reduce(c, c.amountMinor, 'referral-cancelled');
  return credits.length;
}

// What a referrer sees: totals only (decision R.3), never orders or buyers.
export async function referrerTotals(shopId, now = new Date()) {
  const [credits, shopsReferred] = await Promise.all([
    ReferralCredit.find({ referrerShop: shopId }, { amountMinor: 1, reversedMinor: 1, status: 1, payableAt: 1, currency: 1 }),
    Referral.countDocuments({ referrerShop: shopId, status: 'active' }),
  ]);
  const t = { currency: credits[0]?.currency ?? 'NGN', earnedMinor: 0, onHoldMinor: 0, readyMinor: 0, paidMinor: 0, reversedMinor: 0, shopsReferred };
  for (const c of credits) {
    t.reversedMinor += c.reversedMinor ?? 0;
    if (c.status === 'reversed') continue;
    t.earnedMinor += c.amountMinor;
    if (c.status === 'paid') t.paidMinor += c.amountMinor;
    else if (c.payableAt > now) t.onHoldMinor += c.amountMinor;
    else t.readyMinor += c.amountMinor;
  }
  return t;
}

// A payout was cancelled before it was sent: its credits go back to waiting
// for the next run. Any reversal booked as the referrer's debt while they were
// in the payout is moved back onto the credit itself.
export function releaseCreditsFromPayouts(payoutIds) {
  return inTransaction(() => releaseCredits(payoutIds));
}

async function releaseCredits(payoutIds) {
  const credits = await ReferralCredit.find({ payout: { $in: payoutIds }, status: 'held' });
  for (const c of credits) {
    const done = await ReferralCredit.findOneAndUpdate(
      { _id: c._id, payout: c.payout },
      { $set: { payout: null, debtMinor: 0, ...(c.amountMinor === 0 && { status: 'reversed' }) } },
      { returnDocument: 'after' }
    );
    if (done && c.debtMinor > 0) {
      await recordTransaction(
        `referral-debt-undo:${c._id}:${c.payout}`,
        [
          { type: 'referral_reversal', account: 'referral_payable', direction: 'debit', amountMinor: c.debtMinor },
          { type: 'referral_reversal', account: 'seller_payable', direction: 'credit', amountMinor: c.debtMinor },
        ],
        { order: c.order, shop: c.referrerShop, currency: c.currency, description: 'Referral reversal moved back from the referrer’s debt (payout cancelled)' }
      );
    }
  }
}
