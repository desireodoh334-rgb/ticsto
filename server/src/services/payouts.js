import { business } from '../config/business.js';
import { inTransaction } from '../config/transactions.js';
import { Order, Payout, PayoutRun, ReferralCredit, Shop, ShopVerification } from '../models/index.js';
import { decryptString } from '../utils/encryption.js';
import { testTransferSuffix } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';
import { accountBalances, recordPayoutPaid, recordPayoutReturned, recordPayoutSent, recordReferralRecovery } from './ledger.js';
import { releaseCreditsFromPayouts } from './referralCredits.js';
import { checkAccountName } from './payoutAccount.js';
import { sellerAvailableMinor } from './refunds.js';
import { orderSellerNet } from './settlement.js';

// Seller payouts through Flutterwave Transfers, TEST MODE ONLY (step 8).
//
// 1. A daily run (decision 8.4) groups each seller's released, unpaid orders
//    into one payout (8.1). Sellers are left out, and their money stays owed,
//    when: below the minimum, shop not approved (8.7), no bank chosen yet,
//    account changed or name mismatch awaiting an admin (8.6). Before a
//    seller's first payout, the account name is checked with Flutterwave.
// 2. Nothing is sent until an admin approves the run, and only with
//    PAYOUTS_ENABLED=true.
// 3. Each transfer has a fixed reference per attempt, so the same attempt can
//    never pay twice. Status comes from Flutterwave (polled every few minutes,
//    and the transfer webhook); a transfer is retried automatically once, and
//    only when Flutterwave confirms it FAILED (8.8). No answer = "unknown",
//    never retried; an admin checks the Flutterwave dashboard.
// Ledger: owed -> in transit when sent; in transit -> paid on success, or back
// to owed on failure (services/ledger.js).

const MAX_AUTO_ATTEMPTS = 2; // the first send + one automatic retry
const STUCK_SENDING_MS = 10 * 60 * 1000;
const toMajor = (minor) => Math.round(minor) / 100;
const toMinor = (major) => Math.round(Number(major ?? 0) * 100);

const lagos = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
export function lagosClock(now = new Date()) {
  const p = Object.fromEntries(lagos.formatToParts(now).map((x) => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) };
}

const SWITCHED_OFF = 'Payouts are switched off. Set PAYOUTS_ENABLED=true in server/.env to send test transfers.';

// ---- Runs ----

// Groups released, unpaid orders and payable referral credits by shop and
// currency (one payout per shop, decisions 8.1 and 9.7).
async function owedBySeller(now) {
  const groups = new Map();
  const group = (shopId, currency) => {
    const key = `${shopId}:${currency}`;
    if (!groups.has(key)) groups.set(key, { shopId, currency, orderIds: [], ordersMinor: 0, creditIds: [], referralMinor: 0 });
    return groups.get(key);
  };
  const orders = await Order.find({ 'escrow.status': 'released', payout: null, 'charge.currency': { $exists: true } }, { shop: 1, charge: 1, settlement: 1 });
  for (const o of orders) {
    const g = group(o.shop, o.charge.currency);
    g.orderIds.push(o._id);
    g.ordersMinor += orderSellerNet(o); // after any partial refund
  }
  const credits = await ReferralCredit.find({ status: 'held', payout: null, payableAt: { $lte: now }, amountMinor: { $gt: 0 } }, { referrerShop: 1, currency: 1, amountMinor: 1 });
  for (const c of credits) {
    const g = group(c.referrerShop, c.currency);
    g.creditIds.push(c._id);
    g.referralMinor += c.amountMinor;
  }
  return [...groups.values()];
}

