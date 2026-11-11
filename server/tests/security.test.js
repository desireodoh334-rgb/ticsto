import { clearDb, sessionCookie, startDb, stopDb, validBuyer } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Category, Dispute, legalNameOf, Order, Product, Shop, ShopVerification, User } from '../src/models/index.js';
import { encryptLegalNames } from '../src/migrations/index.js';
import { checkAccountName } from '../src/services/payoutAccount.js';
import { createMailer } from '../src/services/mailer/index.js';
import { createSms } from '../src/services/sms/index.js';
import { encryptString } from '../src/utils/encryption.js';
import { hashPassword } from '../src/utils/password.js';

// Security review (SECURITY-REVIEW.md): one test per fix, plus regression
// tests for what the review checked and found sound (IDOR, injection, mass
// assignment), so they stay that way.

const app = createApp({ authRateLimit: 1000, applyRateLimit: 1000, checkoutRateLimit: 1000 });

before(startDb);
after(stopDb);
beforeEach(clearDb);

async function user(email, role = 'buyer', extra = {}) {
  return User.create({ name: email.split('@')[0], email, country: 'NG', role, emailVerified: true, passwordHash: await hashPassword('password123'), ...extra });
}
const login = async (email, a = app) => sessionCookie(await request(a).post('/api/auth/login').send({ email, password: 'password123' }));

async function shopFor(email, slug) {
  const owner = await user(email, 'seller');
  return Shop.create({ owner: owner._id, name: slug, slug, country: 'NG', status: 'approved', shippingFeeUsdCents: 0 });
}
function order(shop, buyer, extra = {}) {
  return Order.create({
    orderNumber: `TIC-261107-${randomUUID().slice(0, 6).toUpperCase()}`,
    checkoutId: randomUUID(),
    buyer: buyer._id,
    shop: shop._id,
    items: [{ product: new mongoose.Types.ObjectId(), title: 'Item', unitPriceUsdCents: 1000, qty: 1, commissionRate: 0.05, commissionCents: 50 }],
    amounts: { subtotalCents: 1000, shippingCents: 0, totalCents: 1000, commissionRate: 0.05, commissionCents: 50, feePayer: 'platform', sellerNetCents: 950 },
    charge: { currency: 'NGN', fxRate: 1500, fxSource: 'flutterwave', fxLockedAt: new Date(), subtotalMinor: 1_500_000, shippingMinor: 0, totalMinor: 1_500_000, commissionMinor: 75_000, sellerNetMinor: 1_425_000 },
    shippingAddress: { fullName: 'B', phone: '+234 800 000 0001', line1: '1', city: 'Lagos', region: 'Lagos', country: 'NG' },
    payment: { txRef: 'ticsto-x-1', status: 'successful', flwTransactionId: '1', paidAt: new Date() },
    reservation: { status: 'consumed', expiresAt: new Date() },
    status: 'shipped',
    shippedAt: new Date(),
    escrow: { status: 'held', heldAt: new Date(), autoReleaseAt: new Date(Date.now() + 14 * 864e5) },
    ...extra,
  });
}

describe('fix: security headers on every API response', () => {
  test('nosniff, no framing, strict CSP and referrer policy; no x-powered-by', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['content-security-policy'], "default-src 'none'; frame-ancestors 'none'");
    assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
    assert.equal(res.headers['x-powered-by'], undefined);
    assert.equal(res.headers['strict-transport-security'], undefined, 'HSTS only in production');
  });

  test('CORS only for CLIENT_URL', async () => {
    const ok = await request(app).get('/api/health').set('Origin', 'http://localhost:5173');
    assert.equal(ok.headers['access-control-allow-origin'], 'http://localhost:5173');
    const other = await request(app).get('/api/health').set('Origin', 'https://evil.example');
    assert.notEqual(other.headers['access-control-allow-origin'], 'https://evil.example');
  });
});

