import { clearDb, fakeFlutterwave, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Category, Dispute, LedgerEntry, Order, Product, Shop, User } from '../src/models/index.js';
import { seedCategories } from '../src/services/categorySeed.js';
import { releaseDueEscrow } from '../src/services/escrow.js';
import { clearRateCache } from '../src/services/fx.js';
import { accountBalances } from '../src/services/ledger.js';
import { hashPassword } from '../src/utils/password.js';

const flw = fakeFlutterwave({ rate: 1500 });
const app = createApp({ authRateLimit: 1000, checkoutRateLimit: 1000, imageStore: { upload() {}, remove() {} }, flutterwave: flw });
const address = { fullName: 'Bola Buyer', phone: '+234 802 000 0000', line1: '5 Allen Avenue', city: 'Ikeja', region: 'Lagos', country: 'NG' };
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

before(startDb);
after(stopDb);
beforeEach(async () => {
  await clearDb();
  await seedCategories();
  clearRateCache();
  flw.transactions.clear();
});

async function makeUser(email, role = 'buyer') {
  return User.create({ name: email, email, country: 'NG', role, passwordHash: await hashPassword('password123') });
}
const login = async (email) => sessionCookie(await request(app).post('/api/auth/login').send({ email, password: 'password123' }));

async function makeShop(slug, shippingFeeUsdCents) {
  const owner = await makeUser(`${slug}@example.com`, 'seller');
  // Established shops: these tests cover the normal escrow timer (the new-seller hold has its own tests).
  return Shop.create({ owner: owner.id, name: `${slug} store`, slug, country: 'NG', status: 'approved', shippingFeeUsdCents, newSellerHoldWaived: { at: new Date(), reason: 'Established shop (test setup)' } });
}
async function makeProduct(shop, title, price) {
  const cat = await Category.findOne({ slug: 'fashion' });
  return Product.create({ shop: shop.id, category: cat.id, title, slug: title.toLowerCase(), priceUsdCents: price, stock: 10, status: 'approved', images: [{ url: 'https://images.test/x.jpg', publicId: 'x' }] });
}

// A paid checkout: alpha 2 × $25.50 + $5 shipping, beta 1 × $10 + $3 shipping, at ₦1500.
async function paidCheckout() {
  const alphaShop = await makeShop('alpha', 500);
  const betaShop = await makeShop('beta', 300);
  const p1 = await makeProduct(alphaShop, 'One', 2550);
  const p2 = await makeProduct(betaShop, 'Two', 1000);
  await makeUser('buyer@example.com');
  const buyer = await login('buyer@example.com');
  const items = [{ productId: p1.id, qty: 2 }, { productId: p2.id, qty: 1 }];
  const q = await request(app).post('/api/cart/quote').set('Cookie', buyer).send({ items, country: 'NG' });
  const { body } = await request(app).post('/api/checkout').set('Cookie', buyer).send({ items, address, expectedTotalCents: q.body.quote.totalCents });
  const { checkout } = body;
  flw.addTransaction({ id: 7001, tx_ref: `ticsto-${checkout.checkoutId}-1`, status: 'successful', currency: 'NGN', amount: checkout.charge.totalMinor / 100, app_fee: 1500 });
  const v = await request(app).post(`/api/checkout/${checkout.checkoutId}/verify`).set('Cookie', buyer).send({ transactionId: 7001 });
  assert.equal(v.body.result, 'paid');
  const orders = await Order.find({ checkoutId: checkout.checkoutId }).populate('shop');
  return {
    buyer,
    checkout,
    alpha: orders.find((o) => o.shop.slug === 'alpha'),
    beta: orders.find((o) => o.shop.slug === 'beta'),
    alphaSeller: await login('alpha@example.com'),
    betaSeller: await login('beta@example.com'),
  };
}

const ship = (cookie, order, body = {}) => request(app).post(`/api/seller/orders/${order.id}/ship`).set('Cookie', cookie).send(body);
const confirm = (cookie, order) => request(app).post(`/api/orders/${order.id}/confirm-delivery`).set('Cookie', cookie);
const dispute = (cookie, order) => request(app).post(`/api/orders/${order.id}/dispute`).set('Cookie', cookie).send({ reason: 'not_received', description: 'Nothing has arrived yet.' });
const entries = (order) => LedgerEntry.find({ order: order._id }).lean();

