import { clearDb, fakeFlutterwave, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AdminAction, Category, Order, Product, Shop, User } from '../src/models/index.js';
import { seedCategories } from '../src/services/categorySeed.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp({ authRateLimit: 1000, imageStore: { upload() {}, remove() {} }, flutterwave: fakeFlutterwave() });

before(startDb);
after(stopDb);
beforeEach(async () => {
  await clearDb();
  await seedCategories();
});

async function account(email, role = 'buyer') {
  return User.create({ name: email.split('@')[0], email, country: 'NG', role, passwordHash: await hashPassword('password123') });
}
const login = (email) => request(app).post('/api/auth/login').send({ email, password: 'password123' });
const cookieFor = async (email) => sessionCookie(await login(email));

// An approved seller with one live product and one paid order to ship.
async function sellerWithOrder() {
  const owner = await account('seller@example.com', 'seller');
  const shop = await Shop.create({ owner: owner._id, name: 'Ada Fabrics', slug: 'ada', country: 'NG', status: 'approved', shippingFeeUsdCents: 500 });
  const cat = await Category.findOne({ slug: 'fashion' });
  const product = await Product.create({ shop: shop._id, category: cat._id, title: 'Adire', slug: 'adire', priceUsdCents: 2000, stock: 5, status: 'approved', images: [{ url: 'https://images.test/a.jpg', publicId: 'a' }] });
  const order = await Order.create({
    orderNumber: 'TIC-261103-PAID01',
    checkoutId: randomUUID(),
    buyer: new mongoose.Types.ObjectId(),
    shop: shop._id,
    items: [{ product: product._id, title: 'Adire', unitPriceUsdCents: 2000, qty: 1, commissionRate: 0.05, commissionCents: 100 }],
    amounts: { subtotalCents: 2000, shippingCents: 500, totalCents: 2500, commissionRate: 0.05, commissionCents: 100, feePayer: 'platform', sellerNetCents: 2400 },
    charge: { currency: 'NGN', fxRate: 1500, fxSource: 'flutterwave', fxLockedAt: new Date(), subtotalMinor: 3_000_000, shippingMinor: 750_000, totalMinor: 3_750_000, commissionMinor: 150_000, sellerNetMinor: 3_600_000 },
    shippingAddress: { fullName: 'B', phone: '+234 800 000 0001', line1: '1', city: 'Lagos', region: 'Lagos', country: 'NG' },
    payment: { txRef: 'ticsto-x-1', status: 'successful', flwTransactionId: '1', paidAt: new Date() },
    reservation: { status: 'consumed', expiresAt: new Date() },
    status: 'paid',
    escrow: { status: 'held', heldAt: new Date() },
  });
  return { owner, shop, product, order };
}

const adminCookie = async () => {
  if (!(await User.exists({ email: 'admin@example.com' }))) await account('admin@example.com', 'admin');
  return cookieFor('admin@example.com');
};
const post = async (path, body) => request(app).post(path).set('Cookie', await adminCookie()).send(body);

describe('suspending a shop', () => {
  test('needs a typed reason', async () => {
    const { shop } = await sellerWithOrder();
    const res = await post(`/api/admin/shops/${shop.id}/suspend`, { reason: ' ' });
    assert.equal(res.status, 400);
    assert.match(res.body.error.fields.reason, /reason/);
    assert.equal((await Shop.findById(shop._id)).status, 'approved');
  });

  test('hides the products and stops new orders, but the seller can still ship paid orders and see payouts', async () => {
    const { shop, product, order } = await sellerWithOrder();
    assert.equal((await post(`/api/admin/shops/${shop.id}/suspend`, { reason: 'Selling counterfeit goods' })).status, 200);

    assert.equal((await request(app).get(`/api/products/${product.id}`)).status, 404);
    assert.equal((await request(app).get('/api/products')).body.products.length, 0);
    const quote = await request(app).post('/api/cart/quote').send({ items: [{ productId: product.id, qty: 1 }], country: 'NG' });
    assert.equal(quote.body.quote.canCheckout, false);
    assert.equal(quote.body.quote.unavailable.length, 1);

    const seller = await cookieFor('seller@example.com');
    assert.equal((await request(app).get('/api/seller/products').set('Cookie', seller)).status, 403);
    assert.equal((await request(app).get('/api/seller/orders').set('Cookie', seller)).body.orders.length, 1);
    assert.equal((await request(app).post(`/api/seller/orders/${order.id}/ship`).set('Cookie', seller).send({})).status, 200);
    assert.equal((await request(app).get('/api/seller/payouts').set('Cookie', seller)).status, 200);
    assert.equal((await request(app).put('/api/seller/payout-account').set('Cookie', seller).send({ bankCode: '044', accountNumber: '0123456789', accountName: 'Ada' })).status, 403);
  });

  test('reinstating restores the shop; both decisions are in the log with the admin and reason', async () => {
    const { shop, product } = await sellerWithOrder();
    await post(`/api/admin/shops/${shop.id}/suspend`, { reason: 'Selling counterfeit goods' });
    assert.equal((await post(`/api/admin/shops/${shop.id}/suspend`, { reason: 'Again please' })).status, 409);
    assert.equal((await post(`/api/admin/shops/${shop.id}/reinstate`, { reason: 'Seller proved the goods are genuine' })).status, 200);
    assert.equal((await request(app).get(`/api/products/${product.id}`)).status, 200);

    const detail = await request(app).get(`/api/admin/shops/${shop.id}`).set('Cookie', await adminCookie());
    assert.deepEqual(detail.body.shop.actions.map((a) => [a.action, a.reason, a.admin.email]), [
      ['shop_reinstated', 'Seller proved the goods are genuine', 'admin@example.com'],
      ['shop_suspended', 'Selling counterfeit goods', 'admin@example.com'],
    ]);
  });
});