// Why a seller can't be paid in this run, or null if they can.
async function holdReason(shop, amountMinor, flutterwave) {
  if (!shop || shop.status !== 'approved') return 'shop_not_approved';
  if (amountMinor < business.payoutMinimumMinor) return 'below_minimum';
  if (!shop.payout?.bankCode) return 'no_bank';
  const review = shop.payout.review?.status ?? 'unverified';
  if (review === 'changed') return 'account_review';
  if (review === 'name_mismatch') return 'name_mismatch';
  if (review === 'unverified') {
    const result = await checkAccountName(shop, flutterwave, { beforePayout: true });
    if (result === 'name_mismatch') return 'name_mismatch';
    if (result !== 'verified') return 'name_check_failed';
  }
  return null;
}

export async function createPayoutRun({ flutterwave, by, now = new Date() } = {}) {
  const { day } = lagosClock(now);
  const waiting = await PayoutRun.findOne({ status: 'awaiting_approval' });
  if (waiting) throw new HttpError(409, `The run for ${waiting.day} is still waiting for approval. Approve or reject it first.`);

  // A rejected run never sends anything, but make sure: if any payout of a
  // run for this day was ever sent, the day can't be run again.
  const earlier = await PayoutRun.find({ day }, { _id: 1 });
  if (earlier.length && (await Payout.exists({ run: { $in: earlier.map((r) => r._id) }, 'attempts.0': { $exists: true } }))) {
    throw new HttpError(409, `Payouts were already sent for ${day}. Create the next run tomorrow.`);
  }
  let run;
  try {
    run = await PayoutRun.create({ day, createdBy: by });
  } catch (err) {
    if (err.code === 11000) throw new HttpError(409, `There is already a payout run for ${day}.`);
    throw err;
  }

  for (const g of await owedBySeller(now)) {
    const shop = await Shop.findById(g.shopId);
    // A refund on a completed order can leave the seller owing TICSTO (9.4):
    // that comes out of their earnings first, then their referral credits.
    const available = await sellerAvailableMinor(g.shopId, g.currency);
    const earningsMinor = g.ordersMinor > 0 && available > 0 ? Math.min(g.ordersMinor, available) : 0;
    const debtMinor = available < 0 ? -available : 0;
    const recoveredMinor = Math.min(debtMinor, g.referralMinor);
    const referralMinor = g.referralMinor - recoveredMinor;
    const payable = earningsMinor + referralMinor;
    if (payable <= 0) {
      await PayoutRun.updateOne({ _id: run._id }, { $push: { held: { shop: g.shopId, reason: 'refund_deduction', currency: g.currency, amountMinor: g.ordersMinor + g.referralMinor } } });
      continue;
    }
    // May ask Flutterwave for the account name: never inside a transaction.
    const reason = await holdReason(shop, payable, flutterwave);
    if (reason) {
      await PayoutRun.updateOne({ _id: run._id }, { $push: { held: { shop: g.shopId, reason, currency: g.currency, amountMinor: payable } } });
      continue;
    }
    await inTransaction(() => createSellerPayout(run, shop, g, { earningsMinor, referralMinor, debtMinor }));
  }
  return PayoutRun.findById(run._id);
}

