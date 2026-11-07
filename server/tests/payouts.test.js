import { clearDb, fakeFlutterwave, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AdminAction, LedgerEntry, Order, Payout, PayoutRun, Shop, ShopVerification, User } from '../src/models/index.js';
import { clearBankCache } from '../src/services/banks.js';
import { recordPayment, recordRelease } from '../src/services/ledger.js';
import { checkProcessingPayouts, createPayoutRun, sellerPayoutTotals } from '../src/services/payouts.js';
import { checkAccountName } from '../src/services/payoutAccount.js';
import { payoutAccountHash } from '../src/services/referrals.js';
import { flagUncheckedPayoutApprovals } from '../src/migrations/index.js';
import { encryptString } from '../src/utils/encryption.js';
import { env } from '../src/config/env.js';
import { hashPassword } from '../src/utils/password.js';

const flw = fakeFlutterwave();
const app = createApp({ authRateLimit: 1000, applyRateLimit: 1000, imageStore: { upload() {}, remove() {} }, flutterwave: flw, payoutsEnabled: true });
const offApp = createApp({ authRateLimit: 1000, imageStore: { upload() {}, remove() {} }, flutterwave: flw, payoutsEnabled: false });
const deps = { flutterwave: flw };
const DAY1 = new Date('2026-11-02T10:00:00Z');
const DAY2 = new Date('2026-11-03T10:00:00Z');

before(startDb);
after(stopDb);
beforeEach(async () => {
  await clearDb();
  clearBankCache();
  Object.assign(flw, { transferRequests: [], nextTransfer: [] });
  flw.transfers.clear();
  flw.accountNames.clear();
});

async function login(email, role = 'buyer') {
  if (!(await User.exists({ email }))) await User.create({ name: email, email, country: 'NG', role, emailVerified: true, passwordHash: await hashPassword('password123') });
  return sessionCookie(await request(app).post('/api/auth/login').send({ email, password: 'password123' }));
}

// An approved seller with a payout account at Access Bank.
async function seller(slug, { legalName = 'Adaeze Okafor', bankName = 'OKAFOR ADAEZE CHIOMA', number = `01${String(Math.random()).slice(2, 10)}`, review = 'unverified', bankCode = '044', status = 'approved' } = {}) {
  const owner = await User.create({ name: legalName, email: `${slug}@example.com`, country: 'NG', role: 'seller', passwordHash: await hashPassword('password123') });
  const shop = await Shop.create({
    owner: owner._id,
    name: slug,
    slug,
    country: 'NG',
    status,
    payout: { currency: 'NGN', method: 'bank', provider: 'Access Bank', accountName: legalName, accountLast4: number.slice(-4), ...(bankCode && { bankCode }), review: { status: review } },
  });
  await ShopVerification.create({
    shop: shop._id,
    legalName,
    phone: '+234 800 000 0000',
    address: { fullName: legalName, phone: '+234 800 000 0000', line1: '1 Road', city: 'Lagos', region: 'Lagos', country: 'NG' },
    payoutAccountNumberEncrypted: encryptString(number),
    payoutAccountHash: payoutAccountHash(number),
  });
  flw.accountNames.set(number, bankName);
  return { shop, number, cookie: () => login(`${slug}@example.com`) };
}

// An order whose escrow was released, with its ledger entries: the seller's net
// is now owed to them.
async function releasedOrder(shop, sellerNetMinor) {
  const order = await Order.create({
    orderNumber: `TIC-261101-${randomUUID().slice(0, 6).toUpperCase()}`,
    checkoutId: randomUUID(),
    buyer: new mongoose.Types.ObjectId(),
    shop: shop._id,
    items: [{ product: new mongoose.Types.ObjectId(), title: 'Item', unitPriceUsdCents: 1000, qty: 1, commissionRate: 0.05, commissionCents: 50 }],
    amounts: { subtotalCents: 1000, shippingCents: 0, totalCents: 1000, commissionRate: 0.05, commissionCents: 50, feePayer: 'platform', sellerNetCents: 950 },
    charge: { currency: 'NGN', fxRate: 1500, fxSource: 'flutterwave', fxLockedAt: new Date(), subtotalMinor: sellerNetMinor + 100, shippingMinor: 0, totalMinor: sellerNetMinor + 100, commissionMinor: 100, sellerNetMinor },
    shippingAddress: { fullName: 'B', phone: '+234 800 000 0001', line1: '1', city: 'Lagos', region: 'Lagos', country: 'NG' },
    payment: { txRef: 'ticsto-x-1', status: 'successful', flwTransactionId: '1' },
    reservation: { status: 'consumed', expiresAt: new Date() },
    status: 'completed',
    escrow: { status: 'released', releasedAt: new Date(), releaseReason: 'auto' },
  });
  await recordPayment(order);
  await recordRelease(order, { reason: 'auto' });
  return order;
}

