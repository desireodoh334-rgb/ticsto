import { clearDb, dbUri, fakeFlutterwave, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Category, Dispute, LedgerEntry, Order, Product, Refund, Shop, User } from '../src/models/index.js';
import { seedCategories } from '../src/services/categorySeed.js';
import { releaseDueEscrow } from '../src/services/escrow.js';
import { clearRateCache } from '../src/services/fx.js';
import { confirmPayment } from '../src/services/payments.js';
import { markRefundSent, recordOrderRefund } from '../src/services/refunds.js';
import { decideDispute } from '../src/services/disputes.js';
import { lastEscrowCheck, runEscrowCheck } from '../src/jobs/reconciliation.js';
import { detectTransactionSupport } from '../src/config/transactions.js';
import { hashPassword } from '../src/utils/password.js';

// Every money movement is all-or-nothing: an order changing state and its
// ledger entries are saved together or not at all, and a repeat (a webhook
// sent twice, a double-click, a job re-run) books nothing twice.

const flw = fakeFlutterwave({ rate: 1500 });
const app = createApp({ authRateLimit: 1000, checkoutRateLimit: 1000, imageStore: { upload() {}, remove() {} }, flutterwave: flw });
const address = { fullName: 'Bola Buyer', phone: '+234 802 000 0000', line1: '5 Allen Avenue', city: 'Ikeja', region: 'Lagos', country: 'NG' };
const DAY = 24 * 60 * 60 * 1000;
const run = promisify(execFile);

before(startDb);
after(stopDb);
beforeEach(async () => {
  await clearDb();
  await seedCategories();
  clearRateCache();
  flw.transactions.clear();
});

async function makeUser(email, role = 'buyer') {
  return User.create({ name: email.split('@')[0], email, country: 'NG', role, passwordHash: await hashPassword('password123') });
}
const login = async (email) => sessionCookie(await request(app).post('/api/auth/login').send({ email, password: 'password123' }));

// A checkout waiting for payment (₦84,000), and Flutterwave's successful
// transaction for it, not yet confirmed.
async function unpaidCheckout() {
  const owner = await makeUser('alpha@example.com', 'seller');
  const shop = await Shop.create({ owner: owner._id, name: 'alpha store', slug: 'alpha', country: 'NG', status: 'approved', shippingFeeUsdCents: 500 });
  const cat = await Category.findOne({ slug: 'fashion' });
  const product = await Product.create({ shop: shop._id, category: cat._id, title: 'One', slug: 'one', priceUsdCents: 2550, stock: 10, status: 'approved', images: [{ url: 'https://images.test/x.jpg', publicId: 'x' }] });
  await makeUser('buyer@example.com');
  const buyer = await login('buyer@example.com');
  const items = [{ productId: product.id, qty: 2 }];
  const q = await request(app).post('/api/cart/quote').set('Cookie', buyer).send({ items, country: 'NG' });
  const { body } = await request(app).post('/api/checkout').set('Cookie', buyer).send({ items, address, expectedTotalCents: q.body.quote.totalCents });
  const checkoutId = body.checkout.checkoutId;
  flw.addTransaction({ id: 8001, tx_ref: `ticsto-${checkoutId}-1`, status: 'successful', currency: 'NGN', amount: body.checkout.charge.totalMinor / 100, app_fee: 1200 });
  return { checkoutId, shop, product, buyer };
}

async function paidOrder() {
  const ctx = await unpaidCheckout();
  await confirmPayment(8001, flw);
  await makeUser('admin@example.com', 'admin');
  const admin = await User.findOne({ email: 'admin@example.com' });
  return { ...ctx, order: await Order.findOne({ checkoutId: ctx.checkoutId }), admin };
}

// A shipped order whose escrow is due for release.
async function dueOrder() {
  const ctx = await paidOrder();
  await Order.updateOne({ _id: ctx.order._id }, { status: 'shipped', shippedAt: new Date(), 'escrow.autoReleaseAt': new Date(Date.now() - 1000) });
  return ctx;
}

// Makes the ledger write fail once: before anything is inserted, or right
// after the entries were inserted (the other writes of the movement then have
// to disappear with them).
function crashLedger(when) {
  const original = LedgerEntry.insertMany;
  LedgerEntry.insertMany = async function (...args) {
    LedgerEntry.insertMany = original;
    if (when === 'after') await original.apply(this, args);
    throw new Error('simulated crash');
  };
  return () => (LedgerEntry.insertMany = original);
}

const txIds = async (filter = {}) => [...new Set((await LedgerEntry.find(filter).lean()).map((e) => e.transactionId))].sort();
const count = (filter = {}) => LedgerEntry.countDocuments(filter);