// One seller's payout: the payout, its claim on the orders and credits, the
// run's totals and any referral recovery in the ledger, saved together.
async function createSellerPayout(run, shop, g, { earningsMinor, referralMinor, debtMinor }) {
  const [payout] = await Payout.create([
    {
      run: run._id,
      shop: shop._id,
      currency: g.currency,
      amountMinor: earningsMinor + referralMinor,
      earningsMinor,
      referralMinor,
      bankCode: shop.payout.bankCode,
      bankName: shop.payout.provider,
      accountName: shop.payout.accountName,
      accountLast4: shop.payout.accountLast4,
    },
  ]);
  // Claim the orders and credits; any another run claimed meanwhile are left out.
  if (earningsMinor > 0) await Order.updateMany({ _id: { $in: g.orderIds }, payout: null }, { payout: payout._id });
  await ReferralCredit.updateMany({ _id: { $in: g.creditIds }, payout: null, status: 'held' }, { payout: payout._id });
  const claimedOrders = await Order.find({ payout: payout._id }, { charge: 1, settlement: 1 });
  const claimedCredits = await ReferralCredit.find({ payout: payout._id }, { amountMinor: 1 });
  const ordersClaimed = claimedOrders.reduce((n, o) => n + orderSellerNet(o), 0);
  const earnings = earningsMinor > 0 ? ordersClaimed - (g.ordersMinor - earningsMinor) : 0;
  const credits = claimedCredits.reduce((n, c) => n + c.amountMinor, 0);
  const recovered = Math.min(debtMinor, credits);
  const amountMinor = Math.max(0, earnings) + credits - recovered;
  if (amountMinor <= 0) {
    await Order.updateMany({ payout: payout._id }, { payout: null });
    await ReferralCredit.updateMany({ payout: payout._id }, { payout: null });
    await Payout.deleteOne({ _id: payout._id });
    return null;
  }
  payout.orders = claimedOrders.map((o) => o._id);
  payout.referralCredits = claimedCredits.map((c) => c._id);
  payout.earningsMinor = Math.max(0, earnings);
  payout.referralMinor = credits - recovered;
  payout.amountMinor = amountMinor;
  await payout.save();
  if (recovered > 0) await recordReferralRecovery(payout, recovered);
  await PayoutRun.updateOne({ _id: run._id }, { $inc: { payoutCount: 1, totalMinor: amountMinor } });
  await PayoutRun.updateOne({ _id: run._id, currency: null }, { $set: { currency: g.currency } });
  return payout;
}

export function rejectPayoutRun(runId, adminId, reason) {
  return inTransaction(() => rejectRun(runId, adminId, reason));
}

async function rejectRun(runId, adminId, reason) {
  const run = await PayoutRun.findOneAndUpdate(
    { _id: runId, status: 'awaiting_approval' },
    { status: 'rejected', active: false, decidedBy: adminId, decidedAt: new Date(), rejectReason: reason },
    { returnDocument: 'after' }
  );
  if (!run) throw new HttpError(409, 'Only a run waiting for approval can be rejected.');
  const payouts = await Payout.find({ run: run._id, status: 'awaiting_approval' }, { _id: 1 });
  await Payout.updateMany({ _id: { $in: payouts.map((p) => p._id) } }, { status: 'cancelled', failureReason: 'Run rejected' });
  await Order.updateMany({ payout: { $in: payouts.map((p) => p._id) } }, { payout: null }); // back to owed
  await releaseCreditsFromPayouts(payouts.map((p) => p._id));
  return run;
}

// Is this seller still payable to the same account the run was made for?
async function stillPayable(payout) {
  const shop = await Shop.findById(payout.shop);
  if (!shop || shop.status !== 'approved') return 'The shop is no longer approved.';
  if (shop.payout?.review?.status !== 'verified') return 'The payout account is waiting for review.';
  if (shop.payout.bankCode !== payout.bankCode || shop.payout.accountLast4 !== payout.accountLast4) return 'The payout account changed after the run was made.';
  return null;
}

function cancelPayout(payout, why) {
  return inTransaction(async () => {
    await Payout.updateOne({ _id: payout._id, status: 'awaiting_approval' }, { status: 'cancelled', failureReason: why });
    await Order.updateMany({ payout: payout._id }, { payout: null });
    await releaseCreditsFromPayouts([payout._id]);
  });
}

export async function approvePayoutRun(runId, adminId, { flutterwave, enabled }) {
  if (!enabled) throw new HttpError(409, SWITCHED_OFF);
  const run = await PayoutRun.findOneAndUpdate(
    { _id: runId, status: 'awaiting_approval' },
    { status: 'approved', decidedBy: adminId, decidedAt: new Date() },
    { returnDocument: 'after' }
  );
  if (!run) throw new HttpError(409, 'Only a run waiting for approval can be approved.');
  for (const payout of await Payout.find({ run: run._id, status: 'awaiting_approval' })) {
    const problem = await stillPayable(payout);
    if (problem) await cancelPayout(payout, problem);
    else await sendPayout(payout, 'run', { flutterwave });
  }
  return run;
}

