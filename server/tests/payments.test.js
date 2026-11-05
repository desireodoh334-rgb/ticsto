import { clearDb, fakeFlutterwave, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Category, Order, Product, Shop, User } from '../src/models/index.js';
import { seedCategories } from '../src/services/categorySeed.js';
import { chargeAmounts, clearRateCache, convertMinor, getRate, STALE_LIMIT_MS } from '../src/services/fx.js';
import { env } from '../src/config/env.js';
import { releaseExpiredReservations } from '../src/services/stock.js';
import { hashPassword } from '../src/utils/password.js';

const flw = fakeFlutterwave({ rate: 1500 });
const app = createApp({ authRateLimit: 1000, checkoutRateLimit: 1000, imageStore: { upload() {}, remove() {} }, flutterwave: flw });
const address = { fullName: 'Bola Buyer', phone: '+234 802 000 0000', line1: '5 Allen Avenue', city: 'Ikeja', region: 'Lagos', country: 'NG' };

before(startDb);
after(stopDb);
beforeEach(async () => {
  await clearDb();
  await seedCategories();
  clearRateCache();
  Object.assign(flw, { rate: 1500, rateCalls: 0, failRate: false, payments: [] });
  flw.transactions.clear();
});

async function makeUser(email, role = 'buyer') {
  return User.create({ name: email, email, country: 'NG', role, passwordHash: await hashPassword('password123') });
}
const login = async (email) => sessionCookie(await request(app).post('/api/auth/login').send({ email, password: 'password123' }));

async function makeShop(slug, shippingFeeUsdCents = 500) {
  const owner = await makeUser(`${slug}@example.com`, 'seller');
  return Shop.create({ owner: owner.id, name: slug, slug, country: 'NG', status: 'approved', shippingFeeUsdCents });
}
async function makeProduct(shop, { title = 'Item', price = 2550, stock = 5 } = {}) {
  const cat = await Category.findOne({ slug: 'fashion' });
  return Product.create({ shop: shop.id, category: cat.id, title, slug: title.toLowerCase(), priceUsdCents: price, stock, status: 'approved', images: [{ url: 'https://images.test/x.jpg', publicId: 'x' }] });
}

// A buyer with a placed (unpaid) checkout: 2 × $25.50 from alpha, 1 × $10 from beta.
async function placedCheckout({ stock = 5 } = {}) {
  const a = await makeShop('alpha', 500);
  const b = await makeShop('beta', 300);
  const p1 = await makeProduct(a, { title: 'One', price: 2550, stock });
  const p2 = await makeProduct(b, { title: 'Two', price: 1000, stock });
  await makeUser('buyer@example.com');
  const cookie = await login('buyer@example.com');
  const items = [{ productId: p1.id, qty: 2 }, { productId: p2.id, qty: 1 }];
  const q = await request(app).post('/api/cart/quote').set('Cookie', cookie).send({ items, country: 'NG' });
  const res = await request(app).post('/api/checkout').set('Cookie', cookie).send({ items, address, expectedTotalCents: q.body.quote.totalCents });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return { cookie, checkout: res.body.checkout, p1, p2 };
}

// Flutterwave's record of a successful payment for a checkout.
function successfulTx(checkout, overrides = {}) {
  return flw.addTransaction({
    id: 9000 + flw.transactions.size,
    tx_ref: `ticsto-${checkout.checkoutId}-1`,
    status: 'successful',
    currency: 'NGN',
    amount: checkout.charge.totalMinor / 100,
    app_fee: 1234.56,
    ...overrides,
  });
}