async function assertBalanced() {
  const all = await LedgerEntry.find().lean();
  const byTx = Map.groupBy(all, (e) => e.transactionId);
  for (const [tx, list] of byTx) {
    const sum = (d) => list.filter((e) => e.direction === d).reduce((n, e) => n + e.amountMinor, 0);
    assert.equal(sum('debit'), sum('credit'), `${tx} balances`);
  }
}

describe('ledger', () => {
  test('payment: money in to escrow, and Flutterwave’s fee paid by TICSTO, all balanced', async () => {
    const { alpha, beta } = await paidCheckout();
    const a = await entries(alpha);
    const total = alpha.charge.totalMinor;
    assert.deepEqual(
      a.filter((e) => e.transactionId === `payment:${alpha.id}`).map((e) => [e.account, e.direction, e.amountMinor]).sort(),
      [['buyer_payments', 'debit', total], ['escrow', 'credit', total]].sort()
    );
    const fees = [...a, ...(await entries(beta))].filter((e) => e.type === 'processor_fee' && e.direction === 'debit');
    assert.equal(fees.reduce((n, e) => n + e.amountMinor, 0), 150_000, 'the whole ₦1,500 fee');
    assert.ok(a.every((e) => e.currency === 'NGN'));
    await assertBalanced();
  });

  test('checking the payment again, or the webhook, records nothing twice', async () => {
    const { buyer, checkout } = await paidCheckout();
    const before = await LedgerEntry.countDocuments();
    await request(app).post(`/api/checkout/${checkout.checkoutId}/verify`).set('Cookie', buyer).send({ transactionId: 7001 });
    await request(app).post('/api/payments/flutterwave/webhook').set('verif-hash', 'test-webhook-hash').send({ event: 'charge.completed', data: { id: 7001 } });
    assert.equal(await LedgerEntry.countDocuments(), before);
  });

  test('entries can’t be edited or deleted', async () => {
    await paidCheckout();
    const e = await LedgerEntry.findOne();
    await assert.rejects(LedgerEntry.updateOne({ _id: e._id }, { amountMinor: 1 }), /append-only/);
    await assert.rejects(LedgerEntry.deleteOne({ _id: e._id }), /append-only/);
    e.amountMinor = 1;
    await assert.rejects(e.save(), /append-only/);
  });
});

