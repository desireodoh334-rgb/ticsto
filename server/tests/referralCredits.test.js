import { clearDb, fakeFlutterwave, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { LedgerEntry, Order, Payout, PayoutRun, Referral, ReferralCredit, Shop, ShopVerification, User } from '../src/models/index.js';
import { releaseDueEscrow } from '../src/services/escrow.js';
import { accountBalances, recordPayment } from '../src/services/ledger.js';
import { approvePayoutRun, checkProcessingPayouts, createPayoutRun } from '../src/services/payouts.js';
import { recordOrderRefund } from '../src/services/refunds.js';
import { encryptString } from '../src/utils/encryption.js';
import { hashPassword } from '../src/utils/password.js';

const flw = fakeFlutterwave();
const app = createApp({ authRateLimit: 1000, imageStore: { upload() {}, remove() {} }, flutterwave: flw, payoutsEnabled: true });
const DAY = 24 * 60 * 60 * 1000;
const T0 = new Date('2026-11-02T08:00:00Z');
const at = (days) => new Date(T0.getTime() + days * DAY);

before(startDb);
after(stopDb);
beforeEach(async () => {
  await clearDb();
  Object.assign(flw, { transferRequests: [], nextTransfer: [] });
  flw.transfers.clear();
});

async function shop(slug, { approvedAt = T0 } = {}) {
  const owner = await User.create({ name: slug, email: `${slug}@example.com`, country: 'NG', role: 'seller', passwordHash: await hashPassword('password123') });
  const s = await Shop.create({
    owner: owner._id,
    name: slug,
    slug,
    country: 'NG',
    status: 'approved',
    reviewedAt: approvedAt,
    referralCode: `TIC-${slug.toUpperCase().padEnd(6, 'X').slice(0, 6)}`,
    payout: { currency: 'NGN', method: 'bank', provider: 'Access Bank', bankCode: '044', accountName: slug, accountLast4: '1234', review: { status: 'verified' } },
  });
  await ShopVerification.create({ shop: s._id, legalName: slug, phone: '+234 800 000 0000', address: { fullName: slug, phone: '+234 800 000 0000', line1: '1', city: 'L', region: 'L', country: 'NG' }, payoutAccountNumberEncrypted: encryptString('0123451234') });
  return s;
}

// Referrer "rita" referred "sam", whose shop was approved at T0.
async function setup(options) {
  const rita = await shop('rita');
  const sam = await shop('sam', options);
  const referral = await Referral.create({ referrerShop: rita._id, referredShop: sam._id, code: rita.referralCode });
  return { rita, sam, referral };
}

// An order of `itemsMinor` (no shipping, 5% commission) released at `day`.
async function released(s, itemsMinor, day) {
  const commission = Math.round(itemsMinor * 0.05);
  const order = await Order.create({
    orderNumber: `TIC-${randomUUID().slice(0, 8).toUpperCase()}`,
    checkoutId: randomUUID(),
    buyer: new mongoose.Types.ObjectId(),
    shop: s._id,
    items: [{ product: new mongoose.Types.ObjectId(), title: 'Item', unitPriceUsdCents: 1000, qty: 1, commissionRate: 0.05, commissionCents: 50 }],
    amounts: { subtotalCents: 1000, shippingCents: 0, totalCents: 1000, commissionRate: 0.05, commissionCents: 50, feePayer: 'platform', sellerNetCents: 950 },
    charge: { currency: 'NGN', fxRate: 1500, fxSource: 'flutterwave', fxLockedAt: T0, subtotalMinor: itemsMinor, shippingMinor: 0, totalMinor: itemsMinor, commissionMinor: commission, sellerNetMinor: itemsMinor - commission },
    shippingAddress: { fullName: 'B', phone: '+234 800 000 0001', line1: '1', city: 'L', region: 'L', country: 'NG' },
    payment: { txRef: 'ticsto-x-1', status: 'successful', flwTransactionId: '1' },
    reservation: { status: 'consumed', expiresAt: T0 },
    status: 'shipped',
    shippedAt: at(day - 14),
    escrow: { status: 'held', autoReleaseAt: at(day) },
  });
  await recordPayment(order);
  await releaseDueEscrow(at(day));
  return Order.findById(order._id);
}

const balance = async (s, account) => {
  const [b] = await accountBalances({ shop: s._id, account });
  return b ? 0 - b.balanceMinor : 0;
};
async function assertBalanced() {
  for (const [tx, list] of Map.groupBy(await LedgerEntry.find().lean(), (e) => e.transactionId)) {
    const sum = (d) => list.filter((e) => e.direction === d).reduce((n, e) => n + e.amountMinor, 0);
    assert.equal(sum('debit'), sum('credit'), `${tx} balances`);
  }
}
async function paidRun(day) {
  const run = await createPayoutRun({ flutterwave: flw, now: at(day) });
  await approvePayoutRun(run._id, new mongoose.Types.ObjectId(), { flutterwave: flw, enabled: true });
  for (const p of await Payout.find({ run: run._id })) flw.setTransferStatus(p.attempts[0].flutterwaveTransferId, 'SUCCESSFUL');
  await checkProcessingPayouts({ flutterwave: flw });
  return run;
}

describe('earning credits', () => {
  test('2% of the items when an order completes, held for 30 days, paid from TICSTO’s commission', async () => {
    const { rita, sam } = await setup();
    const order = await released(sam, 5_000_000, 20); // ₦50,000 of items
    const credit = await ReferralCredit.findOne({ order: order._id });
    assert.deepEqual([credit.amountMinor, String(credit.referrerShop), credit.status], [100_000, rita.id, 'held']);
    assert.equal(credit.payableAt.getTime() - order.completedAt.getTime(), 30 * DAY);
    assert.equal(await balance(rita, 'referral_payable'), 100_000);
    const expense = await LedgerEntry.findOne({ account: 'referral_expense' });
    assert.deepEqual([expense.direction, expense.amountMinor], ['debit', 100_000]);
    await assertBalanced();
  });

  test('only for 12 months from the referred shop’s approval', async () => {
    const { sam } = await setup({ approvedAt: at(-370) });
    await released(sam, 5_000_000, 20);
    assert.equal(await ReferralCredit.countDocuments(), 0);
  });

  test('a cancelled referral earns nothing more and loses unpaid credits; paid ones stay', async () => {
    const { rita, sam } = await setup();
    await released(sam, 5_000_000, 1);
    await paidRun(32); // first credit paid
    await released(sam, 5_000_000, 40); // second credit, unpaid
    await account('admin@example.com');
    const admin = sessionCookie(await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'password123' }));
    assert.equal((await request(app).post(`/api/admin/shops/${sam.id}/referral/cancel`).set('Cookie', admin).send({ reason: 'Same person as the referrer' })).status, 200);
    const credits = await ReferralCredit.find().sort({ createdAt: 1 });
    assert.deepEqual(credits.map((c) => c.status), ['paid', 'reversed']);
    assert.equal(await balance(rita, 'referral_payable'), 0);
    await released(sam, 5_000_000, 50);
    assert.equal(await ReferralCredit.countDocuments(), 2, 'no new credits');
    await assertBalanced();
  });
});