async function assertBalanced() {
  const byTx = Map.groupBy(await LedgerEntry.find().lean(), (e) => e.transactionId);
  for (const [tx, list] of byTx) {
    const sum = (d) => list.filter((e) => e.direction === d).reduce((n, e) => n + e.amountMinor, 0);
    assert.equal(sum('debit'), sum('credit'), `${tx} balances`);
  }
}
const totals = async (shop) => (await sellerPayoutTotals(shop._id))[0] ?? { owedMinor: 0, inTransitMinor: 0, paidMinor: 0 };
const admin = () => login('admin@example.com', 'admin');
const approve = async (run, a = app) => request(a).post(`/api/admin/payouts/runs/${run.id}/approve`).set('Cookie', await admin());
const checkAccountNameNow = async (shop) => checkAccountName(await Shop.findById(shop._id), flw);
const onlyPayout = async () => {
  const [p] = await Payout.find();
  return p;
};

describe('payout runs', () => {
  test('one payout per seller for all their released orders; nothing moves until approval', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 300_000);
    await releasedOrder(shop, 250_000);
    const { shop: bola } = await seller('bola', { legalName: 'Bola Ade', bankName: 'ADE BOLA' });
    await releasedOrder(bola, 500_000);

    const run = await createPayoutRun({ ...deps, now: DAY1 });
    assert.equal(run.day, '2026-11-02');
    assert.equal(run.payoutCount, 2);
    assert.equal(run.totalMinor, 1_050_000);
    const adaPayout = await Payout.findOne({ shop: shop._id });
    assert.equal(adaPayout.amountMinor, 550_000);
    assert.equal(adaPayout.orders.length, 2);
    assert.equal(adaPayout.status, 'awaiting_approval');
    assert.equal((await Shop.findById(shop._id)).payout.review.status, 'verified', 'name checked before the first payout');
    assert.equal(flw.transferRequests.length, 0);
    assert.equal((await totals(shop)).owedMinor, 550_000);
  });

  test('sellers who can’t be paid are held and their money stays owed', async () => {
    const small = await seller('small');
    await releasedOrder(small.shop, 99_999); // below ₦1,000
    const suspended = await seller('susp', { status: 'suspended' });
    await releasedOrder(suspended.shop, 200_000);
    const noBank = await seller('nobank', { bankCode: null });
    await releasedOrder(noBank.shop, 200_000);
    const changed = await seller('changed', { review: 'changed' });
    await releasedOrder(changed.shop, 200_000);
    const mismatch = await seller('mismatch', { bankName: 'JOHN DOE' });
    await releasedOrder(mismatch.shop, 200_000);

    const run = await createPayoutRun({ ...deps, now: DAY1 });
    assert.equal(run.payoutCount, 0);
    const reasons = Object.fromEntries(await Promise.all(run.held.map(async (h) => [(await Shop.findById(h.shop)).slug, h.reason])));
    assert.deepEqual(reasons, { small: 'below_minimum', susp: 'shop_not_approved', nobank: 'no_bank', changed: 'account_review', mismatch: 'name_mismatch' });
    const m = await Shop.findById(mismatch.shop._id);
    assert.equal(m.payout.review.status, 'name_mismatch');
    assert.equal(m.payout.review.resolvedName, 'JOHN DOE');
    assert.equal(await Order.countDocuments({ payout: { $ne: null } }), 0);

    // Small amounts carry over and are paid once the total reaches the minimum.
    await PayoutRun.updateOne({ _id: run._id }, { status: 'rejected' });
    await releasedOrder(small.shop, 1);
    const next = await createPayoutRun({ ...deps, now: DAY2 });
    assert.equal((await Payout.findOne({ run: next._id, shop: small.shop._id })).amountMinor, 100_000);
  });

  test('one run per day, and not while another waits for approval', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    await createPayoutRun({ ...deps, now: DAY1 });
    await assert.rejects(createPayoutRun({ ...deps, now: DAY2 }), /still waiting for approval/);
  });

  test('after a rejected run, the same day can be run again; one active run per day', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    const first = await createPayoutRun(deps); // today, like the admin button
    const cookie = await admin();
    await request(app).post(`/api/admin/payouts/runs/${first.id}/reject`).set('Cookie', cookie).send({ reason: 'Check amounts first' });

    const again = await request(app).post('/api/admin/payouts/runs').set('Cookie', cookie);
    assert.equal(again.status, 201, JSON.stringify(again.body));
    const second = await PayoutRun.findById(again.body.run.id);
    assert.equal(second.day, first.day);
    assert.equal(second.payoutCount, 1, 'the orders are back in');
    await assert.rejects(createPayoutRun(deps), /still waiting for approval/);
    await approve(second);
    await assert.rejects(createPayoutRun(deps), /already a payout run|already sent/);
    assert.equal(await PayoutRun.countDocuments({ day: first.day, active: true }), 1);
  });

  test('never a second run for a day whose payouts were sent', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    await approve(run);
    // Even if that run were somehow marked rejected afterwards:
    await PayoutRun.updateOne({ _id: run._id }, { status: 'rejected', active: false });
    await assert.rejects(createPayoutRun({ ...deps, now: DAY1 }), /already sent for 2026-11-02/);
  });

  test('older databases: the plain unique index on day is replaced at startup', async () => {
    const { migratePayoutRunIndexes } = await import('../src/models/PayoutRun.js');
    await PayoutRun.collection.dropIndex('one_active_run_per_day').catch(() => {});
    await PayoutRun.collection.createIndex({ day: 1 }, { unique: true, name: 'day_1' });
    await PayoutRun.collection.insertOne({ day: '2026-11-02', status: 'rejected', held: [], createdAt: new Date() });
    await migratePayoutRunIndexes();
    const names = (await PayoutRun.collection.indexes()).map((i) => i.name);
    assert.ok(!names.includes('day_1') && names.includes('one_active_run_per_day'));
    assert.equal((await PayoutRun.findOne()).active, false);
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    assert.equal((await createPayoutRun({ ...deps, now: DAY1 })).day, '2026-11-02');
  });

  test('rejecting a run puts the orders back to owed for the next run', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    const res = await request(app).post(`/api/admin/payouts/runs/${run.id}/reject`).set('Cookie', await admin()).send({ reason: 'Check amounts first' });
    assert.equal(res.status, 200);
    assert.equal((await onlyPayout()).status, 'cancelled');
    assert.equal(await Order.countDocuments({ payout: null }), 1);
    const next = await createPayoutRun({ ...deps, now: DAY2 });
    assert.equal(next.payoutCount, 1);
  });
});