describe('fix: rate limits', () => {
  test('a global limit per IP on the API; the Flutterwave webhook isn’t counted', async () => {
    const limited = createApp({ globalRateLimit: 3 });
    for (let i = 0; i < 3; i++) assert.equal((await request(limited).get('/api/products/categories')).status, 200);
    const res = await request(limited).get('/api/products/categories');
    assert.equal(res.status, 429);
    assert.match(res.body.error.message, /Too many requests/);
    assert.equal((await request(limited).post('/api/payments/flutterwave/webhook').send({})).status, 401, 'webhook still reaches its own check');
  });

  test('login: 10 per IP per 15 minutes by default', async () => {
    const strict = createApp({ loginFailuresPerAccount: 1000 });
    for (let i = 0; i < 10; i++) await request(strict).post('/api/auth/login').send({ email: `x${i}@example.com`, password: 'nope-nope' });
    assert.equal((await request(strict).post('/api/auth/login').send({ email: 'y@example.com', password: 'nope-nope' })).status, 429);
  });

  test('login: 5 failed sign-ins on one account pause it, from any IP; correct sign-ins don’t count', async () => {
    const proxied = createApp({ authRateLimit: 1000, trustProxy: 1 });
    await user('target@example.com');
    for (let i = 0; i < 3; i++) assert.equal((await request(proxied).post('/api/auth/login').set('X-Forwarded-For', '10.0.0.1').send({ email: 'target@example.com', password: 'password123' })).status, 200);
    for (let i = 0; i < 5; i++) {
      const res = await request(proxied).post('/api/auth/login').set('X-Forwarded-For', `10.0.1.${i}`).send({ email: 'Target@Example.com', password: 'wrong password' });
      assert.equal(res.status, 401);
    }
    const blocked = await request(proxied).post('/api/auth/login').set('X-Forwarded-For', '10.0.2.1').send({ email: 'target@example.com', password: 'password123' });
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.error.message, /failed sign-ins for this account/);
    assert.equal((await request(proxied).post('/api/auth/login').send({ email: 'other@example.com', password: 'x' })).status, 401, 'other accounts unaffected');
  });

  test('register: 10 per IP per hour; verify-email: 10 per IP per 15 minutes', async () => {
    const strict = createApp({});
    for (let i = 0; i < 10; i++) await request(strict).post('/api/auth/register').send({ ...validBuyer, email: `r${i}@example.com` });
    assert.equal((await request(strict).post('/api/auth/register').send({ ...validBuyer, email: 'r99@example.com' })).status, 429);
    for (let i = 0; i < 10; i++) await request(strict).post('/api/auth/verify-email').send({ token: 'x' });
    assert.equal((await request(strict).post('/api/auth/verify-email').send({ token: 'x' })).status, 429);
  });

  test('TRUST_PROXY: behind a proxy each visitor is counted by their own IP', async () => {
    const proxied = createApp({ globalRateLimit: 2, trustProxy: 1 });
    for (const ip of ['1.1.1.1', '1.1.1.1', '2.2.2.2', '2.2.2.2']) assert.equal((await request(proxied).get('/api/products/categories').set('X-Forwarded-For', ip)).status, 200, ip);
    assert.equal((await request(proxied).get('/api/products/categories').set('X-Forwarded-For', '1.1.1.1')).status, 429);
  });
});

describe('fix: no verification links or SMS codes in production logs', () => {
  test('the console mailer and SMS hide the message in production', async () => {
    const lines = [];
    const original = console.log;
    console.log = (m) => lines.push(String(m));
    try {
      await createMailer({ provider: 'console', production: true }).send({ to: 'a@example.com', subject: 'Confirm', text: 'Open https://ticsto.test/verify-email?token=SECRET-TOKEN' });
      await createSms({ provider: 'console', production: true }).send({ to: '+2348000000000', text: 'Your TICSTO code is 123456.' });
    } finally {
      console.log = original;
    }
    const out = lines.join('\n');
    assert.doesNotMatch(out, /SECRET-TOKEN|123456/);
    assert.match(out, /To: a@example.com/);
  });
});