// ---- Sending ----

const latest = (payout) => payout.attempts[payout.attempts.length - 1];

// Sends one transfer attempt. `from` is the status it must currently have.
// Three steps, and the call to Flutterwave is never inside a transaction:
// 1. intent: the attempt (status "sending", with its fixed reference) and the
//    ledger's owed -> in transit are saved together;
// 2. the transfer is created at Flutterwave with that reference;
// 3. the result is saved (and the ledger updated) in a transaction.
// If the server stops between 2 and 3, the attempt stays "sending" with no
// transfer id; checkProcessingPayouts then finds the transfer at Flutterwave
// by its reference and settles it, once.
async function sendPayout(payout, by, { flutterwave }) {
  const from = by === 'run' ? 'awaiting_approval' : 'failed';
  // In test mode, an optional suffix makes Flutterwave finish the transfer (FLW_TEST_TRANSFER_SUFFIX).
  const reference = `ticsto-po-${payout._id}-${payout.attempts.length + 1}${testTransferSuffix()}`;
  const claimed = await inTransaction(async () => {
    const c = await Payout.findOneAndUpdate(
      { _id: payout._id, status: from, 'attempts.reference': { $ne: reference } },
      { $set: { status: 'processing', failureReason: null }, $push: { attempts: { reference, status: 'sending', by } } },
      { returnDocument: 'after' }
    );
    if (c) await recordPayoutSent(c, latest(c));
    return c;
  });
  if (!claimed) return null; // someone else is handling it
  const attempt = latest(claimed);

  const verification = await ShopVerification.findOne({ shop: claimed.shop });
  let transfer;
  try {
    transfer = await flutterwave.createTransfer({
      account_bank: claimed.bankCode,
      account_number: decryptString(verification.payoutAccountNumberEncrypted),
      amount: toMajor(claimed.amountMinor),
      currency: claimed.currency,
      debit_currency: claimed.currency,
      narration: 'TICSTO payout',
      reference,
    });
  } catch (err) {
    if (err.refused) {
      // Flutterwave answered and refused: nothing was sent. Back to owed; an
      // admin decides (sending the same thing again would fail the same way).
      const why = err.providerMessage ?? err.message;
      await inTransaction(async () => {
        const done = await finishAttempt(claimed, reference, { attempt: 'refused', payout: 'failed', message: why });
        if (done) await recordPayoutReturned(done, attempt, err.providerMessage ?? 'refused by Flutterwave');
      });
      return Payout.findById(claimed._id);
    }
    // No clear answer: it may exist at Flutterwave. Never retried automatically.
    await finishAttempt(claimed, reference, { attempt: 'unknown', payout: 'unknown', message: 'No answer from Flutterwave when sending' });
    return Payout.findById(claimed._id);
  }
  try {
    await settleTransfer(claimed, reference, transfer, { flutterwave });
  } catch (err) {
    // The transfer exists at Flutterwave but couldn't be saved here. The
    // attempt stays "sending"; the payouts job settles it from Flutterwave.
    console.error(`[payouts] Transfer ${reference} was created at Flutterwave but couldn't be saved (${err.message}). The payouts job will settle it.`);
  }
  return Payout.findById(claimed._id);
}

// Saves the transfer Flutterwave created for an attempt, and its result if it
// already has one. Safe to call more than once.
async function settleTransfer(payout, reference, transfer, { flutterwave }) {
  const id = String(transfer.id);
  await Payout.updateOne({ _id: payout._id, attempts: { $elemMatch: { reference, flutterwaveTransferId: null } } }, { $set: { 'attempts.$.flutterwaveTransferId': id } });
  await Payout.updateOne({ _id: payout._id, attempts: { $elemMatch: { reference, status: 'sending' } } }, { $set: { 'attempts.$.status': 'processing' } });
  if (['SUCCESSFUL', 'FAILED'].includes(String(transfer.status).toUpperCase())) {
    return applyTransferStatus({ ...transfer, reference }, { flutterwave });
  }
  return Payout.findById(payout._id);
}

