import { clearDb, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AdminAction, Category, ListingReport, Product, Shop, User } from '../src/models/index.js';
import { seedCategories } from '../src/services/categorySeed.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp({ authRateLimit: 1000, imageStore: { upload() {}, remove() {} } });

before(startDb);
after(stopDb);
beforeEach(async () => {
  await clearDb();
  await seedCategories();
});

async function account(email, role = 'buyer') {
  return User.create({ name: email.split('@')[0], email, country: 'NG', role, passwordHash: await hashPassword('password123') });
}
const login = async (email) => sessionCookie(await request(app).post('/api/auth/login').send({ email, password: 'password123' }));

async function listing(title = 'Fake designer bag') {
  const owner = (await User.findOne({ email: 'seller@example.com' })) ?? (await account('seller@example.com', 'seller'));
  const shop = (await Shop.findOne({ owner: owner._id })) ?? (await Shop.create({ owner: owner._id, name: 'Shop', slug: 'shop', country: 'NG', status: 'approved' }));
  const cat = await Category.findOne({ slug: 'fashion' });
  return Product.create({ shop: shop._id, category: cat._id, title, slug: title.toLowerCase().replace(/\s+/g, '-'), priceUsdCents: 2000, stock: 5, status: 'approved', images: [{ url: 'https://images.test/a.jpg', publicId: 'a' }] });
}
const report = (cookie, product, body = { reason: 'counterfeit', details: 'Logo is wrong' }) => request(app).post(`/api/products/${product.id}/report`).set('Cookie', cookie).send(body);

test('signed-in users report a listing once; the reporter only hears “thanks”', async () => {
  const product = await listing();
  assert.equal((await request(app).post(`/api/products/${product.id}/report`).send({ reason: 'scam' })).status, 401);
  await account('a@example.com');
  const a = await login('a@example.com');
  const res = await report(a, product);
  assert.equal(res.status, 201);
  assert.deepEqual(res.body, { message: 'Thanks, we’ll review it.' });
  assert.equal((await report(a, product)).status, 409, 'one open report per user per product');
  assert.equal((await report(a, product, { reason: 'nonsense' })).status, 400);
  assert.equal((await report(await login('seller@example.com'), product)).status, 409, 'not your own');
  assert.equal((await Product.findById(product._id)).status, 'approved', 'never hidden automatically');
});

test('at most 10 reports a day per user', async () => {
  await account('a@example.com');
  const a = await login('a@example.com');
  for (let i = 0; i < 10; i++) assert.equal((await report(a, await listing(`Item ${i}`))).status, 201);
  assert.equal((await report(a, await listing('Item 10'))).status, 429);
});

test('admins see the most-reported products first and can dismiss with a reason', async () => {
  const p1 = await listing('One');
  const p2 = await listing('Two');
  for (const email of ['a@example.com', 'b@example.com']) {
    await account(email);
    await report(await login(email), p2);
  }
  await report(await login('a@example.com'), p1, { reason: 'offensive' });
  await account('admin@example.com', 'admin');
  const admin = await login('admin@example.com');
  const q = await request(app).get('/api/admin/reports').set('Cookie', admin);
  assert.deepEqual(q.body.products.map((p) => [p.product.title, p.count]), [['Two', 2], ['One', 1]]);
  assert.deepEqual(q.body.products[0].reasons, { counterfeit: 2 });
  const detail = await request(app).get(`/api/admin/reports/products/${p2.id}`).set('Cookie', admin);
  assert.equal(detail.body.reports.length, 2);

  assert.equal((await request(app).post(`/api/admin/reports/products/${p1.id}/dismiss`).set('Cookie', admin).send({})).status, 400);
  assert.equal((await request(app).post(`/api/admin/reports/products/${p1.id}/dismiss`).set('Cookie', admin).send({ reason: 'Not offensive' })).status, 200);
  assert.equal(await ListingReport.countDocuments({ status: 'dismissed' }), 1);
  assert.equal((await request(app).get('/api/admin/reports').set('Cookie', admin)).body.products.length, 1);
  // Once dismissed, the same user can report it again later.
  assert.equal((await report(await login('a@example.com'), p1, { reason: 'offensive' })).status, 201);
});

test('taking action sends the product back to the seller with the reason, and can suspend the shop', async () => {
  const product = await listing();
  await account('a@example.com');
  await report(await login('a@example.com'), product);
  await account('admin@example.com', 'admin');
  const admin = await login('admin@example.com');
  const res = await request(app).post(`/api/admin/reports/products/${product.id}/action`).set('Cookie', admin).send({ reason: 'Counterfeit branded goods', suspendShop: true });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const p = await Product.findById(product._id);
  assert.deepEqual([p.status, p.rejectionReason], ['rejected', 'Counterfeit branded goods']);
  assert.equal((await Shop.findById(p.shop)).status, 'suspended');
  assert.equal(await ListingReport.countDocuments({ status: 'action_taken' }), 1);
  assert.deepEqual((await AdminAction.find().sort({ _id: 1 })).map((x) => x.action), ['report_actioned', 'product_rejected', 'shop_suspended']);
  assert.equal((await request(app).post(`/api/admin/reports/products/${product.id}/action`).set('Cookie', admin).send({ reason: 'Again please' })).status, 409);
  assert.equal((await request(app).get('/api/admin/reports').set('Cookie', await login('a@example.com'))).status, 403);
});