describe('fix: the seller’s legal ID name is encrypted', () => {
  const doc = (shop, extra = {}) => ({
    shop: shop._id,
    phone: '+2348011111111',
    address: { phone: '+2348011111111', line1: '1 Road', city: 'Lagos', region: 'Lagos', country: 'NG' },
    payoutAccountNumberEncrypted: encryptString('0123456789'),
    ...extra,
  });

  test('stored only encrypted (no plain copy anywhere in the record); decrypted for the server and admins', async () => {
    const shop = await shopFor('enc@example.com', 'enc');
    await ShopVerification.create(doc(shop, { legalName: 'Adaeze Okafor', address: { fullName: 'Adaeze Okafor', phone: '+2348011111111', line1: '1 Road', city: 'Lagos', region: 'Lagos', country: 'NG' } }));
    const raw = await ShopVerification.collection.findOne({ shop: shop._id });
    assert.doesNotMatch(JSON.stringify(raw), /Adaeze|Okafor/i);
    assert.equal(raw.legalName, undefined);
    assert.equal(legalNameOf(await ShopVerification.findOne({ shop: shop._id })), 'Adaeze Okafor');

    await user('admin@example.com', 'admin');
    const detail = await request(app).get(`/api/admin/shops/${shop.id}`).set('Cookie', await login('admin@example.com'));
    assert.equal(detail.body.shop.verification.legalName, 'Adaeze Okafor');
  });

  test('a new application stores the name encrypted, and the seller still sees their own', async () => {
    const cookie = sessionCookie(await request(app).post('/api/auth/register').send(validBuyer));
    await User.updateOne({ email: validBuyer.email }, { emailVerified: true });
    const fields = { shopName: 'Ada Fabrics', legalName: 'Adaeze Okafor', phone: '0801 234 5678', addressLine1: '12 Market Road', city: 'Abeokuta', region: 'Ogun', country: 'NG', payoutMethod: 'bank', payoutProvider: 'Access Bank', payoutAccountName: 'Adaeze Okafor', payoutAccountNumber: '0123456789' };
    const req = request(app).post('/api/shops/application').set('Cookie', cookie);
    for (const [k, v] of Object.entries(fields)) req.field(k, v);
    const res = await req.attach('governmentId', Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('ID'.repeat(40))]), { filename: 'id.jpg', contentType: 'image/jpeg' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.shop.application.legalName, 'Adaeze Okafor');
    const raw = await ShopVerification.collection.findOne({ shop: new mongoose.Types.ObjectId(res.body.shop.id) });
    assert.doesNotMatch(JSON.stringify(raw), /Adaeze/);
  });

  test('migration: plain-text names are encrypted once, safely, and the name match keeps working', async () => {
    const shop = await shopFor('old@example.com', 'old');
    await Shop.updateOne({ _id: shop._id }, { payout: { currency: 'NGN', method: 'bank', bankCode: '044', accountName: 'Adaeze Okafor', accountLast4: '6789', review: { status: 'unverified' } } });
    // A record written before encryption: plain name, copied into the address.
    await ShopVerification.collection.insertOne({ ...doc(shop), legalName: 'Adaeze Okafor', address: { fullName: 'Adaeze Okafor', phone: '+2348011111111', line1: '1 Road', city: 'Lagos', country: 'NG' } });
    assert.equal(await encryptLegalNames(), 1);
    assert.equal(await encryptLegalNames(), 0, 'safe to repeat');
    const raw = await ShopVerification.collection.findOne({ shop: shop._id });
    assert.doesNotMatch(JSON.stringify(raw), /Adaeze/);
    assert.equal(legalNameOf(await ShopVerification.findOne({ shop: shop._id })), 'Adaeze Okafor');

    const flutterwave = { resolveAccount: async () => ({ accountName: 'OKAFOR ADAEZE' }) };
    await checkAccountName(await Shop.findById(shop._id), flutterwave);
    assert.equal((await Shop.findById(shop._id)).payout.review.nameMatch, 'match');
  });
});

