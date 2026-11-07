import { clearDb, fakeFlutterwave, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AdminAction, Category, Dispute, LedgerEntry, Order, Payout, Product, Refund, Shop, User } from '../src/models/index.js';
import { seedCategories } from '../src/services/categorySeed.js';
import { releaseDueEscrow } from '../src/services/escrow.js';
import { clearRateCache } from '../src/services/fx.js';
import { accountBalances, recordTransaction } from '../src/services/ledger.js';
import { createPayoutRun } from '../src/services/payouts.js';
import { hashPassword } from '../src/utils/password.js';

const flw = fakeFlutterwave({ rate: 1500 });
const app = createApp({ authRateLimit: 1000, checkoutRateLimit: 1000, imageStore: { upload() {}, remove() {} }, flutterwave: flw });
const address = { fullName: 'Bola Buyer', phone: '+234 802 000 0000', line1: '5 Allen Avenue', city: 'Ikeja', region: 'Lagos', country: 'NG' };
const DAY = 24 * 60 * 60 * 1000;
const jpeg = (tag = 'a') => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from(`EVIDENCE-${tag}-`.repeat(8))]);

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

// A paid order from "alpha": 2 × $25.50 + $5 shipping at ₦1500 = ₦84,000
// (items ₦76,500, shipping ₦7,500, commission ₦3,825).
async function paidOrder() {
  const owner = await makeUser('alpha@example.com', 'seller');
  const shop = await Shop.create({
    owner: owner._id,
    name: 'alpha store',
    slug: 'alpha',
    country: 'NG',
    status: 'approved',
    // Established shop: the normal escrow timer (the new-seller hold has its own tests).
    newSellerHoldWaived: { at: new Date(), reason: 'Established shop (test setup)' },
    shippingFeeUsdCents: 500,
    payout: { currency: 'NGN', method: 'bank', provider: 'Access Bank', bankCode: '044', accountName: 'Alpha', accountLast4: '1111', review: { status: 'verified' } },
  });
  const cat = await Category.findOne({ slug: 'fashion' });
  const product = await Product.create({ shop: shop._id, category: cat._id, title: 'One', slug: 'one', priceUsdCents: 2550, stock: 10, status: 'approved', images: [{ url: 'https://images.test/x.jpg', publicId: 'x' }] });
  await makeUser('buyer@example.com');
  const buyer = await login('buyer@example.com');
  const items = [{ productId: product.id, qty: 2 }];
  const q = await request(app).post('/api/cart/quote').set('Cookie', buyer).send({ items, country: 'NG' });
  const { body } = await request(app).post('/api/checkout').set('Cookie', buyer).send({ items, address, expectedTotalCents: q.body.quote.totalCents });
  flw.addTransaction({ id: 8001, tx_ref: `ticsto-${body.checkout.checkoutId}-1`, status: 'successful', currency: 'NGN', amount: body.checkout.charge.totalMinor / 100, app_fee: 0 });
  await request(app).post(`/api/checkout/${body.checkout.checkoutId}/verify`).set('Cookie', buyer).send({ transactionId: 8001 });
  const order = await Order.findOne({ checkoutId: body.checkout.checkoutId });
  await makeUser('admin@example.com', 'admin');
  return { order, shop, buyer, seller: await login('alpha@example.com'), admin: await login('admin@example.com') };
}

async function disputed() {
  const ctx = await paidOrder();
  await request(app).post(`/api/seller/orders/${ctx.order.id}/ship`).set('Cookie', ctx.seller).send({});
  await request(app).post(`/api/orders/${ctx.order.id}/dispute`).set('Cookie', ctx.buyer).send({ reason: 'damaged', description: 'The fabric arrived torn.' });
  const dispute = await Dispute.findOne({ order: ctx.order._id });
  return { ...ctx, dispute };
}