describe('the test database runs transactions', () => {
  test('a one-node replica set, as on Atlas', async () => {
    assert.equal(await detectTransactionSupport(), true);
  });
});

describe('a failure part-way saves nothing', () => {
  for (const when of ['before', 'after']) {
    test(`payment: a crash ${when} the ledger write leaves the order unpaid and the ledger empty; the retry books it once`, async () => {
      const { checkoutId, product } = await unpaidCheckout();
      const restore = crashLedger(when);
      await assert.rejects(confirmPayment(8001, flw), /simulated crash/);
      restore();
      const order = await Order.findOne({ checkoutId });
      assert.deepEqual([order.status, order.payment.status, order.escrow.status, order.reservation.status], ['pending_payment', 'pending', 'pending', 'held']);
      assert.equal(order.statusHistory.some((h) => h.status === 'paid'), false);
      assert.equal(await count(), 0);
      assert.equal((await Product.findById(product._id)).stock, 8, 'stock still reserved, not taken twice');

      assert.equal((await confirmPayment(8001, flw)).status, 'paid');
      const paid = await Order.findOne({ checkoutId });
      assert.deepEqual([paid.status, paid.escrow.status, paid.reservation.status], ['paid', 'held', 'consumed']);
      assert.deepEqual(await txIds(), [`fee:${paid._id}`, `payment:${paid._id}`]);
    });

    test(`escrow release: a crash ${when} the ledger write leaves the escrow held; the next run releases it once`, async () => {
      const { order } = await dueOrder();
      const restore = crashLedger(when);
      await assert.rejects(releaseDueEscrow(), /simulated crash/);
      restore();
      const held = await Order.findById(order._id);
      assert.deepEqual([held.status, held.escrow.status], ['shipped', 'held']);
      assert.equal(await count({ transactionId: `release:${order._id}` }), 0);

      assert.equal(await releaseDueEscrow(), 1);
      assert.equal((await Order.findById(order._id)).escrow.status, 'released');
      assert.equal(await count({ transactionId: `release:${order._id}` }), 3);
    });
  }

  test('dispute decision: a crash after the refund entry undoes the decision, the order change and the refund', async () => {
    const { order, admin, buyer } = await paidOrder();
    await request(app).post(`/api/orders/${order.id}/dispute`).set('Cookie', buyer).send({ reason: 'damaged', description: 'The fabric arrived torn.' });
    const dispute = await Dispute.findOne({ order: order._id });
    const restore = crashLedger('after');
    await assert.rejects(decideDispute(dispute._id, admin, { outcome: 'refund_partial', refundMinor: 1_000_000, reason: 'One item torn' }), /simulated crash/);
    restore();
    assert.equal((await Dispute.findById(dispute._id)).isOpen, true, 'still open, can be decided again');
    assert.equal((await Order.findById(order._id)).escrow.status, 'frozen');
    assert.equal(await Refund.countDocuments(), 0);
    assert.deepEqual(await txIds(), [`fee:${order._id}`, `payment:${order._id}`]);
  });
});