describe('checked: authorization (no IDOR, no admin access for others)', () => {
  async function setup() {
    const alpha = await shopFor('alpha@example.com', 'alpha');
    const beta = await shopFor('beta@example.com', 'beta');
    const ada = await user('ada@example.com');
    await user('bola@example.com');
    const adaOrder = await order(alpha, ada);
    const dispute = await Dispute.create({ order: adaOrder._id, buyer: ada._id, shop: alpha._id, reason: 'damaged', description: 'Torn.' });
    const cat = await Category.create({ name: 'Fashion', slug: 'fashion' });
    const product = await Product.create({ shop: alpha._id, category: cat._id, title: 'Alpha item', slug: 'alpha-item', priceUsdCents: 1000, stock: 3, status: 'approved' });
    return { alpha, beta, adaOrder, dispute, product };
  }

  test('a buyer can’t see or act on another buyer’s checkout, order, dispute or reviews', async () => {
    const { adaOrder, dispute } = await setup();
    const bola = await login('bola@example.com');
    const checks = [
      ['get', `/api/checkout/${adaOrder.checkoutId}`],
      ['post', `/api/checkout/${adaOrder.checkoutId}/cancel`],
      ['post', `/api/orders/${adaOrder.id}/confirm-delivery`],
      ['get', `/api/orders/${adaOrder.id}/reviews`],
      ['get', `/api/disputes/${dispute.id}`],
      ['get', `/api/disputes/by-order/${adaOrder.id}`],
    ];
    for (const [method, url] of checks) {
      const res = await request(app)[method](url).set('Cookie', bola);
      assert.equal(res.status, 404, `${method} ${url}`);
    }
    const dispute2 = await request(app).post(`/api/orders/${adaOrder.id}/dispute`).set('Cookie', bola).send({ reason: 'damaged', description: 'Not mine but trying.' });
    assert.equal(dispute2.status, 404);
    assert.equal((await request(app).get('/api/orders/mine').set('Cookie', bola)).body.orders.length, 0);
    assert.equal((await Order.findById(adaOrder._id)).status, 'shipped', 'unchanged');
  });

  test('a seller can’t ship, read or edit another shop’s orders and products', async () => {
    const { adaOrder, product } = await setup();
    await Order.updateOne({ _id: adaOrder._id }, { status: 'paid' });
    const beta = await login('beta@example.com');
    assert.equal((await request(app).post(`/api/seller/orders/${adaOrder.id}/ship`).set('Cookie', beta).send({})).status, 404);
    assert.equal((await request(app).get('/api/seller/orders').set('Cookie', beta)).body.orders.length, 0);
    assert.equal((await request(app).get(`/api/seller/products/${product.id}`).set('Cookie', beta)).status, 404);
    assert.equal((await request(app).patch(`/api/seller/products/${product.id}`).set('Cookie', beta).send({ title: 'Hijacked title' })).status, 404);
    assert.equal((await request(app).delete(`/api/seller/products/${product.id}`).set('Cookie', beta)).status, 404);
    assert.equal((await Product.findById(product._id)).title, 'Alpha item');
    assert.equal((await request(app).get('/api/seller/payouts').set('Cookie', beta)).body.payouts.length, 0);
    assert.equal((await request(app).get('/api/seller/disputes').set('Cookie', beta)).body.disputes.length, 0);
  });

  test('buyers and sellers get 403 on every /api/admin route; signed-out visitors 401', async () => {
    const { alpha, adaOrder, dispute } = await setup();
    const id = new mongoose.Types.ObjectId();
    const routes = [
      ['get', '/api/admin/dashboard'], ['get', '/api/admin/shops'], ['get', `/api/admin/shops/${alpha.id}`], ['get', `/api/admin/shops/${alpha.id}/documents/${id}`],
      ['post', `/api/admin/shops/${alpha.id}/approve`], ['post', `/api/admin/shops/${alpha.id}/suspend`], ['get', '/api/admin/users'], ['post', `/api/admin/users/${id}/ban`],
      ['get', '/api/admin/actions'], ['get', '/api/admin/products'], ['get', '/api/admin/orders'], ['get', `/api/admin/orders/${adaOrder.id}`], ['patch', `/api/admin/categories/${id}`],
      ['get', '/api/admin/payouts'], ['post', '/api/admin/payouts/runs'], ['post', `/api/admin/payouts/runs/${id}/approve`], ['post', `/api/admin/shops/${alpha.id}/payout-account/approve`],
      ['post', `/api/admin/shops/${alpha.id}/payout-account/recheck`], ['get', '/api/admin/disputes'], ['post', `/api/admin/disputes/${dispute.id}/decide`], ['get', '/api/admin/refunds'],
      ['post', `/api/admin/orders/${adaOrder.id}/refund`], ['get', '/api/admin/reviews'], ['get', '/api/admin/reports'], ['get', '/api/admin/posts'], ['post', '/api/admin/posts'],
      ['post', `/api/admin/shops/${alpha.id}/new-seller-hold/waive`],
    ];
    const buyer = await login('ada@example.com');
    const seller = await login('alpha@example.com');
    for (const [method, url] of routes) {
      assert.equal((await request(app)[method](url).set('Cookie', buyer).send({ reason: 'trying it' })).status, 403, `buyer ${method} ${url}`);
      assert.equal((await request(app)[method](url).set('Cookie', seller).send({ reason: 'trying it' })).status, 403, `seller ${method} ${url}`);
      assert.equal((await request(app)[method](url).send({})).status, 401, `anonymous ${method} ${url}`);
    }
  });
});