describe('sending (test mode)', () => {
  test('approval is refused while PAYOUTS_ENABLED is off', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    const res = await approve(run, offApp);
    assert.equal(res.status, 409);
    assert.match(res.body.error.message, /PAYOUTS_ENABLED/);
    assert.equal((await PayoutRun.findById(run._id)).status, 'awaiting_approval');
    assert.equal(flw.transferRequests.length, 0);
  });

  test('approved: one transfer with a fixed reference; paid when Flutterwave confirms; TICSTO pays the fee', async () => {
    const { shop, number } = await seller('ada');
    await releasedOrder(shop, 300_000);
    await releasedOrder(shop, 250_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    assert.equal((await approve(run)).status, 200);

    const [req] = flw.transferRequests;
    const payout = await onlyPayout();
    assert.deepEqual(
      { bank: req.account_bank, number: req.account_number, amount: req.amount, currency: req.currency, reference: req.reference },
      { bank: '044', number, amount: 5500, currency: 'NGN', reference: `ticsto-po-${payout.id}-1` }
    );
    assert.equal(payout.status, 'processing');
    assert.deepEqual(await totals(shop), { currency: 'NGN', owedMinor: 0, inTransitMinor: 550_000, paidMinor: 0 });

    assert.equal(await checkProcessingPayouts(deps), 0, 'still pending at Flutterwave');
    flw.setTransferStatus(payout.attempts[0].flutterwaveTransferId, 'SUCCESSFUL');
    assert.equal(await checkProcessingPayouts(deps), 1);
    const paid = await onlyPayout();
    assert.equal(paid.status, 'paid');
    assert.equal(paid.feeMinor, 2688);
    assert.deepEqual(await totals(shop), { currency: 'NGN', owedMinor: 0, inTransitMinor: 0, paidMinor: 550_000 });
    const fee = await LedgerEntry.findOne({ type: 'transfer_fee', account: 'processor_fees' });
    assert.equal(fee.amountMinor, 2688);

    // Checking again, or the webhook, changes nothing.
    const before = await LedgerEntry.countDocuments();
    await checkProcessingPayouts(deps);
    await request(app).post('/api/payments/flutterwave/webhook').set('verif-hash', 'test-webhook-hash').send({ event: 'transfer.completed', data: { id: paid.attempts[0].flutterwaveTransferId } });
    assert.equal(await LedgerEntry.countDocuments(), before);
    await assertBalanced();
  });

  test('a confirmed FAILED transfer is retried automatically once, then left for an admin', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    await approve(run);
    let payout = await onlyPayout();

    flw.setTransferStatus(payout.attempts[0].flutterwaveTransferId, 'FAILED', 'Account not credited');
    await checkProcessingPayouts(deps);
    payout = await onlyPayout();
    assert.equal(payout.attempts.length, 2, 'retried once');
    assert.equal(payout.attempts[1].reference, `ticsto-po-${payout.id}-2`);
    assert.equal(payout.attempts[1].by, 'auto_retry');
    assert.equal(payout.status, 'processing');

    flw.setTransferStatus(payout.attempts[1].flutterwaveTransferId, 'FAILED', 'Account not credited');
    await checkProcessingPayouts(deps);
    payout = await onlyPayout();
    assert.equal(payout.status, 'failed');
    assert.equal(payout.attempts.length, 2, 'no second automatic retry');
    assert.deepEqual(await totals(shop), { currency: 'NGN', owedMinor: 200_000, inTransitMinor: 0, paidMinor: 0 });

    const res = await request(app).post(`/api/admin/payouts/${payout.id}/retry`).set('Cookie', await admin());
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((await onlyPayout()).attempts[2].by, 'admin_retry');
    await assertBalanced();
  });

  test('no answer when sending: "unknown", never retried; an admin settles it from the dashboard', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    flw.nextTransfer.push('no_answer');
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    await approve(run);
    let payout = await onlyPayout();
    assert.equal(payout.status, 'unknown');
    await checkProcessingPayouts(deps);
    assert.equal(flw.transferRequests.length, 1, 'not retried');
    assert.equal((await request(app).post(`/api/admin/payouts/${payout.id}/retry`).set('Cookie', await admin())).status, 409, 'admin retry needs a confirmed failure first');
    assert.equal((await totals(shop)).inTransitMinor, 200_000, 'money may have left');

    const res = await request(app).post(`/api/admin/payouts/${payout.id}/resolve`).set('Cookie', await admin()).send({ outcome: 'failed', note: 'Not in the Flutterwave dashboard' });
    assert.equal(res.status, 200);
    payout = await onlyPayout();
    assert.equal(payout.status, 'failed');
    assert.equal((await totals(shop)).owedMinor, 200_000);
    await assertBalanced();
  });

  test('pending transfers are never retried', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    await approve(run);
    const payout = await onlyPayout();
    flw.setTransferStatus(payout.attempts[0].flutterwaveTransferId, 'PENDING');
    for (let i = 0; i < 3; i++) await checkProcessingPayouts(deps);
    assert.equal(flw.transferRequests.length, 1);
    assert.equal((await onlyPayout()).status, 'processing');
  });

  test('Flutterwave made the transfer but saving its answer failed: the job finds it by reference and settles it once', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    // The first write after Flutterwave answers fails (as if the server died).
    const original = Payout.updateOne;
    Payout.updateOne = function () {
      Payout.updateOne = original;
      throw new Error('simulated crash');
    };
    try {
      assert.equal((await approve(run)).status, 200);
    } finally {
      Payout.updateOne = original;
    }
    let payout = await onlyPayout();
    assert.deepEqual([payout.status, payout.attempts[0].status, payout.attempts[0].flutterwaveTransferId], ['processing', 'sending', undefined]);
    assert.equal((await totals(shop)).inTransitMinor, 200_000, 'the intent was saved before sending');
    assert.equal(flw.transferRequests.length, 1);

    flw.setTransferStatus('5000', 'SUCCESSFUL');
    assert.equal(await checkProcessingPayouts(deps), 1);
    payout = await onlyPayout();
    assert.deepEqual([payout.status, payout.attempts[0].status, payout.attempts[0].flutterwaveTransferId], ['paid', 'successful', '5000']);
    assert.deepEqual(await totals(shop), { currency: 'NGN', owedMinor: 0, inTransitMinor: 0, paidMinor: 200_000 });

    // Again, and the webhook: nothing more, and never sent a second time.
    const before = await LedgerEntry.countDocuments();
    await checkProcessingPayouts(deps);
    await request(app).post('/api/payments/flutterwave/webhook').set('verif-hash', 'test-webhook-hash').send({ event: 'transfer.completed', data: { id: '5000' } });
    assert.equal(await LedgerEntry.countDocuments(), before);
    assert.equal(await LedgerEntry.countDocuments({ transactionId: `payout-paid:${payout._id}` }), 2);
    assert.equal(flw.transferRequests.length, 1);
    await assertBalanced();
  });

  test('a send interrupted before Flutterwave got it: not found there, "unknown" after 10 minutes, never retried', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    await approve(run);
    // As if the server stopped before the request reached Flutterwave.
    flw.transfers.clear();
    let payout = await onlyPayout();
    await Payout.updateOne({ _id: payout._id }, { $set: { 'attempts.0.status': 'sending' }, $unset: { 'attempts.0.flutterwaveTransferId': 1 } });
    const sentAt = payout.attempts[0].sentAt.getTime();
    assert.equal(await checkProcessingPayouts({ ...deps, now: sentAt + 5 * 60_000 }), 0);
    assert.equal((await onlyPayout()).status, 'processing', 'may still be on its way');
    assert.equal(await checkProcessingPayouts({ ...deps, now: sentAt + 11 * 60_000 }), 1);
    payout = await onlyPayout();
    assert.equal(payout.status, 'unknown');
    assert.equal(flw.transferRequests.length, 1, 'never retried');
    assert.equal((await totals(shop)).inTransitMinor, 200_000, 'stays in transit until an admin checks');
    await assertBalanced();
  });

  test('refused by Flutterwave (e.g. low balance): failed, back to owed, no automatic retry', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    flw.nextTransfer.push('refuse');
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    await approve(run);
    const payout = await onlyPayout();
    assert.equal(payout.status, 'failed');
    assert.equal(payout.failureReason, 'Insufficient balance');
    assert.equal(flw.transferRequests.length, 1);
    assert.equal((await totals(shop)).owedMinor, 200_000);
    await assertBalanced();
  });

  test('an account changed or a shop suspended after the run: that payout is cancelled, not sent', async () => {
    const a = await seller('ada');
    await releasedOrder(a.shop, 200_000);
    const b = await seller('bola', { legalName: 'Bola Ade', bankName: 'BOLA ADE' });
    await releasedOrder(b.shop, 200_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    await Shop.updateOne({ _id: a.shop._id }, { 'payout.review.status': 'changed' });
    await Shop.updateOne({ _id: b.shop._id }, { status: 'suspended' });
    await approve(run);
    assert.equal(flw.transferRequests.length, 0);
    assert.deepEqual((await Payout.find()).map((p) => p.status), ['cancelled', 'cancelled']);
    assert.equal(await Order.countDocuments({ payout: null }), 2);
  });
});