describe('banning an account', () => {
  test('signs it out everywhere, blocks sign-in, and suspends its shop', async () => {
    const { owner, shop } = await sellerWithOrder();
    const seller = await cookieFor('seller@example.com');
    const res = await post(`/api/admin/users/${owner.id}/ban`, { reason: 'Fraudulent listings' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.user.banned, true);
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', seller)).status, 401);
    const again = await login('seller@example.com');
    assert.equal(again.status, 403);
    assert.equal((await Shop.findById(shop._id)).status, 'suspended');
    assert.equal((await post(`/api/admin/shops/${shop.id}/reinstate`, { reason: 'Trying to reinstate' })).status, 409, 'unban first');
  });

  test('a pending application is turned down', async () => {
    const user = await account('applicant@example.com');
    const shop = await Shop.create({ owner: user._id, name: 'Pending', slug: 'pending', country: 'NG', status: 'pending' });
    await post(`/api/admin/users/${user.id}/ban`, { reason: 'Stolen identity documents' });
    assert.equal((await Shop.findById(shop._id)).status, 'rejected');
  });

  test('admins can’t be banned, nobody can ban themselves, and a reason is required', async () => {
    const other = await account('other-admin@example.com', 'admin');
    assert.equal((await post(`/api/admin/users/${other.id}/ban`, { reason: 'Testing the rule' })).status, 409);
    const me = await User.findOne({ email: 'admin@example.com' });
    assert.equal((await post(`/api/admin/users/${me.id}/ban`, { reason: 'Testing the rule' })).status, 409);
    const buyer = await account('buyer@example.com');
    assert.equal((await post(`/api/admin/users/${buyer.id}/ban`, {})).status, 400);
  });

  test('unbanning lets them sign in again; the shop stays suspended until reinstated', async () => {
    const { owner, shop } = await sellerWithOrder();
    await post(`/api/admin/users/${owner.id}/ban`, { reason: 'Fraudulent listings' });
    assert.equal((await post(`/api/admin/users/${owner.id}/unban`, { reason: 'Appeal accepted' })).status, 200);
    assert.equal((await login('seller@example.com')).status, 200);
    assert.equal((await Shop.findById(shop._id)).status, 'suspended');
    const detail = await request(app).get(`/api/admin/users/${owner.id}`).set('Cookie', await adminCookie());
    assert.deepEqual(detail.body.actions.map((a) => a.action), ['user_unbanned', 'user_banned']);
  });

  test('only admins can do any of this', async () => {
    const { owner, shop } = await sellerWithOrder();
    const buyer = await account('buyer@example.com');
    const cookie = await cookieFor('buyer@example.com');
    assert.equal((await request(app).post(`/api/admin/users/${owner.id}/ban`).set('Cookie', cookie).send({ reason: 'Not allowed here' })).status, 403);
    assert.equal((await request(app).post(`/api/admin/shops/${shop.id}/suspend`).set('Cookie', cookie).send({ reason: 'Not allowed here' })).status, 403);
    assert.equal((await request(app).get('/api/admin/users').set('Cookie', cookie)).status, 403);
    assert.ok(buyer);
  });
});

describe('admin action log', () => {
  test('existing decisions are logged too, and entries can’t be changed', async () => {
    const user = await account('applicant@example.com');
    const shop = await Shop.create({ owner: user._id, name: 'New', slug: 'new', country: 'NG', status: 'pending' });
    await post(`/api/admin/shops/${shop.id}/reject`, { reason: 'The ID photo is blurry' });
    const log = await request(app).get(`/api/admin/actions?targetType=shop&targetId=${shop.id}`).set('Cookie', await adminCookie());
    assert.equal(log.body.actions[0].action, 'shop_rejected');
    assert.equal(log.body.actions[0].reason, 'The ID photo is blurry');

    const entry = await AdminAction.findOne();
    await assert.rejects(AdminAction.updateOne({ _id: entry._id }, { reason: 'changed' }), /append-only/);
    await assert.rejects(AdminAction.deleteOne({ _id: entry._id }), /append-only/);
  });

  test('the users list finds accounts by name or email', async () => {
    await account('bola@example.com');
    await account('chidi@example.com');
    const res = await request(app).get('/api/admin/users?q=BOLA').set('Cookie', await adminCookie());
    assert.deepEqual(res.body.users.map((u) => u.email), ['bola@example.com']);
  });
});
