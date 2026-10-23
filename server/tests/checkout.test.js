import { clearDb, fakeFlutterwave, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Category, Order, Product, Shop, User } from '../src/models/index.js';
import { seedCategories } from '../src/services/categorySeed.js';
import { quoteCart } from '../src/services/cart.js';
import { commissionCents, commissionRateFor, orderAmounts } from '../src/services/pricing.js';
import { claimStockForPaidOrder, releaseExpiredReservations } from '../src/services/stock.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp({ authRateLimit: 1000, checkoutRateLimit: 1000, imageStore: { upload() {}, remove() {} }, flutterwave: fakeFlutterwave() });

const address = { fullName: 'Bola Buyer', phone: '+234 802 000 0000', line1: '5 Allen Avenue', city: 'Ikeja', region: 'Lagos', country: 'NG' };

before(startDb);
after(stopDb);
beforeEach(async () => {
  await clearDb();
  await seedCategories();
});

async function login(email) {
  return sessionCookie(await request(app).post('/api/auth/login').send({ email, password: 'password123' }));
}

async function makeUser(email, role = 'buyer') {
  return User.create({ name: email, email, country: 'NG', role, passwordHash: await hashPassword('password123') });
}

async function makeShop(slug, { shippingFeeUsdCents = 500, country = 'NG', commissionRateOverride = null } = {}) {
  const owner = await makeUser(`${slug}@example.com`, 'seller');
  return Shop.create({ owner: owner.id, name: slug, slug, country, status: 'approved', shippingFeeUsdCents, commissionRateOverride });
}

async function makeProduct(shop, { title = 'Item', price = 1000, stock = 5, category = 'fashion', status = 'approved' } = {}) {
  const cat = await Category.findOne({ slug: category });
  return Product.create({ shop: shop.id, category: cat.id, title, slug: title.toLowerCase().replace(/\W+/g, '-'), priceUsdCents: price, stock, status, images: [{ url: 'https://images.test/x.jpg', publicId: 'x' }] });
}

async function checkout(cookie, items, extra = {}) {
  const q = await request(app).post('/api/cart/quote').set('Cookie', cookie).send({ items, country: 'NG' });
  return request(app)
    .post('/api/checkout')
    .set('Cookie', cookie)
    .send({ items, address, expectedTotalCents: q.body.quote.totalCents, ...extra });
}

describe('money', () => {
  test('commission rounds half up in whole cents, without floating point errors', () => {
    assert.equal(commissionCents(2550, 0.05), 128); // 127.5 -> 128
    assert.equal(commissionCents(2549, 0.05), 127); // 127.45 -> 127
    assert.equal(commissionCents(29, 0.05), 1); // 1.45 -> 1
    assert.equal(commissionCents(30, 0.05), 2); // 1.5 -> 2
    assert.equal(commissionCents(100_000_000, 0.035), 3_500_000);
    assert.equal(commissionCents(0, 0.05), 0);
  });

  test('shop override beats category override beats the default', () => {
    assert.equal(commissionRateFor({ commissionRateOverride: 0.02 }, { commissionRate: 0.08 }), 0.02);
    assert.equal(commissionRateFor({ commissionRateOverride: null }, { commissionRate: 0.08 }), 0.08);
    assert.equal(commissionRateFor({ commissionRateOverride: null }, { commissionRate: null }), 0.05);
    assert.equal(commissionRateFor({ commissionRateOverride: 0 }, { commissionRate: 0.08 }), 0, 'a 0% override is respected');
  });

  test('order amounts: commission per line, shipping not commissioned', () => {
    const { items, amounts } = orderAmounts(
      [
        { unitPriceUsdCents: 2550, qty: 2, commissionRate: 0.05 }, // 5100 -> 255
        { unitPriceUsdCents: 999, qty: 1, commissionRate: 0.08 }, // 999 -> 79.92 -> 80
      ],
      500
    );
    assert.deepEqual(items.map((i) => i.commissionCents), [255, 80]);
    assert.equal(amounts.subtotalCents, 6099);
    assert.equal(amounts.totalCents, 6599);
    assert.equal(amounts.commissionCents, 335);
    assert.equal(amounts.sellerNetCents, 6599 - 335);
    assert.equal(amounts.subtotalCents + amounts.shippingCents, amounts.commissionCents + amounts.sellerNetCents, 'every cent accounted for');
  });
});