describe('transfer webhook', () => {
  test('needs the secret hash, re-fetches the transfer, and ignores other references', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    await approve(run);
    const id = (await onlyPayout()).attempts[0].flutterwaveTransferId;
    const hook = (body, hash = 'test-webhook-hash') => request(app).post('/api/payments/flutterwave/webhook').set('verif-hash', hash).send(body);

    assert.equal((await hook({ event: 'transfer.completed', data: { id } }, 'wrong')).status, 401);
    // The body says SUCCESSFUL, but Flutterwave still has it as NEW: nothing changes.
    await hook({ event: 'transfer.completed', data: { id, status: 'SUCCESSFUL' } });
    assert.equal((await onlyPayout()).status, 'processing');
    flw.setTransferStatus(id, 'SUCCESSFUL');
    const res = await hook({ event: 'transfer.completed', data: { id } });
    assert.equal(res.body.status, 'paid');

    flw.transfers.set('999', { id: '999', reference: 'someone-else', status: 'SUCCESSFUL' });
    assert.equal((await hook({ event: 'transfer.completed', data: { id: '999' } })).body.ignored, true);
    assert.equal((await hook({ event: 'transfer.completed', data: { id: '404' } })).body.ignored, true);
  });
});

describe('payout accounts', () => {
  test('the bank list includes OPay and PalmPay', async () => {
    const { cookie } = await seller('ada');
    const res = await request(app).get('/api/banks').set('Cookie', await cookie());
    const names = res.body.banks.map((b) => b.name).join(' | ');
    assert.match(names, /OPay/);
    assert.match(names, /PalmPay/);
  });

  test('picking a bank for the same account isn’t a change; a new number holds payouts until an admin approves', async () => {
    const { shop, number, cookie } = await seller('ada', { bankCode: null });
    const put = async (body) => request(app).put('/api/seller/payout-account').set('Cookie', await cookie()).send(body);

    let res = await put({ bankCode: '100004', accountNumber: number, accountName: 'Adaeze Okafor' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual([res.body.account.bankName, res.body.account.review, res.body.account.needsBank], ['OPay Digital Services (Paycom)', 'unverified', false]);
    assert.equal((await put({ bankCode: '999', accountNumber: number, accountName: 'A' })).body.error.fields.bankCode, 'Choose your bank from the list.');

    await Shop.updateOne({ _id: shop._id }, { 'payout.review.status': 'verified' });
    res = await put({ bankCode: '100004', accountNumber: '0999999999', accountName: 'Adaeze Okafor' });
    assert.equal(res.body.account.review, 'changed');
    assert.ok(!JSON.stringify(res.body).includes('0999999999'));

    await releasedOrder(shop, 200_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    assert.equal(run.held[0].reason, 'account_review');

    // The bank returned no name for the new number: unchecked, so a reason is needed.
    assert.equal((await Shop.findById(shop._id)).payout.review.nameMatch, 'unchecked');
    const noReason = await request(app).post(`/api/admin/shops/${shop.id}/payout-account/approve`).set('Cookie', await admin());
    assert.equal(noReason.status, 400);
    const ok = await request(app).post(`/api/admin/shops/${shop.id}/payout-account/approve`).set('Cookie', await admin()).send({ reason: 'Checked the new account by phone with the seller' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.account.review, 'verified');
  });

  test('a name that doesn’t match the ID: checked on save, never paid, approved only with a reason that is logged', async () => {
    const { shop, number, cookie } = await seller('mm', { bankCode: null, bankName: 'JOHN DOE' });
    const res = await request(app).put('/api/seller/payout-account').set('Cookie', await cookie()).send({ bankCode: '044', accountNumber: number, accountName: 'Adaeze Okafor' });
    assert.equal(res.status, 200);
    assert.deepEqual([res.body.account.review, res.body.account.nameMatches], ['name_mismatch', false]);
    assert.doesNotMatch(JSON.stringify(res.body), /JOHN DOE|Okafor Adaeze|"legalName"/i, 'the seller never sees the bank or ID name');
    assert.equal((await Shop.findById(shop._id)).payout.review.nameMatch, 'mismatch');

    await releasedOrder(shop, 200_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    assert.deepEqual([run.payoutCount, run.held[0].reason], [0, 'name_mismatch']);

    const list = await request(app).get('/api/admin/payouts').set('Cookie', await admin());
    const row = list.body.accountsToReview[0];
    assert.deepEqual([row.nameMatch, row.needsReason, row.idName, row.resolvedName], ['mismatch', true, 'Adaeze Okafor', 'JOHN DOE']);

    const approveUrl = `/api/admin/shops/${shop.id}/payout-account/approve`;
    const refused = await request(app).post(approveUrl).set('Cookie', await admin()).send({});
    assert.equal(refused.status, 400);
    assert.match(refused.body.error.fields.reason, /Type why/);
    assert.equal((await request(app).post(approveUrl).set('Cookie', await admin()).send({ reason: 'ok' })).status, 400, 'too short');
    assert.equal((await Shop.findById(shop._id)).payout.review.status, 'name_mismatch');

    const ok = await request(app).post(approveUrl).set('Cookie', await admin()).send({ reason: 'Married name; checked her marriage certificate' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.account.review, 'verified');
    const log = await AdminAction.findOne({ action: 'payout_account_approved' });
    assert.equal(log.reason, 'Married name; checked her marriage certificate');
    assert.equal(log.details.nameMatch, 'mismatch');

    await request(app).post(`/api/admin/payouts/runs/${run.id}/reject`).set('Cookie', await admin()).send({ reason: 'Account approved now' });
    const next = await createPayoutRun({ ...deps, now: DAY2 });
    assert.equal(next.payoutCount, 1, 'paid once approved');
  });

  test('a partial name match is held like a mismatch; a changed account resets approval and is checked again', async () => {
    const { shop, number, cookie } = await seller('part', { bankCode: null, bankName: 'ADAEZE NWOSU' });
    const put = async (accountNumber) => request(app).put('/api/seller/payout-account').set('Cookie', await cookie()).send({ bankCode: '044', accountNumber, accountName: 'Adaeze Okafor' });
    const first = await put(number);
    assert.equal(first.body.account.review, 'name_mismatch');
    assert.equal((await Shop.findById(shop._id)).payout.review.nameMatch, 'partial');

    await Shop.updateOne({ _id: shop._id }, { 'payout.review.status': 'verified' });
    flw.accountNames.set('0222222222', 'OKAFOR ADAEZE');
    const changed = await put('0222222222');
    assert.deepEqual([changed.body.account.review, changed.body.account.nameMatches], ['changed', true]);
    const s = await Shop.findById(shop._id);
    assert.deepEqual([s.payout.review.nameMatch, s.payout.review.approvedAt], ['match', undefined], 'approval reset, name checked again');
    // A matching name is approved without a reason.
    const ok = await request(app).post(`/api/admin/shops/${shop.id}/payout-account/approve`).set('Cookie', await admin()).send({});
    assert.equal(ok.status, 200);
  });

  test('payouts only ever go to an approved account', async () => {
    for (const [slug, review] of [['chg', 'changed'], ['nm', 'name_mismatch']]) {
      const { shop } = await seller(slug, { review });
      await releasedOrder(shop, 200_000);
    }
    const { shop: okShop } = await seller('fine', { review: 'verified', legalName: 'Bola Ade', bankName: 'BOLA ADE' });
    await releasedOrder(okShop, 200_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    assert.deepEqual((await Payout.find()).map((p) => String(p.shop)), [String(okShop._id)]);
    // Reviewed again after the run was made: cancelled, not sent.
    await Shop.updateOne({ _id: okShop._id }, { 'payout.review.status': 'name_mismatch' });
    await approve(run);
    assert.equal(flw.transferRequests.length, 0);
    assert.equal((await onlyPayout()).status, 'cancelled');
  });

  test('an unchecked name (no name from the bank) is never a match: approved only with a 10-character reason, logged', async () => {
    const { shop, number, cookie } = await seller('unk', { bankCode: null });
    flw.accountNames.delete(number); // the lookup fails
    const res = await request(app).put('/api/seller/payout-account').set('Cookie', await cookie()).send({ bankCode: '044', accountNumber: number, accountName: 'Adaeze Okafor' });
    assert.deepEqual([res.body.account.review, res.body.account.nameCheck, res.body.account.nameMatches], ['unverified', 'unchecked', null]);
    assert.doesNotMatch(JSON.stringify(res.body), /legalName|Okafor Adaeze/);
    const s = await Shop.findById(shop._id);
    assert.deepEqual([s.payout.review.nameMatch, s.payout.review.resolvedName], ['unchecked', null]);

    const row = (await request(app).get('/api/admin/payouts').set('Cookie', await admin())).body.accountsToReview.find((a) => a.shop.id === shop.id);
    assert.deepEqual([row.nameMatch, row.needsReason], ['unchecked', true], 'listed for review');

    const approve = async (body) => request(app).post(`/api/admin/shops/${shop.id}/payout-account/approve`).set('Cookie', await admin()).send(body);
    for (const body of [{}, { reason: 'looks ok' }]) {
      const r = await approve(body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.match(r.body.error.fields.reason, /couldn’t be checked.*at least 10 characters/);
    }
    const ok = await approve({ reason: 'Called the bank; account is in her name' });
    assert.equal(ok.status, 200);
    const log = await AdminAction.findOne({ action: 'payout_account_approved' });
    assert.deepEqual([log.reason, log.details.nameMatch], ['Called the bank; account is in her name', 'unchecked']);
  });

  test('a bank that answers with an empty name counts as unchecked, not as a mismatch or match', async () => {
    const { shop, number, cookie } = await seller('empty', { bankCode: null });
    const original = flw.resolveAccount;
    flw.resolveAccount = async () => ({ accountName: '   ' });
    try {
      await request(app).put('/api/seller/payout-account').set('Cookie', await cookie()).send({ bankCode: '044', accountNumber: number, accountName: 'Adaeze Okafor' });
    } finally {
      flw.resolveAccount = original;
    }
    assert.equal((await Shop.findById(shop._id)).payout.review.nameMatch, 'unchecked');
  });

  test('automatic approval before the first payout only for a match; unchecked, partial and mismatch are held', async () => {
    const cases = { good: 'OKAFOR ADAEZE CHIOMA', part: 'ADAEZE NWOSU', bad: 'JOHN DOE', none: null };
    const shops = {};
    for (const [slug, bankName] of Object.entries(cases)) {
      const s = await seller(slug, bankName ? { bankName } : {});
      if (!bankName) flw.accountNames.delete(s.number);
      await releasedOrder(s.shop, 200_000);
      shops[slug] = s.shop;
    }
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    const held = Object.fromEntries(await Promise.all(run.held.map(async (h) => [(await Shop.findById(h.shop)).slug, h.reason])));
    assert.deepEqual(held, { part: 'name_mismatch', bad: 'name_mismatch', none: 'name_check_failed' });
    const review = async (slug) => (await Shop.findById(shops[slug]._id)).payout.review;
    assert.deepEqual([(await review('good')).status, (await review('good')).nameMatch], ['verified', 'match']);
    assert.deepEqual([(await review('none')).status, (await review('none')).nameMatch], ['unverified', 'unchecked']);
    assert.deepEqual((await Payout.find()).map((p) => String(p.shop)), [String(shops.good._id)]);
  });

  test('“Re-check name” runs the lookup again and updates the result', async () => {
    const { shop, number } = await seller('again', { bankName: 'OKAFOR ADAEZE' });
    const bankName = flw.accountNames.get(number);
    flw.accountNames.delete(number);
    await checkAccountNameNow(shop);
    assert.equal((await Shop.findById(shop._id)).payout.review.nameMatch, 'unchecked');

    const recheck = async () => request(app).post(`/api/admin/shops/${shop.id}/payout-account/recheck`).set('Cookie', await admin());
    assert.equal((await recheck()).body.nameMatch, 'unchecked', 'still failing');
    flw.accountNames.set(number, bankName); // the bank answers now
    const res = await recheck();
    assert.equal(res.status, 200);
    assert.deepEqual([res.body.nameMatch, res.body.needsReason, res.body.resolvedName], ['match', false, 'OKAFOR ADAEZE']);
    assert.equal((await request(app).post(`/api/admin/shops/${shop.id}/payout-account/approve`).set('Cookie', await admin()).send({})).status, 200, 'a match approves normally');
    assert.equal((await recheck()).status, 409, 'nothing to re-check once approved');
  });

  test('earlier one-click approvals of unchecked accounts stay approved and are flagged once in the action log', async () => {
    const adminUser = await User.create({ name: 'A', email: 'flag-admin@example.com', country: 'NG', role: 'admin', passwordHash: 'x' });
    const { shop: cythia } = await seller('cythia', { review: 'verified' }); // approved before the name was checked
    const { shop: fine } = await seller('fine', { review: 'verified' });
    await Shop.updateOne({ _id: fine._id }, { 'payout.review.nameMatch': 'match' });
    await AdminAction.create({ admin: adminUser._id, action: 'payout_account_approved', targetType: 'shop', targetId: cythia._id });
    await AdminAction.create({ admin: adminUser._id, action: 'payout_account_approved', targetType: 'shop', targetId: fine._id, details: { nameMatch: 'match' } });
    await AdminAction.create({ admin: adminUser._id, action: 'payout_account_approved', targetType: 'shop', targetId: fine._id, reason: 'Checked by hand earlier', details: { nameMatch: 'unchecked' } });

    assert.equal(await flagUncheckedPayoutApprovals(), 1);
    const flag = await AdminAction.findOne({ action: 'payout_account_unchecked_approval' });
    assert.deepEqual([String(flag.targetId), flag.reason, flag.details.nameMatch], [String(cythia._id), 'Approved without name check', 'unchecked']);
    assert.equal((await Shop.findById(cythia._id)).payout.review.status, 'verified', 'stays approved');
    assert.equal(await flagUncheckedPayoutApprovals(), null, 'runs once');
    assert.equal(await AdminAction.countDocuments({ action: 'payout_account_unchecked_approval' }), 1);
  });

  test('new applications are bank only and can pick a bank from the list', async () => {
    const cookie = await login('new@example.com');
    const base = { shopName: 'New', legalName: 'New Seller', phone: '+234 803 333 3333', addressLine1: '1', city: 'Lagos', region: 'Lagos', country: 'NG', payoutAccountName: 'New Seller', payoutAccountNumber: '0333333333' };
    const send = (fields) => {
      const r = request(app).post('/api/shops/application').set('Cookie', cookie);
      for (const [k, v] of Object.entries(fields)) r.field(k, v);
      r.attach('governmentId', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('X'.repeat(80))]), { filename: 'id.jpg', contentType: 'image/jpeg' });
      return r;
    };
    const mm = await send({ ...base, payoutMethod: 'mobile_money', bankCode: '044' });
    assert.equal(mm.status, 400);
    assert.match(mm.body.error.fields.payoutMethod, /bank accounts only/);
    const ok = await send({ ...base, bankCode: '100033' });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.deepEqual([ok.body.shop.payout.bankCode, ok.body.shop.payout.provider, ok.body.shop.payout.needsBank], ['100033', 'PalmPay', false]);
  });
});

describe('pages', () => {
  test('sellers see their totals and payouts; admins see runs, held sellers and accounts to review', async () => {
    const a = await seller('ada');
    await releasedOrder(a.shop, 300_000);
    const m = await seller('mismatch', { bankName: 'JOHN DOE' });
    await releasedOrder(m.shop, 300_000);
    const run = await createPayoutRun({ ...deps, now: DAY1 });

    const mine = await request(app).get('/api/seller/payouts').set('Cookie', await a.cookie());
    assert.equal(mine.status, 200);
    assert.deepEqual(mine.body.totals[0], { currency: 'NGN', owedMinor: 300_000, inTransitMinor: 0, paidMinor: 0 });
    assert.equal(mine.body.payouts[0].status, 'awaiting_approval');
    assert.equal(mine.body.minimumMinor, 100_000);
    assert.equal(mine.body.payouts[0].attempts, undefined);

    const cookie = await admin();
    const list = await request(app).get('/api/admin/payouts').set('Cookie', cookie);
    assert.equal(list.body.enabled, true);
    assert.equal(list.body.runs[0].payoutCount, 1);
    assert.equal(list.body.accountsToReview[0].resolvedName, 'JOHN DOE');
    const detail = await request(app).get(`/api/admin/payouts/runs/${run.id}`).set('Cookie', cookie);
    assert.equal(detail.body.payouts[0].shop.name, 'ada');
    assert.equal(detail.body.run.held[0].reason, 'name_mismatch');
    assert.match(detail.body.run.held[0].reasonText, /doesn’t match/);
    assert.equal((await request(app).get('/api/admin/payouts').set('Cookie', await a.cookie())).status, 403);
  });
});

describe('test-mode transfer suffix (FLW_TEST_TRANSFER_SUFFIX)', () => {
  const TEST_KEYS = { secretKey: 'FLWSECK_TEST-abc-X', publicKey: 'FLWPUBK_TEST-abc-X', encryptionKey: 'FLWSECK_TEST1234' };
  const saved = { ...env.flutterwave };
  after(() => {
    for (const k of Object.keys(env.flutterwave)) delete env.flutterwave[k];
    Object.assign(env.flutterwave, saved);
  });

  test('added to the reference only when every key is a test key', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    Object.assign(env.flutterwave, TEST_KEYS, { testTransferSuffix: '_PMCKDU_1' });
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    await approve(run);
    const payout = await onlyPayout();
    assert.equal(flw.transferRequests[0].reference, `ticsto-po-${payout.id}-1_PMCKDU_1`);
    flw.setTransferStatus(payout.attempts[0].flutterwaveTransferId, 'SUCCESSFUL');
    await checkProcessingPayouts(deps);
    assert.equal((await onlyPayout()).status, 'paid');
  });

  test('never with a live key', async () => {
    const { shop } = await seller('ada');
    await releasedOrder(shop, 200_000);
    Object.assign(env.flutterwave, TEST_KEYS, { secretKey: 'FLWSECK-live-X', testTransferSuffix: '_PMCK' });
    const run = await createPayoutRun({ ...deps, now: DAY1 });
    await approve(run);
    assert.match(flw.transferRequests[0].reference, /^ticsto-po-[0-9a-f]{24}-1$/);
  });
});