async function finishAttempt(payout, reference, { attempt, payout: status, message, extra = {} }) {
  return Payout.findOneAndUpdate(
    { _id: payout._id, status: 'processing', attempts: { $elemMatch: { reference, status: { $in: ['sending', 'processing'] } } } },
    { $set: { status, 'attempts.$.status': attempt, 'attempts.$.message': message, 'attempts.$.finishedAt': new Date(), ...(status === 'failed' && { failureReason: message }), ...extra } },
    { returnDocument: 'after' }
  );
}

// Applies a transfer's status as Flutterwave reports it (from polling, the
// webhook, or the create call). Safe to call any number of times.
export async function applyTransferStatus(transfer, { flutterwave }) {
  const status = String(transfer.status ?? '').toUpperCase();
  const payout = await Payout.findOne(
    transfer.reference ? { 'attempts.reference': transfer.reference } : { 'attempts.flutterwaveTransferId': String(transfer.id) }
  );
  if (!payout) return null;
  const attempt = payout.attempts.find((a) => a.reference === transfer.reference || a.flutterwaveTransferId === String(transfer.id));
  if (!attempt || attempt !== latest(payout)) return payout; // an old attempt: already handled
  if (!attempt.flutterwaveTransferId && transfer.id) {
    // Found by its reference after an interrupted send: keep Flutterwave's id.
    await Payout.updateOne({ _id: payout._id, attempts: { $elemMatch: { reference: attempt.reference, flutterwaveTransferId: null } } }, { $set: { 'attempts.$.flutterwaveTransferId': String(transfer.id) } });
  }

  // The payout's status and its ledger entries are saved together; a repeat
  // (the webhook and the job both reporting it) finds the attempt finished.
  if (status === 'SUCCESSFUL') {
    const feeMinor = toMinor(transfer.fee);
    const done = await inTransaction(async () => {
      const d = await finishAttempt(payout, attempt.reference, { attempt: 'successful', payout: 'paid', message: transfer.message, extra: { paidAt: new Date(), feeMinor } });
      if (d) {
        await recordPayoutPaid(d, latest(d), feeMinor);
        await ReferralCredit.updateMany({ payout: d._id, status: 'held' }, { status: 'paid', paidAt: new Date() });
      }
      return d;
    });
    return done ?? payout;
  }
  if (status === 'FAILED') {
    const done = await inTransaction(async () => {
      const d = await finishAttempt(payout, attempt.reference, { attempt: 'failed', payout: 'failed', message: transfer.message || 'Failed at Flutterwave' });
      if (d) await recordPayoutReturned(d, latest(d), transfer.message || 'failed at Flutterwave');
      return d;
    });
    if (!done) return payout;
    // One automatic retry, only after a confirmed FAILED, and only while the
    // seller is still payable to the same account.
    if (done.attempts.length < MAX_AUTO_ATTEMPTS && !(await stillPayable(done))) return sendPayout(done, 'auto_retry', { flutterwave });
    return done;
  }
  return payout; // NEW / PENDING: wait
}