const decide = (ctx, body) => request(app).post(`/api/admin/disputes/${ctx.dispute.id}/decide`).set('Cookie', ctx.admin).send(body);
const entries = async (order, account) => LedgerEntry.find({ order: order._id, ...(account && { account }) }).lean();
async function assertBalanced() {
  for (const [tx, list] of Map.groupBy(await LedgerEntry.find().lean(), (e) => e.transactionId)) {
    const sum = (d) => list.filter((e) => e.direction === d).reduce((n, e) => n + e.amountMinor, 0);
    assert.equal(sum('debit'), sum('credit'), `${tx} balances`);
  }
}
const owed = async (shop) => {
  const [b] = await accountBalances({ shop: shop._id, account: 'seller_payable' });
  return b ? 0 - b.balanceMinor : 0;
};

describe('taking part in a dispute', () => {
  test('buyer, seller and admin see it; the seller has 3 days and the first reply is noted; others can’t see it', async () => {
    const ctx = await disputed();
    assert.equal(ctx.dispute.sellerRespondBy.getTime() - ctx.dispute.createdAt.getTime() <= 3 * DAY + 1000, true);
    for (const cookie of [ctx.buyer, ctx.seller, ctx.admin]) assert.equal((await request(app).get(`/api/disputes/${ctx.dispute.id}`).set('Cookie', cookie)).status, 200);
    await makeUser('stranger@example.com');
    assert.equal((await request(app).get(`/api/disputes/${ctx.dispute.id}`).set('Cookie', await login('stranger@example.com'))).status, 404);

    const reply = await request(app).post(`/api/disputes/${ctx.dispute.id}/messages`).set('Cookie', ctx.seller).send({ body: 'It was fine when I posted it.' });
    assert.equal(reply.status, 201);
    assert.ok(reply.body.dispute.sellerRespondedAt);
    await request(app).post(`/api/disputes/${ctx.dispute.id}/messages`).set('Cookie', ctx.admin).send({ body: 'Please both send photos.' });
    const seen = await request(app).get(`/api/disputes/by-order/${ctx.order.id}`).set('Cookie', ctx.buyer);
    assert.deepEqual(seen.body.dispute.messages.map((m) => m.role), ['seller', 'admin']);
    assert.equal(seen.body.dispute.resolution, null);
  });

  test('evidence: photos or PDFs, private, at most 5 per person', async () => {
    const ctx = await disputed();
    const upload = (cookie, files, type = 'image/jpeg') => {
      const r = request(app).post(`/api/disputes/${ctx.dispute.id}/evidence`).set('Cookie', cookie).field('caption', 'Torn edge');
      files.forEach((f, i) => r.attach('files', f, { filename: `p${i}.jpg`, contentType: type }));
      return r;
    };
    const ok = await upload(ctx.buyer, [jpeg('1'), jpeg('2')]);
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.dispute.evidence.length, 2);
    assert.equal((await upload(ctx.buyer, [jpeg('3'), jpeg('4'), jpeg('5'), jpeg('6')])).status, 400, 'over 5');
    assert.equal((await upload(ctx.buyer, [Buffer.from('not an image at all')], 'text/plain')).status, 400);
    assert.equal((await upload(ctx.seller, [jpeg('s')])).status, 201, 'the seller has their own 5');

    const id = ok.body.dispute.evidence[0].id;
    const file = await request(app).get(`/api/disputes/${ctx.dispute.id}/evidence/${id}`).set('Cookie', ctx.seller);
    assert.equal(file.status, 200);
    assert.equal(file.headers['content-type'], 'image/jpeg');
    assert.equal(file.headers['cache-control'], 'no-store, private');
    assert.ok(!JSON.stringify(ok.body).includes('storageKey'));
    await makeUser('stranger@example.com');
    assert.equal((await request(app).get(`/api/disputes/${ctx.dispute.id}/evidence/${id}`).set('Cookie', await login('stranger@example.com'))).status, 404);
  });
});