describe('cart quote', () => {
  test('uses database prices and groups lines by shop', async () => {
    const a = await makeShop('alpha');
    const b = await makeShop('beta', { shippingFeeUsdCents: 0 });
    const p1 = await makeProduct(a, { title: 'One', price: 1000 });
    const p2 = await makeProduct(b, { title: 'Two', price: 250 });
    const res = await request(app)
      .post('/api/cart/quote')
      .send({ items: [{ productId: p1.id, qty: 2, unitPriceUsdCents: 1 }, { productId: p2.id, qty: 1 }, { productId: p1.id, qty: 1 }] });
    const { quote } = res.body;
    assert.equal(quote.shops.length, 2);
    assert.equal(quote.shops[0].lines[0].qty, 3, 'duplicate lines merged');
    assert.equal(quote.itemsCents, 3250, 'browser price ignored');
    assert.equal(quote.shippingCents, 500);
    assert.equal(quote.totalCents, 3750);
    assert.equal(quote.canCheckout, true);
    assert.ok(!JSON.stringify(quote).includes('commissionRate'), 'commission not exposed');
  });

  test('lists every problem', async () => {
    const shop = await makeShop('alpha');
    const noShip = await makeShop('noship', { shippingFeeUsdCents: null });
    const ghana = await makeShop('ghana', { country: 'GH' });
    const low = await makeProduct(shop, { title: 'Low', stock: 1 });
    const gone = await makeProduct(shop, { title: 'Gone', stock: 0 });
    const hidden = await makeProduct(shop, { title: 'Hidden', status: 'pending' });
    const ns = await makeProduct(noShip, { title: 'NS' });
    const gh = await makeProduct(ghana, { title: 'GH' });
    const items = [low, gone, hidden, ns, gh].map((p) => ({ productId: p.id, qty: 2 }));
    const quote = await quoteCart(items, { country: 'NG' });
    assert.equal(quote.canCheckout, false);
    assert.equal(quote.unavailable.length, 1);
    const lines = Object.fromEntries(quote.shops.flatMap((s) => s.lines).map((l) => [l.title, l.problems]));
    assert.match(lines.Low[0], /Only 1 left/);
    assert.match(lines.Gone[0], /Out of stock/);
    const shopProblems = Object.fromEntries(quote.shops.map((s) => [s.shop.slug, s.problems]));
    assert.match(shopProblems.noship[0], /shipping fee/);
    assert.match(shopProblems.ghana[0], /own country/);
  });

  test('cross-border can be switched on', async () => {
    const ghana = await makeShop('ghana', { country: 'GH' });
    const p = await makeProduct(ghana);
    const quote = await quoteCart([{ productId: p.id, qty: 1 }], { country: 'NG', allowCrossBorder: true });
    assert.equal(quote.canCheckout, true);
  });

  test('sellers can’t buy from their own shop', async () => {
    const shop = await makeShop('alpha');
    const p = await makeProduct(shop);
    const quote = await quoteCart([{ productId: p.id, qty: 1 }], { buyerId: shop.owner });
    assert.equal(quote.canCheckout, false);
  });
});