describe('seller orders', () => {
  test('a seller sees only their own paid orders, with the address and what they’ll receive', async () => {
    const { alphaSeller, alpha } = await paidCheckout();
    const res = await request(app).get('/api/seller/orders').set('Cookie', alphaSeller);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.orders.map((o) => o.id), [alpha.id]);
    const [o] = res.body.orders;
    assert.equal(o.shippingAddress.line1, '5 Allen Avenue');
    // 5% commission on the items only ($51.00 -> $2.55), at the locked ₦1500 rate.
    assert.equal(o.charge.commissionMinor, 255 * 1500);
    assert.equal(o.charge.sellerNetMinor, (5100 + 500 - 255) * 1500);
  });

  test('unpaid orders aren’t shown to sellers', async () => {
    const shop = await makeShop('gamma', 0);
    const p = await makeProduct(shop, 'Three', 1000);
    await makeUser('b2@example.com');
    const buyer = await login('b2@example.com');
    await request(app).post('/api/checkout').set('Cookie', buyer).send({ items: [{ productId: p.id, qty: 1 }], address, expectedTotalCents: 1000 });
    const res = await request(app).get('/api/seller/orders').set('Cookie', await login('gamma@example.com'));
    assert.deepEqual(res.body.orders, []);
  });

  test('marking shipped starts the 14-day escrow timer and keeps the note', async () => {
    const { alphaSeller, alpha } = await paidCheckout();
    const res = await ship(alphaSeller, alpha, { note: 'GIG Logistics, waybill 12345' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const o = await Order.findById(alpha.id);
    assert.equal(o.status, 'shipped');
    assert.equal(o.tracking.note, 'GIG Logistics, waybill 12345');
    assert.equal(o.escrow.autoReleaseAt.getTime() - o.shippedAt.getTime(), 14 * DAY);
    assert.equal(o.escrow.status, 'held');
    assert.equal((await ship(alphaSeller, alpha)).status, 409, 'already shipped');
  });

  test('a seller can’t ship another shop’s order, or one TICSTO is refunding', async () => {
    const { alphaSeller, beta, betaSeller } = await paidCheckout();
    assert.equal((await ship(alphaSeller, beta)).status, 404);
    await Order.updateOne({ _id: beta._id }, { $push: { flags: { type: 'refund_needed', reason: 'sold out' } } });
    const res = await ship(betaSeller, beta);
    assert.equal(res.status, 409);
    assert.match(res.body.error.message, /refunding/);
  });
});

describe('escrow release', () => {
  test('the buyer confirms delivery: payment held 48 more hours, then released (commission to TICSTO, net to the seller)', async () => {
    const { buyer, alphaSeller, alpha } = await paidCheckout();
    assert.equal((await confirm(buyer, alpha)).status, 409, 'not shipped yet');
    await ship(alphaSeller, alpha);
    const res = await confirm(buyer, alpha);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.order.status, 'delivered');
    assert.equal(res.body.order.canDispute, true, 'still possible during the window');
    assert.equal(res.body.order.canConfirmDelivery, false);
    let o = await Order.findById(alpha.id);
    assert.equal(o.escrow.status, 'held');
    assert.equal(o.escrow.autoReleaseAt.getTime() - o.deliveredAt.getTime(), 48 * HOUR, 'released 48 hours after confirming');
    assert.equal((await entries(alpha)).filter((e) => e.type === 'escrow_release').length, 0, 'nothing released yet');
    assert.equal((await confirm(buyer, alpha)).status, 409, 'only once');

    const confirmedAt = o.deliveredAt.getTime();
    assert.equal(await releaseDueEscrow(new Date(confirmedAt + 47 * HOUR)), 0);
    assert.equal(await releaseDueEscrow(new Date(confirmedAt + 48 * HOUR + 1000)), 1);
    o = await Order.findById(alpha.id);
    assert.deepEqual([o.status, o.escrow.status, o.escrow.releaseReason], ['completed', 'released', 'buyer_confirmed']);

    const rel = (await entries(alpha)).filter((e) => e.transactionId === `release:${alpha.id}`);
    assert.deepEqual(
      rel.map((e) => [e.account, e.direction, e.amountMinor]).sort(),
      [
        ['escrow', 'debit', o.charge.totalMinor],
        ['platform_revenue', 'credit', 255 * 1500],
        ['seller_payable', 'credit', (5100 + 500 - 255) * 1500],
      ].sort()
    );
    await assertBalanced();
    const escrow = (await accountBalances({ order: alpha._id })).find((b) => b.account === 'escrow');
    assert.equal(escrow.balanceMinor, 0, 'nothing left in escrow for this order');
  });

  test('a problem reported within 48 hours of confirming freezes the payment', async () => {
    const { buyer, alphaSeller, alpha } = await paidCheckout();
    await ship(alphaSeller, alpha);
    await confirm(buyer, alpha);
    const res = await dispute(buyer, alpha);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const o = await Order.findById(alpha.id);
    assert.deepEqual([o.status, o.escrow.status], ['disputed', 'frozen']);
    assert.equal(await releaseDueEscrow(new Date(Date.now() + 30 * DAY)), 0);
    assert.equal((await entries(alpha)).filter((e) => e.type === 'escrow_release').length, 0);
  });

  test('after the 48 hours, the payment is released and it’s too late to report here', async () => {
    const { buyer, alphaSeller, alpha } = await paidCheckout();
    await ship(alphaSeller, alpha);
    await confirm(buyer, alpha);
    await releaseDueEscrow(new Date(Date.now() + 49 * HOUR));
    const res = await dispute(buyer, alpha);
    assert.equal(res.status, 409);
    assert.match(res.body.error.message, /already been released/);
  });

  test('the seller sees when they will be paid after the buyer confirms', async () => {
    const { buyer, alphaSeller, alpha } = await paidCheckout();
    await ship(alphaSeller, alpha);
    await confirm(buyer, alpha);
    const [o] = (await request(app).get('/api/seller/orders?status=delivered').set('Cookie', alphaSeller)).body.orders;
    assert.equal(o.status, 'delivered');
    assert.ok(o.deliveredAt);
    assert.equal(new Date(o.escrow.autoReleaseAt).getTime() - new Date(o.deliveredAt).getTime(), 48 * HOUR);
    assert.equal(o.confirmationDisputeHours, 48);
  });

  test('another buyer can’t confirm', async () => {
    const { alphaSeller, alpha } = await paidCheckout();
    await ship(alphaSeller, alpha);
    await makeUser('other@example.com');
    assert.equal((await confirm(await login('other@example.com'), alpha)).status, 404);
  });

  test('escrow releases by itself 14 days after shipping, once', async () => {
    const { alphaSeller, alpha } = await paidCheckout();
    await ship(alphaSeller, alpha);
    const shippedAt = (await Order.findById(alpha.id)).shippedAt.getTime();
    assert.equal(await releaseDueEscrow(new Date(shippedAt + 13 * DAY)), 0);
    assert.equal(await releaseDueEscrow(new Date(shippedAt + 14 * DAY + 1000)), 1);
    assert.equal(await releaseDueEscrow(new Date(shippedAt + 15 * DAY)), 0);
    const o = await Order.findById(alpha.id);
    assert.equal(o.status, 'completed');
    assert.equal(o.escrow.releaseReason, 'auto');
    assert.equal((await entries(alpha)).filter((e) => e.type === 'commission').length, 1);
  });

  test('the buyer confirming while the timer fires releases once', async () => {
    const { buyer, alphaSeller, alpha } = await paidCheckout();
    await ship(alphaSeller, alpha);
    await Promise.all([confirm(buyer, alpha), releaseDueEscrow(new Date(Date.now() + 15 * DAY)), confirm(buyer, alpha)]);
    assert.equal((await entries(alpha)).filter((e) => e.transactionId === `release:${alpha.id}`).length, 3);
    assert.equal((await Order.findById(alpha.id)).statusHistory.filter((h) => h.status === 'completed').length, 1);
  });
});