describe('admin decisions', () => {
  test('a frozen payment is never released by the timer', async () => {
    const ctx = await disputed();
    assert.equal(await releaseDueEscrow(new Date(Date.now() + 60 * DAY)), 0);
    assert.equal((await Order.findById(ctx.order._id)).escrow.status, 'frozen');
  });

  test('every decision needs a typed reason', async () => {
    const ctx = await disputed();
    assert.equal((await decide(ctx, { outcome: 'release_to_seller' })).status, 400);
    assert.equal((await decide(ctx, { outcome: 'release_to_seller', reason: 'ok' })).status, 400, 'too short');
    assert.equal((await Order.findById(ctx.order._id)).escrow.status, 'frozen');
  });

  test('release to the seller: paid at once, once, and logged', async () => {
    const ctx = await disputed();
    const res = await decide(ctx, { outcome: 'release_to_seller', reason: 'Photos show it arrived intact' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const order = await Order.findById(ctx.order._id);
    assert.deepEqual([order.status, order.escrow.status, order.escrow.releaseReason], ['completed', 'released', 'dispute_resolved']);
    assert.equal(await owed(ctx.shop), order.charge.sellerNetMinor);
    assert.equal((await decide(ctx, { outcome: 'refund_full', reason: 'Changed my mind here' })).status, 409, 'decided once');
    const log = await AdminAction.findOne({ action: 'dispute_decided' });
    assert.equal(log.reason, 'Photos show it arrived intact');
    assert.equal((await request(app).post(`/api/disputes/${ctx.dispute.id}/messages`).set('Cookie', ctx.buyer).send({ body: 'More' })).status, 409);
    await assertBalanced();
  });

  test('full refund: recorded as owed to the buyer, then sent with Flutterwave’s reference; no commission, nothing to pay out', async () => {
    const ctx = await disputed();
    assert.equal((await decide(ctx, { outcome: 'refund_full', reason: 'Arrived torn, seller agreed' })).status, 200);
    const order = await Order.findById(ctx.order._id);
    assert.deepEqual([order.status, order.escrow.status], ['refunded', 'refunded']);
    const refund = await Refund.findOne({ order: order._id });
    assert.deepEqual([refund.kind, refund.status, refund.amountMinor], ['dispute', 'owed', 8_400_000]);
    assert.equal((await entries(order, 'platform_revenue')).length, 0);
    assert.equal(await owed(ctx.shop), 0);

    const owedList = await request(app).get('/api/admin/refunds').set('Cookie', ctx.admin);
    assert.equal(owedList.body.refunds[0].id, refund.id);
    assert.equal((await request(app).post(`/api/admin/refunds/${refund.id}/sent`).set('Cookie', ctx.admin).send({ reason: 'Refunded in the dashboard' })).status, 400, 'needs the reference');
    const sent = await request(app).post(`/api/admin/refunds/${refund.id}/sent`).set('Cookie', ctx.admin).send({ flutterwaveRef: 'FLW-RF-123', reason: 'Refunded in the dashboard' });
    assert.equal(sent.status, 200);
    assert.equal((await request(app).post(`/api/admin/refunds/${refund.id}/sent`).set('Cookie', ctx.admin).send({ flutterwaveRef: 'FLW-RF-123', reason: 'Refunded in the dashboard' })).status, 409);
    const out = await LedgerEntry.findOne({ account: 'refunds', direction: 'credit' });
    assert.equal(out.amountMinor, 8_400_000);
    assert.ok(await AdminAction.exists({ action: 'refund_sent' }));
    const buyerView = await request(app).get(`/api/disputes/${ctx.dispute.id}`).set('Cookie', ctx.buyer);
    assert.equal(buyerView.body.dispute.refunds[0].status, 'sent');
    assert.equal(buyerView.body.dispute.resolution.reason, undefined, 'the admin’s reason is for admins');
    await assertBalanced();
  });

  test('partial refund: commission only on the items the seller keeps; the rest is paid out', async () => {
    const ctx = await disputed();
    assert.equal((await decide(ctx, { outcome: 'refund_partial', refundMinor: 0, reason: 'Partly damaged' })).status, 400);
    assert.equal((await decide(ctx, { outcome: 'refund_partial', refundMinor: 8_400_000, reason: 'Partly damaged' })).status, 400, 'that’s a full refund');
    const res = await decide(ctx, { outcome: 'refund_partial', refundMinor: 1_000_000, reason: 'One piece damaged' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const order = await Order.findById(ctx.order._id);
    assert.equal(order.status, 'partially_refunded');
    // Items ₦76,500 − ₦10,000 = ₦66,500 kept: commission 5% = ₦3,325; net ₦66,500 + ₦7,500 − ₦3,325.
    assert.deepEqual({ ...order.settlement }, { refundMinor: 1_000_000, keptItemsMinor: 6_650_000, commissionMinor: 332_500, sellerNetMinor: 7_067_500 });
    assert.equal((await entries(order, 'platform_revenue'))[0].amountMinor, 332_500);
    assert.equal(await owed(ctx.shop), 7_067_500);
    const run = await createPayoutRun({ flutterwave: flw });
    assert.equal((await Payout.findOne({ run: run._id })).amountMinor, 7_067_500);
    await assertBalanced();
  });
});

describe('refunds outside disputes', () => {
  test('paid after the stock sold out: the whole order is refunded from escrow and the flag resolved', async () => {
    const ctx = await paidOrder();
    await Order.updateOne({ _id: ctx.order._id }, { $push: { flags: { type: 'refund_needed', reason: 'Sold out' } } });
    const flag = (await Order.findById(ctx.order._id)).flags[0];
    const res = await request(app).post(`/api/admin/orders/${ctx.order.id}/refund`).set('Cookie', ctx.admin).send({ flagId: flag.id, reason: 'Item sold out before payment' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const order = await Order.findById(ctx.order._id);
    assert.deepEqual([order.status, order.escrow.status, Boolean(order.flags[0].resolvedAt)], ['refunded', 'refunded', true]);
    assert.equal(res.body.refund.kind, 'sold_out');
    await assertBalanced();
  });

  test('a payment that isn’t part of the order (paid twice) is received and owed back, once', async () => {
    const ctx = await paidOrder();
    await Order.updateOne({ _id: ctx.order._id }, { $push: { flags: { type: 'duplicate_payment', reason: 'Paid twice', amountMinor: 8_400_000, currency: 'NGN', flwTransactionId: '9999' } } });
    const flag = (await Order.findById(ctx.order._id)).flags[0];
    const send = () => request(app).post(`/api/admin/orders/${ctx.order.id}/refund`).set('Cookie', ctx.admin).send({ flagId: flag.id, reason: 'Second payment refunded' });
    assert.equal((await send()).status, 201);
    assert.equal((await send()).status, 409);
    const inflow = await LedgerEntry.findOne({ type: 'unmatched_payment' });
    assert.deepEqual([inflow.account, inflow.direction, inflow.amountMinor], ['buyer_payments', 'debit', 8_400_000]);
    assert.equal((await Order.findById(ctx.order._id)).status, 'paid', 'the order itself is unaffected');
    await assertBalanced();
  });

  async function completedOrder() {
    const ctx = await paidOrder();
    await request(app).post(`/api/seller/orders/${ctx.order.id}/ship`).set('Cookie', ctx.seller).send({});
    await releaseDueEscrow(new Date(Date.now() + 15 * DAY));
    return ctx;
  }

  test('on a completed order: reduces what the seller is owed and TICSTO’s commission', async () => {
    const ctx = await completedOrder();
    const refundIt = (body) => request(app).post(`/api/admin/orders/${ctx.order.id}/refund`).set('Cookie', ctx.admin).send(body);
    assert.equal((await refundIt({ amountMinor: 1_000_000 })).status, 400, 'reason required');
    assert.equal((await refundIt({ amountMinor: 9_000_000, reason: 'Chargeback from the bank' })).status, 400, 'more than the order');
    const res = await refundIt({ amountMinor: 1_000_000, reason: 'Chargeback from the bank' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const order = await Order.findById(ctx.order._id);
    assert.equal(order.status, 'partially_refunded');
    assert.equal(order.settlement.sellerNetMinor, 7_067_500);
    assert.equal(await owed(ctx.shop), 7_067_500);
    const log = await AdminAction.findOne({ action: 'refund_recorded' });
    assert.equal(log.reason, 'Chargeback from the bank');
    await assertBalanced();
  });

  test('if the seller was already paid, the admin is warned; confirming leaves a debt taken from the next payout', async () => {
    const ctx = await completedOrder();
    // The seller was paid out for this order.
    await recordTransaction(
      'test-paid-out',
      [
        { type: 'payout_sent', account: 'seller_payable', direction: 'debit', amountMinor: 8_032_500 },
        { type: 'payout_sent', account: 'seller_paid', direction: 'credit', amountMinor: 8_032_500 },
      ],
      { shop: ctx.shop._id, currency: 'NGN' }
    );
    await Order.updateOne({ _id: ctx.order._id }, { payout: ctx.order._id }); // already in a payout
    const refundIt = (extra = {}) => request(app).post(`/api/admin/orders/${ctx.order.id}/refund`).set('Cookie', ctx.admin).send({ amountMinor: 1_000_000, reason: 'Chargeback from the bank', ...extra });

    const warn = await refundIt();
    assert.equal(warn.status, 409);
    assert.match(warn.body.error.message, /already been paid/);
    assert.ok(warn.body.error.fields.confirmNegative);
    assert.equal(await Refund.countDocuments(), 0, 'nothing recorded without confirming');

    assert.equal((await refundIt({ confirmNegative: true })).status, 201);
    assert.equal(await owed(ctx.shop), -965_000, 'seller owes ₦9,650');

    // A new order: the debt comes out of the next payout.
    const next = await Order.create({ ...ctx.order.toObject(), _id: undefined, orderNumber: 'TIC-261104-NEXT01', payout: null, settlement: undefined, status: 'completed', escrow: { status: 'released', releasedAt: new Date() } });
    await recordTransaction(`release:${next._id}`, [
      { type: 'escrow_release', account: 'escrow', direction: 'debit', amountMinor: 8_032_500 },
      { type: 'escrow_release', account: 'seller_payable', direction: 'credit', amountMinor: 8_032_500 },
    ], { shop: ctx.shop._id, currency: 'NGN', order: next._id });
    const run = await createPayoutRun({ flutterwave: flw });
    assert.equal((await Payout.findOne({ run: run._id })).amountMinor, 8_032_500 - 965_000);
    await assertBalanced();
  });

  test('orders under dispute are refunded through the dispute, not here', async () => {
    const ctx = await disputed();
    const res = await request(app).post(`/api/admin/orders/${ctx.order.id}/refund`).set('Cookie', ctx.admin).send({ amountMinor: 100, reason: 'Trying the wrong way' });
    assert.equal(res.status, 409);
    assert.match(res.body.error.message, /dispute/);
  });
});

describe('lists', () => {
  test('admins see open disputes oldest first; sellers see disputes on their orders', async () => {
    const ctx = await disputed();
    const admin = await request(app).get('/api/admin/disputes').set('Cookie', ctx.admin);
    assert.equal(admin.body.disputes[0].id, ctx.dispute.id);
    const seller = await request(app).get('/api/seller/disputes').set('Cookie', ctx.seller);
    assert.equal(seller.body.disputes[0].id, ctx.dispute.id);
    assert.equal((await request(app).get('/api/admin/disputes').set('Cookie', ctx.buyer)).status, 403);
  });
});