describe('checkout', () => {
  test('requires sign-in', async () => {
    const res = await request(app).post('/api/checkout').send({ items: [], address, expectedTotalCents: 0 });
    assert.equal(res.status, 401);
  });

  test('creates one order per shop, holds stock for 15 minutes', async () => {
    const a = await makeShop('alpha');
    const b = await makeShop('beta', { shippingFeeUsdCents: 300 });
    const p1 = await makeProduct(a, { title: 'One', price: 2550, stock: 5 });
    const p2 = await makeProduct(b, { title: 'Two', price: 1000, stock: 2 });
    await makeUser('buyer@example.com');
    const cookie = await login('buyer@example.com');

    const before = Date.now();
    const res = await checkout(cookie, [{ productId: p1.id, qty: 2 }, { productId: p2.id, qty: 1 }], { saveAddress: true });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const { checkout: c } = res.body;
    assert.equal(c.orders.length, 2);
    assert.equal(c.totalCents, 5100 + 500 + 1000 + 300);
    const expires = new Date(c.expiresAt).getTime();
    assert.ok(expires >= before + 15 * 60_000 - 1000 && expires <= Date.now() + 15 * 60_000 + 1000);

    const orders = await Order.find().sort({ 'amounts.totalCents': -1 });
    assert.equal(new Set(orders.map((o) => o.checkoutId)).size, 1);
    assert.equal(orders[0].payment.txRef, `ticsto-${c.checkoutId}-0`);
    assert.equal(orders[0].amounts.commissionCents, 255);
    assert.match(orders[0].orderNumber, /^TIC-\d{6}-[2-9A-Z]{6}$/);
    assert.equal((await Product.findById(p1.id)).stock, 3);
    assert.equal((await Product.findById(p2.id)).stock, 1);
    assert.equal((await User.findOne({ email: 'buyer@example.com' })).addresses[0].city, 'Ikeja');

    const mine = await request(app).get('/api/orders/mine').set('Cookie', cookie);
    assert.equal(mine.body.orders.length, 2);
    assert.ok(!JSON.stringify(mine.body).includes('commission'), 'buyer doesn’t see commission');
  });

  test('stops if the total changed since the buyer looked', async () => {
    const shop = await makeShop('alpha');
    const p = await makeProduct(shop, { price: 1000 });
    await makeUser('buyer@example.com');
    const cookie = await login('buyer@example.com');
    const res = await checkout(cookie, [{ productId: p.id, qty: 1 }], { expectedTotalCents: 900 });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.quote.totalCents, 1500);
    assert.equal((await Product.findById(p.id)).stock, 5, 'no stock taken');
    assert.equal(await Order.countDocuments(), 0);
  });

  test('refuses a delivery address in another country', async () => {
    const shop = await makeShop('alpha');
    const p = await makeProduct(shop);
    await makeUser('buyer@example.com');
    const cookie = await login('buyer@example.com');
    const res = await checkout(cookie, [{ productId: p.id, qty: 1 }], { address: { ...address, country: 'GH' } });
    assert.equal(res.status, 409);
    assert.match(res.body.error.quote.shops[0].problems[0], /own country/);
  });

  test('two buyers can’t both get the last item', async () => {
    const shop = await makeShop('alpha');
    const p = await makeProduct(shop, { stock: 1 });
    await makeUser('one@example.com');
    await makeUser('two@example.com');
    const [c1, c2] = [await login('one@example.com'), await login('two@example.com')];
    const results = await Promise.all([checkout(c1, [{ productId: p.id, qty: 1 }]), checkout(c2, [{ productId: p.id, qty: 1 }])]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    assert.equal((await Product.findById(p.id)).stock, 0);
    assert.equal(await Order.countDocuments(), 1);
  });

  test('a failed line returns the stock already taken for earlier lines', async () => {
    const shop = await makeShop('alpha');
    const a = await makeProduct(shop, { title: 'A', stock: 5 });
    const b = await makeProduct(shop, { title: 'B', stock: 1 });
    await makeUser('buyer@example.com');
    const cookie = await login('buyer@example.com');
    const q = await request(app).post('/api/cart/quote').set('Cookie', cookie).send({ items: [{ productId: a.id, qty: 2 }, { productId: b.id, qty: 1 }] });
    await Product.updateOne({ _id: b.id }, { stock: 0 }); // sold elsewhere after the quote
    const res = await request(app).post('/api/checkout').set('Cookie', cookie).send({ items: [{ productId: a.id, qty: 2 }, { productId: b.id, qty: 1 }], address, expectedTotalCents: q.body.quote.totalCents });
    assert.equal(res.status, 409);
    assert.equal((await Product.findById(a.id)).stock, 5);
  });

  test('a new checkout gives back the stock held by the previous one', async () => {
    const shop = await makeShop('alpha');
    const p = await makeProduct(shop, { stock: 3 });
    await makeUser('buyer@example.com');
    const cookie = await login('buyer@example.com');
    await checkout(cookie, [{ productId: p.id, qty: 3 }]);
    assert.equal((await Product.findById(p.id)).stock, 0);
    const second = await checkout(cookie, [{ productId: p.id, qty: 1 }]);
    assert.equal(second.status, 201);
    assert.equal((await Product.findById(p.id)).stock, 2);
    assert.equal(await Order.countDocuments({ status: 'cancelled' }), 1);
  });

  test('cancelling returns stock once, even if repeated', async () => {
    const shop = await makeShop('alpha');
    const p = await makeProduct(shop, { stock: 3 });
    await makeUser('buyer@example.com');
    const cookie = await login('buyer@example.com');
    const { body } = await checkout(cookie, [{ productId: p.id, qty: 2 }]);
    const url = `/api/checkout/${body.checkout.checkoutId}/cancel`;
    await request(app).post(url).set('Cookie', cookie);
    await request(app).post(url).set('Cookie', cookie);
    assert.equal((await Product.findById(p.id)).stock, 3);
    await makeUser('other@example.com');
    const other = await request(app).get(`/api/checkout/${body.checkout.checkoutId}`).set('Cookie', await login('other@example.com'));
    assert.equal(other.status, 404, 'other buyers can’t see it');
  });
});