async function account(email) {
  return User.create({ name: 'Admin', email, country: 'NG', role: 'admin', passwordHash: await hashPassword('password123') });
}

describe('paying credits', () => {
  test('not before the 30 days; then paid as its own line, even without sales of the referrer’s own', async () => {
    const { rita, sam } = await setup();
    await released(sam, 5_000_000, 1);
    const early = await createPayoutRun({ flutterwave: flw, now: at(20) });
    assert.equal(await Payout.countDocuments({ run: early._id, shop: rita._id }), 0);
    await PayoutRun.updateOne({ _id: early._id }, { status: 'rejected' });
    await Payout.updateMany({ run: early._id }, { status: 'cancelled' });
    await Order.updateMany({}, { payout: null });

    const run = await createPayoutRun({ flutterwave: flw, now: at(32) });
    const p = await Payout.findOne({ run: run._id, shop: rita._id });
    assert.deepEqual([p.amountMinor, p.earningsMinor, p.referralMinor, p.referralCredits.length], [100_000, 0, 100_000, 1]);
  });

  test('combined with the referrer’s own earnings in one transfer; the ₦1,000 minimum is on the total', async () => {
    const { rita, sam } = await setup();
    await released(sam, 2_500_000, 1); // credit ₦500
    await released(rita, 63_200, 31); // rita's own net ₦600.40
    const run = await paidRun(32);
    const p = await Payout.findOne({ run: run._id, shop: rita._id });
    assert.deepEqual([p.earningsMinor, p.referralMinor, p.amountMinor], [60_040, 50_000, 110_040]);
    assert.equal((await ReferralCredit.findOne()).status, 'paid');
    const totals = await request(app).get('/api/seller/referrals').set('Cookie', sessionCookie(await request(app).post('/api/auth/login').send({ email: 'rita@example.com', password: 'password123' })));
    assert.equal(totals.status, 200);
    assert.deepEqual(totals.body.totals, { currency: 'NGN', earnedMinor: 50_000, onHoldMinor: 0, readyMinor: 0, paidMinor: 50_000, reversedMinor: 0, shopsReferred: 1 });
    assert.ok(!JSON.stringify(totals.body).match(/order|buyer/i), 'totals only');
    await assertBalanced();
  });

  test('a small credit on its own waits for the minimum', async () => {
    const { rita, sam } = await setup();
    await released(sam, 1_000_000, 1); // credit ₦200
    const run = await createPayoutRun({ flutterwave: flw, now: at(32) });
    assert.equal(run.held.find((h) => String(h.shop) === rita.id).reason, 'below_minimum');
  });

  test('rejecting a run puts the credits back for the next one', async () => {
    const { rita, sam } = await setup();
    await released(sam, 5_000_000, 1);
    const run = await createPayoutRun({ flutterwave: flw, now: at(32) });
    const admin = await account('admin@example.com');
    const { rejectPayoutRun } = await import('../src/services/payouts.js');
    await rejectPayoutRun(run._id, admin._id, 'Checking amounts');
    assert.equal((await ReferralCredit.findOne()).payout, null);
    const next = await createPayoutRun({ flutterwave: flw, now: at(33) });
    assert.equal((await Payout.findOne({ run: next._id, shop: rita._id })).referralMinor, 100_000);
  });
});