describe('disputes freeze escrow', () => {
  test('a dispute freezes a shipped order: no early or automatic release', async () => {
    const { buyer, alphaSeller, alpha } = await paidCheckout();
    await ship(alphaSeller, alpha);
    const res = await dispute(buyer, alpha);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const o = await Order.findById(alpha.id);
    assert.deepEqual([o.status, o.escrow.status], ['disputed', 'frozen']);
    assert.equal(await Dispute.countDocuments({ order: alpha._id, isOpen: true }), 1);

    assert.equal((await confirm(buyer, alpha)).status, 409);
    assert.equal(await releaseDueEscrow(new Date(Date.now() + 30 * DAY)), 0);
    assert.equal((await dispute(buyer, alpha)).status, 409, 'one open dispute');
    assert.equal((await entries(alpha)).filter((e) => e.type === 'escrow_release').length, 0);
  });

  test('a paid but unshipped order can be disputed, and then can’t be shipped', async () => {
    const { buyer, betaSeller, beta } = await paidCheckout();
    assert.equal((await dispute(buyer, beta)).status, 201);
    assert.equal((await ship(betaSeller, beta)).status, 409);
  });

  test('after release it’s too late to dispute here', async () => {
    const { buyer, alphaSeller, alpha } = await paidCheckout();
    await ship(alphaSeller, alpha);
    await releaseDueEscrow(new Date(Date.now() + 15 * DAY));
    const res = await dispute(buyer, alpha);
    assert.equal(res.status, 409);
    assert.match(res.body.error.message, /already been released/);
  });

  test('a dispute needs a reason and a description', async () => {
    const { buyer, alpha } = await paidCheckout();
    const res = await request(app).post(`/api/orders/${alpha.id}/dispute`).set('Cookie', buyer).send({ reason: 'nope', description: 'x' });
    assert.equal(res.status, 400);
  });
});