// Asks Flutterwave about transfers still in progress. Run by a job.
export async function checkProcessingPayouts({ flutterwave, now = Date.now() }) {
  let updated = 0;
  for (const payout of await Payout.find({ status: 'processing' }).limit(200)) {
    const attempt = latest(payout);
    if (!attempt.flutterwaveTransferId) {
      // Sending was interrupted (the server stopped, or saving the answer
      // failed): ask Flutterwave for a transfer with this attempt's reference.
      let found = null;
      try {
        found = await flutterwave.findTransferByReference(attempt.reference);
      } catch (err) {
        console.warn(`[payouts] Couldn't look up transfer ${attempt.reference}: ${err.message}`);
      }
      if (found) {
        console.warn(`[payouts] Transfer ${attempt.reference} found at Flutterwave after an interrupted send; recording it.`);
        const after = await settleTransfer(payout, attempt.reference, found, { flutterwave });
        if (after?.status !== 'processing') updated++;
      } else if (now - attempt.sentAt.getTime() > STUCK_SENDING_MS) {
        // Still not found: it may or may not exist. Never retried automatically.
        await finishAttempt(payout, attempt.reference, { attempt: 'unknown', payout: 'unknown', message: 'Sending was interrupted before Flutterwave answered' });
        updated++;
      }
      continue;
    }
    try {
      const transfer = await flutterwave.getTransfer(attempt.flutterwaveTransferId);
      const after = await applyTransferStatus({ ...transfer, reference: attempt.reference }, { flutterwave });
      if (after?.status !== 'processing') updated++;
    } catch (err) {
      console.warn(`[payouts] Couldn't check transfer ${attempt.reference}: ${err.message}`);
    }
  }
  return updated;
}

// ---- Admin actions ----

export async function retryPayout(payoutId, { flutterwave, enabled }) {
  if (!enabled) throw new HttpError(409, SWITCHED_OFF);
  const payout = await Payout.findOne({ _id: payoutId, status: 'failed' });
  if (!payout) throw new HttpError(409, 'Only a failed payout can be retried.');
  const problem = await stillPayable(payout);
  if (problem) throw new HttpError(409, problem);
  return sendPayout(payout, 'admin_retry', { flutterwave });
}

// An admin settles a payout whose result is unknown, after checking the
// Flutterwave dashboard for its reference.
export async function resolveUnknownPayout(payoutId, adminId, { outcome, note }) {
  const payout = await Payout.findOne({ _id: payoutId, status: 'unknown' });
  if (!payout) throw new HttpError(409, 'Only a payout with an unknown result can be settled this way.');
  const attempt = latest(payout);
  return inTransaction(async () => {
    const done = await Payout.findOneAndUpdate(
      { _id: payout._id, status: 'unknown' },
      {
        $set: {
          status: outcome === 'paid' ? 'paid' : 'failed',
          resolvedBy: adminId,
          resolutionNote: note,
          ...(outcome === 'paid' ? { paidAt: new Date() } : { failureReason: `Confirmed not sent: ${note}` }),
        },
      },
      { returnDocument: 'after' }
    );
    if (!done) throw new HttpError(409, 'Only a payout with an unknown result can be settled this way.');
    if (outcome === 'paid') {
      await recordPayoutPaid(done, attempt, 0);
      await ReferralCredit.updateMany({ payout: done._id, status: 'held' }, { status: 'paid', paidAt: new Date() });
    }
    else await recordPayoutReturned(done, attempt, `confirmed not sent by an admin: ${note}`);
    return done;
  });
}

// ---- Seller view ----

// Owed / in transit / paid, from the ledger, per currency.
export async function sellerPayoutTotals(shopId) {
  const balances = await accountBalances({ shop: shopId, account: { $in: ['seller_payable', 'payout_in_transit', 'seller_paid'] } });
  const totals = {};
  for (const b of balances) {
    const t = (totals[b.currency] ??= { currency: b.currency, owedMinor: 0, inTransitMinor: 0, paidMinor: 0 });
    // These accounts hold credit balances: debits - credits is negative.
    if (b.account === 'seller_payable') t.owedMinor = 0 - b.balanceMinor;
    if (b.account === 'payout_in_transit') t.inTransitMinor = 0 - b.balanceMinor;
    if (b.account === 'seller_paid') t.paidMinor = 0 - b.balanceMinor;
  }
  return Object.values(totals);
}