describe('checked: injection and mass assignment', () => {
  test('query operators in JSON bodies are rejected, not run', async () => {
    await user('ada@example.com');
    for (const body of [{ email: { $gt: '' }, password: { $gt: '' } }, { email: 'ada@example.com', password: { $ne: 'x' } }, { email: { $regex: '.*' }, password: 'password123' }]) {
      const res = await request(app).post('/api/auth/login').send(body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(sessionCookie(res), undefined);
    }
    const token = await request(app).post('/api/auth/verify-email').send({ token: { $ne: null } });
    assert.deepEqual([token.status, token.body.error.code], [400, 'link_invalid']);
    const quote = await request(app).post('/api/cart/quote').send({ items: [{ productId: { $gt: '' }, qty: 1 }], country: 'NG' });
    assert.equal(quote.status, 400);
  });

  test('operators or regex in query strings are ignored or escaped', async () => {
    assert.equal((await request(app).get('/api/products?q[$ne]=x&status[$ne]=approved')).status, 200);
    await user('admin@example.com', 'admin');
    const admin = await login('admin@example.com');
    const res = await request(app).get(`/api/admin/users?q=${encodeURIComponent('.*(a+)+$')}`).set('Cookie', admin);
    assert.equal(res.status, 200);
    assert.equal(res.body.users.length, 0, 'treated as text, not a pattern');
  });

  test('registration can’t set role, verification or ban fields; profile updates can’t either', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...validBuyer, role: 'admin', emailVerified: true, isActive: true, sessionVersion: 9 });
    assert.equal(res.status, 201);
    const u = await User.findOne({ email: validBuyer.email });
    assert.deepEqual([u.role, u.emailVerified, u.sessionVersion], ['buyer', false, 0]);
    await request(app).patch('/api/auth/me').set('Cookie', sessionCookie(res)).send({ name: 'Ada B', role: 'admin', emailVerified: true });
    const after = await User.findById(u._id);
    assert.deepEqual([after.name, after.role, after.emailVerified], ['Ada B', 'buyer', false]);
  });

  test('a seller can’t set a product’s status, shop or rating', async () => {
    const alpha = await shopFor('alpha@example.com', 'alpha');
    const other = await shopFor('beta@example.com', 'beta');
    const cat = await Category.create({ name: 'Fashion', slug: 'fashion' });
    const seller = await login('alpha@example.com');
    const res = await request(app).post('/api/seller/products').set('Cookie', seller).send({ title: 'Wrapper', category: cat.id, price: '10.00', stock: 2, status: 'approved', shop: other.id, ratingAvg: 5 });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const p = await Product.findById(res.body.product.id);
    assert.deepEqual([p.status, String(p.shop), p.ratingAvg], ['draft', String(alpha._id), 0]);
  });
});