describe('orders placed before step 6 (no charge recorded)', () => {
  // As step 5 stored them: US$ amounts only, a "display" estimate, no charge.
  async function legacyOrder() {
    const shop = await makeShop('old', 500);
    const p = await makeProduct(shop, 'Old', 1000);
    const buyer = await makeUser('old-buyer@example.com');
    const checkoutId = '11111111-1111-4111-8111-111111111111';
    const { insertedId } = await Order.collection.insertOne({
      orderNumber: 'TIC-261015-OLD001',
      checkoutId,
      buyer: buyer._id,
      shop: shop._id,
      items: [{ product: p._id, title: 'Old', unitPriceUsdCents: 1000, qty: 1, commissionRate: 0.05, commissionCents: 50 }],
      amounts: { subtotalCents: 1000, shippingCents: 500, totalCents: 1500, commissionRate: 0.05, commissionCents: 50, processorFeeCents: 0, feePayer: 'platform', sellerNetCents: 1450 },
      display: { currency: 'NGN', rate: 1500, totalMinor: 2_250_000 },
      shippingAddress: address,
      payment: { provider: 'flutterwave', txRef: `ticsto-${checkoutId}`, status: 'pending' },
      reservation: { status: 'held', expiresAt: new Date(Date.now() + 10 * 60_000) },
      flags: [],
      status: 'pending_payment',
      statusHistory: [{ status: 'pending_payment', at: new Date() }],
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    return { id: String(insertedId), checkoutId, buyer: await login('old-buyer@example.com') };
  }

  test('the admin list and details show it instead of failing', async () => {
    const old = await legacyOrder();
    await makeUser('admin@example.com', 'admin');
    const admin = await login('admin@example.com');
    const list = await request(app).get('/api/admin/orders').set('Cookie', admin);
    assert.equal(list.status, 200, JSON.stringify(list.body));
    const [row] = list.body.orders;
    assert.equal(row.charge, null);
    assert.equal(row.totalCents, 1500);
    assert.equal(row.escrow.status, 'pending');
    assert.equal(row.payment.processorFeeMinor, 0);
    const detail = await request(app).get(`/api/admin/orders/${old.id}`).set('Cookie', admin);
    assert.equal(detail.status, 200, JSON.stringify(detail.body));
    assert.equal(detail.body.order.charge, null);
    assert.equal((await request(app).get('/api/admin/orders?q=old%20store').set('Cookie', admin)).body.total, 1);
    assert.equal((await request(app).get('/api/admin/orders/flagged').set('Cookie', admin)).status, 200);
  });

  test('the buyer’s pages show it, and it can’t be paid', async () => {
    const old = await legacyOrder();
    const mine = await request(app).get('/api/orders/mine').set('Cookie', old.buyer);
    assert.equal(mine.status, 200);
    assert.equal(mine.body.orders[0].charge, null);
    const page = await request(app).get(`/api/checkout/${old.checkoutId}`).set('Cookie', old.buyer);
    assert.equal(page.status, 200);
    assert.equal(page.body.checkout.charge, null);
    const pay = await request(app).post(`/api/checkout/${old.checkoutId}/pay`).set('Cookie', old.buyer);
    assert.equal(pay.status, 409);
    assert.match(pay.body.error.message, /check out again/);
  });
});

describe('admin orders', () => {
  test('lists every order with filters, and shows one order’s ledger', async () => {
    const { buyer, alphaSeller, alpha, beta } = await paidCheckout();
    await ship(alphaSeller, alpha);
    await makeUser('admin@example.com', 'admin');
    const admin = await login('admin@example.com');
    const list = (qs = '') => request(app).get(`/api/admin/orders${qs}`).set('Cookie', admin);

    assert.equal((await list()).body.total, 2);
    assert.deepEqual((await list('?status=shipped')).body.orders.map((o) => o.id), [alpha.id]);
    assert.deepEqual((await list('?escrow=held&status=paid')).body.orders.map((o) => o.id), [beta.id]);
    assert.deepEqual((await list(`?q=${alpha.orderNumber.toLowerCase()}`)).body.orders.map((o) => o.id), [alpha.id]);
    assert.equal((await list('?q=buyer@example')).body.total, 2);
    assert.deepEqual((await list('?q=beta%20store')).body.orders.map((o) => o.id), [beta.id]);
    assert.equal((await list('?flagged=1')).body.total, 0);
    const today = new Date().toISOString().slice(0, 10);
    assert.equal((await list(`?from=${today}&to=${today}`)).body.total, 2);
    assert.equal((await list('?to=2020-01-01')).body.total, 0);
    assert.equal((await list('?q=(.*')).status, 200, 'search text is not a pattern');

    const detail = await request(app).get(`/api/admin/orders/${alpha.id}`).set('Cookie', admin);
    assert.equal(detail.status, 200);
    assert.ok(detail.body.ledger.some((e) => e.transactionId === `payment:${alpha.id}`));
    assert.ok(detail.body.order.statusHistory.some((h) => h.status === 'shipped'));

    assert.equal((await request(app).get('/api/admin/orders').set('Cookie', buyer)).status, 403);
  });
});