describe('refunds reverse credits', () => {
  test('before payout: the credit shrinks with the items kept, or is reversed in full', async () => {
    const { rita, sam } = await setup();
    const order = await released(sam, 5_000_000, 1);
    const admin = await account('admin@example.com');
    await recordOrderRefund(order._id, admin, { amountMinor: 1_000_000, reason: 'Chargeback on one item' });
    let credit = await ReferralCredit.findOne();
    assert.deepEqual([credit.amountMinor, credit.reversedMinor], [80_000, 20_000]);
    await recordOrderRefund(order._id, admin, { amountMinor: 4_000_000, reason: 'Chargeback on the rest', confirmNegative: true });
    credit = await ReferralCredit.findOne();
    assert.deepEqual([credit.amountMinor, credit.status], [0, 'reversed']);
    assert.equal(await balance(rita, 'referral_payable'), 0);
    await assertBalanced();
  });

  test('after payout: the referrer owes it back, taken from their next payout', async () => {
    const { rita, sam } = await setup();
    const order = await released(sam, 5_000_000, 1);
    await paidRun(32);
    const admin = await account('admin@example.com');
    await recordOrderRefund(order._id, admin, { amountMinor: 5_000_000, reason: 'Full chargeback', confirmNegative: true });
    assert.equal(await balance(rita, 'seller_payable'), -100_000, 'rita owes the ₦1,000 credit');

    await released(sam, 10_000_000, 40); // new credit ₦2,000
    const run = await createPayoutRun({ flutterwave: flw, now: at(75) });
    const p = await Payout.findOne({ run: run._id, shop: rita._id });
    assert.equal(p.amountMinor, 100_000, '₦2,000 credit − ₦1,000 owed');
    assert.equal(await balance(rita, 'seller_payable'), 0, 'debt repaid');
    await assertBalanced();
  });
});