describe('test mode only', () => {
  const load = async (vars, tag) => {
    const saved = { ...process.env };
    Object.assign(process.env, vars);
    try {
      return (await import(`../src/config/env.js?case=${tag}`)).assertPaymentConfig;
    } finally {
      for (const k of Object.keys(vars)) if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  };

  test('live keys stop the server, without printing the key', async () => {
    assert.throws(await load({ FLW_SECRET_KEY: 'FLWSECK-abc123-X' }, 'live-secret'), (err) => /FLW_SECRET_KEY is not a test key/.test(err.message) && !err.message.includes('abc123'));
    assert.throws(await load({ FLW_PUBLIC_KEY: 'FLWPUBK-abc123-X' }, 'live-public'), /FLW_PUBLIC_KEY is not a test key/);
    assert.throws(await load({ FLW_ENCRYPTION_KEY: 'abcdef123456' }, 'live-enc'), /FLW_ENCRYPTION_KEY/);
  });

  test('test keys, or no keys, are accepted', async () => {
    (await load({ FLW_SECRET_KEY: 'FLWSECK_TEST-abc-X', FLW_PUBLIC_KEY: 'FLWPUBK_TEST-abc-X', FLW_ENCRYPTION_KEY: 'FLWSECK_TEST1234' }, 'test-keys'))();
    (await load({}, 'no-keys'))();
  });

  test('an invalid TEST_FALLBACK_NGN_RATE stops the server', async () => {
    assert.throws(await load({ TEST_FALLBACK_NGN_RATE: 'abc' }, 'fallback-bad'), /TEST_FALLBACK_NGN_RATE/);
    assert.throws(await load({ TEST_FALLBACK_NGN_RATE: '5' }, 'fallback-low'), /TEST_FALLBACK_NGN_RATE/);
    (await load({ TEST_FALLBACK_NGN_RATE: '1600' }, 'fallback-ok'))();
  });

  test('FLW_TEST_TRANSFER_SUFFIX must be a Flutterwave test suffix', async () => {
    assert.throws(await load({ FLW_TEST_TRANSFER_SUFFIX: '_HACK' }, 'suffix-bad'), /FLW_TEST_TRANSFER_SUFFIX/);
    (await load({ FLW_TEST_TRANSFER_SUFFIX: '_PMCKDU_1' }, 'suffix-ok'))();
    (await load({ FLW_TEST_TRANSFER_SUFFIX: '_ST_F' }, 'suffix-fail'))();
  });

  test('a manual rate is refused in production', async () => {
    assert.throws(await load({ NODE_ENV: 'production', FX_MANUAL_NGN_PER_USD: '1500' }, 'manual-prod'), /FX_MANUAL_NGN_PER_USD/);
  });

  test('the real client asks for NGN per US$ the way Flutterwave documents it', async () => {
    const { flutterwaveClient } = await import('../src/services/flutterwave.js');
    const realFetch = globalThis.fetch;
    const saved = env.flutterwave.secretKey;
    let url;
    env.flutterwave.secretKey = 'FLWSECK_TEST-unit-X';
    // Shape of Flutterwave's documented response: data.rate is USD per 1 NGN.
    globalThis.fetch = async (u) => {
      url = new URL(u);
      return Response.json({ status: 'success', data: { rate: 0.000694329, source: { currency: 'NGN', amount: 144023.9425 }, destination: { currency: 'USD', amount: 100 } } });
    };
    try {
      const rate = await flutterwaveClient.getRate('NGN', 'USD');
      assert.equal(url.pathname, '/v3/transfers/rates');
      assert.equal(url.searchParams.get('source_currency'), 'NGN');
      assert.equal(url.searchParams.get('destination_currency'), 'USD');
      assert.equal(url.searchParams.get('amount'), '100');
      assert.ok(Math.abs(rate - 1440.239425) < 1e-9);
    } finally {
      globalThis.fetch = realFetch;
      env.flutterwave.secretKey = saved;
    }
  });

  test('without a secret key, the real client answers "not set up" and calls nothing', async () => {
    const { flutterwaveClient } = await import('../src/services/flutterwave.js');
    const realFetch = globalThis.fetch;
    globalThis.fetch = () => assert.fail('must not call the network');
    try {
      await assert.rejects(flutterwaveClient.getRate('NGN', 'USD'), (err) => err.status === 503);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('exchange rate', () => {
  test('conversion to kobo is exact and rounds half up', () => {
    assert.equal(convertMinor(2550, 1530.75), 3_903_413); // 3,903,412.5 -> 3,903,413
    assert.equal(convertMinor(1, 1500), 1500);
    assert.equal(convertMinor(100_000_000, 99_999.123456), 9_999_912_345_600);
  });

  test('order amounts in naira: commission + seller net = total, exactly', () => {
    const c = chargeAmounts({ subtotalCents: 5100, shippingCents: 500, commissionCents: 255 }, 'NGN', { rate: 1530.75, source: 'flutterwave', fetchedAt: new Date() });
    assert.equal(c.totalMinor, c.subtotalMinor + c.shippingMinor);
    assert.equal(c.commissionMinor + c.sellerNetMinor, c.totalMinor);
  });

  test('a rate is reused for 10 minutes, then fetched again', async () => {
    const t0 = Date.now();
    await getRate('NGN', flw, t0);
    await getRate('NGN', flw, t0 + 5 * 60_000);
    assert.equal(flw.rateCalls, 1);
    await getRate('NGN', flw, t0 + 11 * 60_000);
    assert.equal(flw.rateCalls, 2);
  });

  test('if Flutterwave is down, the last rate is used for up to an hour, then checkout is refused', async () => {
    const t0 = Date.now();
    await getRate('NGN', flw, t0);
    flw.failRate = true;
    flw.rate = 2000;
    const warn = console.warn;
    const error = console.error;
    console.warn = console.error = () => {};
    try {
      assert.equal((await getRate('NGN', flw, t0 + 30 * 60_000)).rate, 1500);
      await assert.rejects(getRate('NGN', flw, t0 + STALE_LIMIT_MS + 1), (err) => err.status === 503 && /exchange rate/.test(err.message));
    } finally {
      console.warn = warn;
      console.error = error;
    }
  });

  test('an implausible rate is rejected', async () => {
    flw.rate = 3;
    const error = console.error;
    console.error = () => {};
    try {
      await assert.rejects(getRate('NGN', flw), (err) => err.status === 503);
    } finally {
      console.error = error;
    }
  });
});

describe('test-mode fallback rate', () => {
  const TEST_KEYS = { secretKey: 'FLWSECK_TEST-abc-X', publicKey: 'FLWPUBK_TEST-abc-X', encryptionKey: 'FLWSECK_TEST1234' };
  const saved = { ...env.flutterwave };
  const quiet = async (fn) => {
    const { warn, error } = console;
    console.warn = console.error = () => {};
    try {
      return await fn();
    } finally {
      Object.assign(console, { warn, error });
    }
  };
  beforeEach(() => Object.assign(env.flutterwave, TEST_KEYS));
  after(() => Object.assign(env.flutterwave, saved));

  test('used when the lookup fails and all keys are test keys', async () => {
    flw.failRate = true;
    const fx = await quiet(() => getRate('NGN', flw));
    assert.deepEqual([fx.rate, fx.source], [1500, 'test_fallback']);
  });

  test('never used with a live key, or when a key is missing', async () => {
    flw.failRate = true;
    for (const keys of [{ secretKey: 'FLWSECK-live-X' }, { publicKey: 'FLWPUBK-live-X' }, { encryptionKey: 'abcdef123456' }, { encryptionKey: undefined }]) {
      Object.assign(env.flutterwave, TEST_KEYS, keys);
      await quiet(() => assert.rejects(getRate('NGN', flw), (err) => err.status === 503));
    }
  });

  test('a real rate under an hour old is still preferred', async () => {
    const t0 = Date.now();
    await getRate('NGN', flw, t0);
    flw.failRate = true;
    const fx = await quiet(() => getRate('NGN', flw, t0 + 30 * 60_000));
    assert.equal(fx.source, 'flutterwave');
  });

  test('orders record it, and the buyer is told it is a TEST RATE', async () => {
    flw.failRate = true;
    const { cookie, checkout } = await quiet(() => placedCheckout());
    const orders = await Order.find({ checkoutId: checkout.checkoutId });
    assert.ok(orders.every((o) => o.charge.fxSource === 'test_fallback' && o.charge.fxRate === 1500));
    assert.equal(orders[0].charge.totalMinor, orders[0].amounts.totalCents * 1500);
    assert.equal(checkout.charge.testRate, true);
    const mine = await request(app).get('/api/orders/mine').set('Cookie', cookie);
    assert.ok(mine.body.orders.every((o) => o.charge.testRate === true));
    const q = await quiet(() => request(app).post('/api/cart/quote').send({ items: [{ productId: orders[0].items[0].product.toString(), qty: 1 }], country: 'NG' }));
    assert.equal(q.body.quote.charge.testRate, true);
  });

  test('a real rate is not labelled as a test rate', async () => {
    const { checkout } = await placedCheckout();
    assert.equal(checkout.charge.testRate, false);
  });
});

describe('checkout locks the rate', () => {
  test('orders store the NGN charge at the rate locked at checkout', async () => {
    const { checkout } = await placedCheckout();
    const orders = await Order.find({ checkoutId: checkout.checkoutId });
    for (const o of orders) {
      assert.equal(o.charge.currency, 'NGN');
      assert.equal(o.charge.fxRate, 1500);
      assert.equal(o.charge.totalMinor, o.amounts.totalCents * 1500);
      assert.equal(o.charge.commissionMinor + o.charge.sellerNetMinor, o.charge.totalMinor, 'seller is paid at the same locked rate');
    }
    assert.equal(checkout.charge.totalMinor, (5100 + 500 + 1000 + 300) * 1500);

    // A later rate change doesn't touch existing orders.
    clearRateCache();
    flw.rate = 1700;
    const again = await Order.find({ checkoutId: checkout.checkoutId });
    assert.ok(again.every((o) => o.charge.fxRate === 1500));
  });

  test('no usable rate: checkout refused, no stock held, no orders', async () => {
    const a = await makeShop('alpha');
    const p = await makeProduct(a, { stock: 3 });
    await makeUser('buyer@example.com');
    const cookie = await login('buyer@example.com');
    flw.failRate = true;
    const error = console.error;
    console.error = () => {};
    try {
      const res = await request(app).post('/api/checkout').set('Cookie', cookie).send({ items: [{ productId: p.id, qty: 1 }], address, expectedTotalCents: 3050 });
      assert.equal(res.status, 503);
      assert.match(res.body.error.message, /exchange rate/);
    } finally {
      console.error = error;
    }
    assert.equal((await Product.findById(p.id)).stock, 3);
    assert.equal(await Order.countDocuments(), 0);
  });

  test('the cart shows a naira estimate when a rate is available, and still works without one', async () => {
    const a = await makeShop('alpha');
    const p = await makeProduct(a, { price: 1000 });
    const items = [{ productId: p.id, qty: 1 }];
    const ok = await request(app).post('/api/cart/quote').send({ items, country: 'NG' });
    assert.deepEqual(ok.body.quote.charge, { currency: 'NGN', fxRate: 1500, totalMinor: 1500 * 1500, estimate: true });
    clearRateCache();
    flw.failRate = true;
    const error = console.error;
    console.error = () => {};
    const down = await request(app).post('/api/cart/quote').send({ items, country: 'NG' });
    console.error = error;
    assert.equal(down.status, 200);
    assert.equal(down.body.quote.charge, undefined);
  });
});

describe('paying', () => {
  test('starts a Flutterwave redirect payment in NGN with card, bank transfer and USSD', async () => {
    const { cookie, checkout } = await placedCheckout();
    const res = await request(app).post(`/api/checkout/${checkout.checkoutId}/pay`).set('Cookie', cookie);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.match(res.body.link, /^https:\/\/checkout\.flutterwave\.test\//);
    const [p] = flw.payments;
    assert.equal(p.tx_ref, `ticsto-${checkout.checkoutId}-1`);
    assert.equal(p.currency, 'NGN');
    assert.equal(p.amount, checkout.charge.totalMinor / 100);
    assert.equal(p.payment_options, 'card,banktransfer,ussd');
    assert.match(p.redirect_url, new RegExp(`/checkout/${checkout.checkoutId}$`));
    assert.equal(p.customer.email, 'buyer@example.com');

    await request(app).post(`/api/checkout/${checkout.checkoutId}/pay`).set('Cookie', cookie);
    assert.equal(flw.payments[1].tx_ref, `ticsto-${checkout.checkoutId}-2`, 'each attempt gets a new reference');
  });

  test('only the buyer can pay, and only while the stock is held', async () => {
    const { cookie, checkout } = await placedCheckout();
    await makeUser('other@example.com');
    assert.equal((await request(app).post(`/api/checkout/${checkout.checkoutId}/pay`).set('Cookie', await login('other@example.com'))).status, 404);
    await releaseExpiredReservations(new Date(Date.now() + 16 * 60_000));
    const late = await request(app).post(`/api/checkout/${checkout.checkoutId}/pay`).set('Cookie', cookie);
    assert.equal(late.status, 409);
  });

  test('without Flutterwave keys, paying says payments aren’t set up', async () => {
    const realApp = createApp({ authRateLimit: 1000, checkoutRateLimit: 1000, imageStore: { upload() {}, remove() {} } });
    const { checkout } = await placedCheckout();
    const cookie = sessionCookie(await request(realApp).post('/api/auth/login').send({ email: 'buyer@example.com', password: 'password123' }));
    const error = console.error;
    console.error = () => {};
    const res = await request(realApp).post(`/api/checkout/${checkout.checkoutId}/pay`).set('Cookie', cookie);
    console.error = error;
    assert.equal(res.status, 503);
    assert.match(res.body.error.message, /payment provider isn’t set up/);
  });
});

describe('verifying a payment', () => {
  test('a verified payment marks every order paid, holds escrow and keeps the stock', async () => {
    const { cookie, checkout, p1 } = await placedCheckout();
    const tx = successfulTx(checkout);
    const res = await request(app).post(`/api/checkout/${checkout.checkoutId}/verify`).set('Cookie', cookie).send({ transactionId: tx.id });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.result, 'paid');
    assert.equal(res.body.checkout.status, 'paid');

    const orders = await Order.find({ checkoutId: checkout.checkoutId });
    for (const o of orders) {
      assert.equal(o.status, 'paid');
      assert.equal(o.payment.status, 'successful');
      assert.equal(o.payment.flwTransactionId, String(tx.id));
      assert.equal(o.escrow.status, 'held');
      assert.equal(o.reservation.status, 'consumed');
    }
    assert.equal(orders.reduce((n, o) => n + o.charge.processorFeeMinor, 0), 123456, 'fee split adds up');
    assert.equal(orders.reduce((n, o) => n + o.payment.amountMinor, 0), checkout.charge.totalMinor);
    assert.equal((await Product.findById(p1.id)).stock, 3);
  });

  test('verifying again (or the webhook arriving too) changes nothing', async () => {
    const { cookie, checkout } = await placedCheckout();
    const tx = successfulTx(checkout);
    const url = `/api/checkout/${checkout.checkoutId}/verify`;
    await Promise.all([
      request(app).post(url).set('Cookie', cookie).send({ transactionId: tx.id }),
      request(app).post(url).set('Cookie', cookie).send({ transactionId: tx.id }),
      request(app).post('/api/payments/flutterwave/webhook').set('verif-hash', 'test-webhook-hash').send({ event: 'charge.completed', data: { id: tx.id } }),
    ]);
    const orders = await Order.find({ checkoutId: checkout.checkoutId });
    assert.ok(orders.every((o) => o.statusHistory.filter((h) => h.status === 'paid').length === 1));
  });

  test('once paid, checking again answers "paid" without asking Flutterwave, and changes nothing', async () => {
    const { cookie, checkout, p1 } = await placedCheckout();
    const tx = successfulTx(checkout);
    const url = `/api/checkout/${checkout.checkoutId}/verify`;
    await request(app).post(url).set('Cookie', cookie).send({ transactionId: tx.id });
    const before = await Order.find({ checkoutId: checkout.checkoutId }).lean();
    const stock = (await Product.findById(p1.id)).stock;

    // Flutterwave unreachable now: the repeat check must still say "paid".
    const realVerify = flw.verifyTransaction;
    flw.verifyTransaction = async () => {
      throw Object.assign(new Error('network down'), { status: 502 });
    };
    try {
      for (let i = 0; i < 3; i++) {
        const res = await request(app).post(url).set('Cookie', cookie).send({ transactionId: tx.id });
        assert.equal(res.status, 200);
        assert.equal(res.body.result, 'paid');
        assert.equal(res.body.checkout.status, 'paid');
      }
    } finally {
      flw.verifyTransaction = realVerify;
    }
    const after = await Order.find({ checkoutId: checkout.checkoutId }).lean();
    assert.deepEqual(after.map((o) => [o.statusHistory.length, o.payment.paidAt.getTime(), o.charge.processorFeeMinor]), before.map((o) => [o.statusHistory.length, o.payment.paidAt.getTime(), o.charge.processorFeeMinor]));
    assert.equal((await Product.findById(p1.id)).stock, stock, 'stock taken once');
  });

  test('a network failure before the payment is confirmed is a temporary error, not "failed"', async () => {
    const { cookie, checkout } = await placedCheckout();
    const realVerify = flw.verifyTransaction;
    flw.verifyTransaction = async () => {
      throw Object.assign(new Error('network down'), { status: 502 });
    };
    try {
      const res = await request(app).post(`/api/checkout/${checkout.checkoutId}/verify`).set('Cookie', cookie).send({ transactionId: 5 });
      assert.ok(res.status >= 500, 'the page retries on 5xx');
    } finally {
      flw.verifyTransaction = realVerify;
    }
    assert.equal(await Order.countDocuments({ status: 'paid' }), 0);
    assert.equal(await Order.countDocuments({ status: 'pending_payment' }), 2, 'still waiting, nothing cancelled');
  });

  test('the same payment via webhook after paying changes nothing; a second, different payment is flagged for refund once', async () => {
    const { cookie, checkout } = await placedCheckout();
    const tx = successfulTx(checkout);
    await request(app).post(`/api/checkout/${checkout.checkoutId}/verify`).set('Cookie', cookie).send({ transactionId: tx.id });
    const hook = (id) => request(app).post('/api/payments/flutterwave/webhook').set('verif-hash', 'test-webhook-hash').send({ event: 'charge.completed', data: { id } });
    await hook(tx.id);
    assert.equal(await Order.countDocuments({ 'flags.0': { $exists: true } }), 0);

    const second = successfulTx(checkout, { id: 4242, tx_ref: `ticsto-${checkout.checkoutId}-2` });
    const warn = console.warn;
    console.warn = () => {};
    await hook(second.id);
    await hook(second.id);
    console.warn = warn;
    const flagged = await Order.find({ 'flags.type': 'duplicate_payment' });
    assert.equal(flagged.length, 1, 'one refund for the one extra payment');
    assert.equal(flagged[0].flags.length, 1);
    assert.match(flagged[0].flags[0].reason, /Paid twice: Flutterwave transaction 4242/);
  });

  test('a failed or pending payment marks nothing paid', async () => {
    const { cookie, checkout } = await placedCheckout();
    for (const status of ['failed', 'pending']) {
      const tx = successfulTx(checkout, { id: status === 'failed' ? 1 : 2, status });
      const res = await request(app).post(`/api/checkout/${checkout.checkoutId}/verify`).set('Cookie', cookie).send({ transactionId: tx.id });
      assert.equal(res.body.result, status);
    }
    assert.equal(await Order.countDocuments({ status: 'paid' }), 0);
  });

  test('too little money or the wrong currency is flagged, not marked paid', async () => {
    const { cookie, checkout } = await placedCheckout();
    const warn = console.warn;
    console.warn = () => {};
    try {
      const short = successfulTx(checkout, { id: 11, amount: checkout.charge.totalMinor / 100 - 1 });
      const r1 = await request(app).post(`/api/checkout/${checkout.checkoutId}/verify`).set('Cookie', cookie).send({ transactionId: short.id });
      assert.equal(r1.body.result, 'mismatch');
      const usd = successfulTx(checkout, { id: 12, currency: 'USD' });
      const r2 = await request(app).post(`/api/checkout/${checkout.checkoutId}/verify`).set('Cookie', cookie).send({ transactionId: usd.id });
      assert.equal(r2.body.result, 'mismatch');
    } finally {
      console.warn = warn;
    }
    const orders = await Order.find({ checkoutId: checkout.checkoutId }).sort({ _id: 1 });
    assert.ok(orders.every((o) => o.status === 'pending_payment'));
    // One flag per payment that arrived, on the checkout's first order, with what was paid.
    const flags = orders.flatMap((o) => o.flags);
    assert.deepEqual(flags.map((f) => [f.type, f.flwTransactionId, f.currency]), [['payment_mismatch', '11', 'NGN'], ['payment_mismatch', '12', 'USD']]);
    assert.equal(flags[0].amountMinor, checkout.charge.totalMinor - 100);

    await makeUser('admin@example.com', 'admin');
    const flagged = await request(app).get('/api/admin/orders/flagged').set('Cookie', await login('admin@example.com'));
    assert.equal(flagged.body.orders.length, 1, 'admins see mismatched payments');
    assert.equal(flagged.body.orders[0].charge.currency, 'NGN');
  });

  test('a payment for another checkout, or not from TICSTO, is refused', async () => {
    const { cookie, checkout } = await placedCheckout();
    const other = successfulTx(checkout, { id: 21, tx_ref: 'ticsto-00000000-0000-4000-8000-000000000000-1' });
    const r1 = await request(app).post(`/api/checkout/${checkout.checkoutId}/verify`).set('Cookie', cookie).send({ transactionId: other.id });
    assert.equal(r1.status, 400);
    const foreign = successfulTx(checkout, { id: 22, tx_ref: 'some-other-shop-123' });
    const r2 = await request(app).post(`/api/checkout/${checkout.checkoutId}/verify`).set('Cookie', cookie).send({ transactionId: foreign.id });
    assert.equal(r2.status, 400);
    assert.equal(await Order.countDocuments({ status: 'paid' }), 0);
  });

  test('a late payment still counts; if the stock sold out, the order is flagged for refund', async () => {
    const { cookie, checkout, p2 } = await placedCheckout({ stock: 2 });
    await releaseExpiredReservations(new Date(Date.now() + 16 * 60_000));
    await Product.updateOne({ _id: p2.id }, { stock: 0 }); // sold to someone else meanwhile
    const tx = successfulTx(checkout);
    const warn = console.warn;
    console.warn = () => {};
    const res = await request(app).post(`/api/checkout/${checkout.checkoutId}/verify`).set('Cookie', cookie).send({ transactionId: tx.id });
    console.warn = warn;
    assert.equal(res.body.result, 'paid');
    const orders = await Order.find({ checkoutId: checkout.checkoutId }).populate('shop');
    const beta = orders.find((o) => o.shop.slug === 'beta');
    const alpha = orders.find((o) => o.shop.slug === 'alpha');
    assert.equal(beta.status, 'paid');
    assert.equal(beta.flags[0].type, 'refund_needed');
    assert.equal(alpha.flags.length, 0, 'alpha’s stock was still there, so it was taken again');
  });
});

describe('webhook', () => {
  test('rejects a missing or wrong verif-hash', async () => {
    const url = '/api/payments/flutterwave/webhook';
    assert.equal((await request(app).post(url).send({ event: 'charge.completed', data: { id: 1 } })).status, 401);
    assert.equal((await request(app).post(url).set('verif-hash', 'wrong').send({ event: 'charge.completed', data: { id: 1 } })).status, 401);
  });

  test('re-verifies with Flutterwave and ignores the amount in the webhook body', async () => {
    const { checkout } = await placedCheckout();
    const tx = successfulTx(checkout);
    const res = await request(app)
      .post('/api/payments/flutterwave/webhook')
      .set('verif-hash', 'test-webhook-hash')
      .send({ event: 'charge.completed', data: { id: tx.id, amount: 1, status: 'successful', tx_ref: 'whatever' } });
    assert.equal(res.status, 200);
    assert.equal(res.body.result, 'paid');
    assert.equal(await Order.countDocuments({ checkoutId: checkout.checkoutId, status: 'paid' }), 2);
  });

  test('a forged "successful" webhook for a payment Flutterwave doesn’t have marks nothing paid', async () => {
    const { checkout } = await placedCheckout();
    const res = await request(app)
      .post('/api/payments/flutterwave/webhook')
      .set('verif-hash', 'test-webhook-hash')
      .send({ event: 'charge.completed', data: { id: 777, status: 'successful', tx_ref: `ticsto-${checkout.checkoutId}-1`, amount: 999999 } });
    assert.ok(res.status >= 500, 'Flutterwave is asked to retry later');
    assert.equal(await Order.countDocuments({ status: 'paid' }), 0);
  });

  test('other events and payments that aren’t TICSTO’s are acknowledged and ignored', async () => {
    const url = '/api/payments/flutterwave/webhook';
    const other = await request(app).post(url).set('verif-hash', 'test-webhook-hash').send({ event: 'transfer.completed', data: { id: 5 } });
    assert.deepEqual(other.body, { received: true, ignored: true });
    flw.addTransaction({ id: 31, tx_ref: 'not-ticsto', status: 'successful', currency: 'NGN', amount: 10 });
    const foreign = await request(app).post(url).set('verif-hash', 'test-webhook-hash').send({ event: 'charge.completed', data: { id: 31 } });
    assert.equal(foreign.status, 200);
    assert.equal(foreign.body.ignored, true);
  });
});