describe('a repeat books nothing twice and is not an error', () => {
  test('the payment webhook and redirect, repeated and at the same time: one payment entry', async () => {
    const { checkoutId } = await unpaidCheckout();
    const results = await Promise.all([confirmPayment(8001, flw), confirmPayment(8001, flw), confirmPayment(8001, flw, { checkoutId })]);
    assert.deepEqual(results.map((r) => r.status), ['paid', 'paid', 'paid']);
    const webhook = () => request(app).post('/api/payments/flutterwave/webhook').set('verif-hash', 'test-webhook-hash').send({ event: 'charge.completed', data: { id: 8001 } });
    for (const res of await Promise.all([webhook(), webhook()])) assert.equal(res.status, 200);
    const order = await Order.findOne({ checkoutId });
    assert.equal(await count({ transactionId: `payment:${order._id}` }), 2);
    assert.equal(await count({ transactionId: `fee:${order._id}` }), 2);
    assert.equal(await count(), 4);
    assert.equal(order.statusHistory.filter((h) => h.status === 'paid').length, 1);
  });

  test('the release job run twice at once, then again: one release entry', async () => {
    const { order } = await dueOrder();
    const [a, b] = await Promise.all([releaseDueEscrow(), releaseDueEscrow()]);
    assert.equal(a + b, 1);
    assert.equal(await releaseDueEscrow(), 0);
    assert.equal(await count({ transactionId: `release:${order._id}` }), 3);
  });

  test('a refund submitted twice (double-click, at once and one after the other): one refund, one entry', async () => {
    const { order, admin } = await dueOrder();
    await releaseDueEscrow();
    const body = { amountMinor: 500_000, reason: 'Chargeback on one item', requestId: 'req-refund-0001' };
    const [a, b] = await Promise.all([recordOrderRefund(order._id, admin, body), recordOrderRefund(order._id, admin, body)]);
    const c = await recordOrderRefund(order._id, admin, body);
    assert.equal(String(a._id), String(b._id));
    assert.equal(String(a._id), String(c._id));
    assert.equal(await Refund.countDocuments(), 1);
    assert.equal(await count({ transactionId: `refund:${a._id}` }), 3);
    assert.equal((await Order.findById(order._id)).settlement.refundMinor, 500_000, 'refunded once');

    const sent = { flutterwaveRef: 'FLW-RF-1', reason: 'Refunded in the dashboard', requestId: 'req-sent-0001' };
    await Promise.all([markRefundSent(a._id, admin, sent), markRefundSent(a._id, admin, sent)]);
    assert.equal((await markRefundSent(a._id, admin, sent)).status, 'sent');
    assert.equal(await count({ transactionId: `refund-sent:${a._id}` }), 2);

    // Over HTTP too: the repeat answers like the first.
    const cookie = await login('admin@example.com');
    const again = { amountMinor: 100_000, reason: 'Second chargeback', requestId: 'req-refund-0002' };
    const first = await request(app).post(`/api/admin/orders/${order.id}/refund`).set('Cookie', cookie).send(again);
    const second = await request(app).post(`/api/admin/orders/${order.id}/refund`).set('Cookie', cookie).send(again);
    assert.deepEqual([first.status, second.status], [201, 201]);
    assert.equal(first.body.refund.id, second.body.refund.id);
    assert.equal(await Refund.countDocuments(), 2);
  });

  test('a dispute decided twice with the same request: one refund, one set of entries', async () => {
    const { order, admin, buyer } = await paidOrder();
    await request(app).post(`/api/orders/${order.id}/dispute`).set('Cookie', buyer).send({ reason: 'damaged', description: 'The fabric arrived torn.' });
    const dispute = await Dispute.findOne({ order: order._id });
    const body = { outcome: 'refund_full', reason: 'Arrived torn', requestId: 'req-decide-0001' };
    await Promise.all([decideDispute(dispute._id, admin, body), decideDispute(dispute._id, admin, body)]);
    const repeat = await decideDispute(dispute._id, admin, body);
    assert.equal(repeat.dispute.resolution.outcome, 'refund_full');
    assert.equal(await Refund.countDocuments(), 1);
    assert.equal(await count({ type: 'refund' }), 2);
    // A different decision is still refused.
    await assert.rejects(decideDispute(dispute._id, admin, { outcome: 'release_to_seller', reason: 'Changed my mind', requestId: 'req-decide-0002' }), { status: 409 });
  });
});

describe('reconciliation', () => {
  // An order marked released by hand, with no release entry.
  async function brokenOrder() {
    const { order } = await paidOrder();
    await Order.updateOne({ _id: order._id }, { status: 'completed', 'escrow.status': 'released', 'escrow.releasedAt': new Date(Date.now() - DAY) });
    return order;
  }

  test('the daily check logs a clear error, flags the dashboard and changes nothing', async () => {
    const order = await brokenOrder();
    const before = await count();
    const errors = [];
    const original = console.error;
    console.error = (msg) => errors.push(String(msg));
    try {
      const found = await runEscrowCheck();
      assert.deepEqual(found.map((m) => [m.orderNumber, m.issue]), [[order.orderNumber, 'missing_release']]);
    } finally {
      console.error = original;
    }
    assert.match(errors.join('\n'), new RegExp(`ESCROW MISMATCH: 1 order don’t match the ledger: ${order.orderNumber} \\(missing_release\\)`));
    assert.equal(await count(), before, 'never fixed automatically');
    assert.equal(lastEscrowCheck().mismatches.length, 1);

    await makeUser('admin2@example.com', 'admin');
    const dash = await request(app).get('/api/admin/dashboard').set('Cookie', await login('admin2@example.com'));
    assert.equal(dash.body.checks.escrowMismatchedOrders, 1);
  });

  test('npm run check:escrow writes nothing without --fix, and fixes with it', async () => {
    const order = await brokenOrder();
    const before = await count();
    const env = { ...process.env, MONGO_URI: dbUri() };
    const dry = await run('node', ['scripts/check-escrow.js'], { env });
    assert.match(dry.stdout, new RegExp(`${order.orderNumber}.*missing from the ledger`));
    assert.match(dry.stdout, /Run with --fix/);
    assert.equal(await count(), before);

    const fixed = await run('node', ['scripts/check-escrow.js', '--fix'], { env });
    assert.match(fixed.stdout, /Wrote the missing ledger entries for 1 order/);
    assert.equal(await count({ transactionId: `release:${order._id}` }), 3);
    assert.deepEqual(await runEscrowCheck(), []);
  });
});