describe('reservations and late payments', () => {
  async function setup(stock = 2) {
    const shop = await makeShop('alpha');
    const p = await makeProduct(shop, { stock });
    await makeUser('buyer@example.com');
    const cookie = await login('buyer@example.com');
    const { body } = await checkout(cookie, [{ productId: p.id, qty: 1 }]);
    const order = await Order.findOne({ checkoutId: body.checkout.checkoutId });
    return { p, order };
  }

  test('the expiry job releases stock only after 15 minutes', async () => {
    const { p, order } = await setup();
    assert.equal(await releaseExpiredReservations(new Date(Date.now() + 14 * 60_000)), 0);
    assert.equal(await releaseExpiredReservations(new Date(Date.now() + 16 * 60_000)), 1);
    assert.equal((await Product.findById(p.id)).stock, 2);
    const o = await Order.findById(order.id);
    assert.equal(o.status, 'cancelled');
    assert.equal(o.reservation.status, 'released');
    assert.equal(await releaseExpiredReservations(new Date(Date.now() + 16 * 60_000)), 0, 'nothing released twice');
  });

  test('payment in time: the reserved stock is kept', async () => {
    const { p, order } = await setup();
    assert.deepEqual(await claimStockForPaidOrder(order.id), { ok: true });
    assert.equal((await Order.findById(order.id)).reservation.status, 'consumed');
    assert.equal(await releaseExpiredReservations(new Date(Date.now() + 60 * 60_000)), 0, 'paid stock is never released');
    assert.equal((await Product.findById(p.id)).stock, 1);
  });

  test('late payment with stock still available: stock is taken again', async () => {
    const { p, order } = await setup();
    await releaseExpiredReservations(new Date(Date.now() + 16 * 60_000));
    assert.deepEqual(await claimStockForPaidOrder(order.id), { ok: true });
    assert.equal((await Product.findById(p.id)).stock, 1);
  });

  test('late payment after the stock sold out: order flagged for refund, admin sees it', async () => {
    const { p, order } = await setup(1);
    await releaseExpiredReservations(new Date(Date.now() + 16 * 60_000));
    await Product.updateOne({ _id: p.id }, { stock: 0 }); // someone else bought it
    const warn = console.warn;
    console.warn = () => {};
    try {
      assert.deepEqual(await claimStockForPaidOrder(order.id), { ok: false, refundNeeded: true });
      await claimStockForPaidOrder(order.id); // a repeated webhook mustn't add a second flag
    } finally {
      console.warn = warn;
    }
    const o = await Order.findById(order.id);
    assert.equal(o.flags.length, 1);
    assert.equal(o.flags[0].type, 'refund_needed');
    assert.equal((await Product.findById(p.id)).stock, 0, 'stock never goes negative');

    await makeUser('admin@ticsto.test', 'admin');
    const res = await request(app).get('/api/admin/orders/flagged').set('Cookie', await login('admin@ticsto.test'));
    assert.equal(res.body.orders.length, 1);
    assert.equal(res.body.orders[0].orderNumber, o.orderNumber);
    assert.match(res.body.orders[0].flags[0].reason, /sold out/);
  });
});

describe('seller shipping fee', () => {
  test('a seller sets a flat fee; buyers can’t', async () => {
    const shop = await makeShop('alpha', { shippingFeeUsdCents: null });
    const cookie = await login('alpha@example.com');
    const bad = await request(app).patch('/api/shops/mine/shipping').set('Cookie', cookie).send({ shippingFee: '5.555' });
    assert.equal(bad.status, 400);
    const ok = await request(app).patch('/api/shops/mine/shipping').set('Cookie', cookie).send({ shippingFee: '4.50' });
    assert.equal(ok.body.shop.shippingFeeUsdCents, 450);
    const free = await request(app).patch('/api/shops/mine/shipping').set('Cookie', cookie).send({ shippingFee: '0' });
    assert.equal(free.body.shop.shippingFeeUsdCents, 0);
    assert.equal((await Shop.findById(shop.id)).shippingFeeUsdCents, 0);
    await makeUser('buyer@example.com');
    const buyer = await request(app).patch('/api/shops/mine/shipping').set('Cookie', await login('buyer@example.com')).send({ shippingFee: '1' });
    assert.equal(buyer.status, 403);
  });
});
