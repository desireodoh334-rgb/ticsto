import { clearDb, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { AdminAction, Category, Order, Product, Review, Shop, User } from '../src/models/index.js';
import { seedCategories } from '../src/services/categorySeed.js';
import { editReview, replyToReview } from '../src/services/reviews.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp({ authRateLimit: 1000, imageStore: { upload() {}, remove() {} } });
const DAY = 24 * 60 * 60 * 1000;

before(startDb);
after(stopDb);
beforeEach(async () => {
  await clearDb();
  await seedCategories();
});

async function account(email, role = 'buyer', name) {
  return User.create({ name: name ?? email.split('@')[0], email, country: 'NG', role, passwordHash: await hashPassword('password123') });
}
const login = async (email) => sessionCookie(await request(app).post('/api/auth/login').send({ email, password: 'password123' }));

// A completed order for two products from "ada", bought by Bola Adewale.
async function setup({ status = 'completed', completedDaysAgo = 1 } = {}) {
  const owner = await account('seller@example.com', 'seller');
  const shop = await Shop.create({ owner: owner._id, name: 'Ada Fabrics', slug: 'ada', country: 'NG', status: 'approved' });
  const cat = await Category.findOne({ slug: 'fashion' });
  const mk = (title) => Product.create({ shop: shop._id, category: cat._id, title, slug: title.toLowerCase(), priceUsdCents: 2000, stock: 5, status: 'approved', images: [{ url: 'https://images.test/a.jpg', publicId: 'a' }] });
  const [p1, p2] = [await mk('Adire'), await mk('Ankara')];
  const buyer = await account('bola@example.com', 'buyer', 'Bola Adewale');
  const order = await Order.create({
    orderNumber: `TIC-261104-${randomUUID().slice(0, 6).toUpperCase()}`,
    checkoutId: randomUUID(),
    buyer: buyer._id,
    shop: shop._id,
    items: [p1, p2].map((p) => ({ product: p._id, title: p.title, unitPriceUsdCents: 2000, qty: 1, commissionRate: 0.05, commissionCents: 100 })),
    amounts: { subtotalCents: 4000, shippingCents: 0, totalCents: 4000, commissionRate: 0.05, commissionCents: 200, feePayer: 'platform', sellerNetCents: 3800 },
    charge: { currency: 'NGN', fxRate: 1500, fxSource: 'flutterwave', fxLockedAt: new Date(), subtotalMinor: 6_000_000, shippingMinor: 0, totalMinor: 6_000_000, commissionMinor: 300_000, sellerNetMinor: 5_700_000 },
    shippingAddress: { fullName: 'Bola', phone: '+234 800 000 0001', line1: '1', city: 'Lagos', region: 'Lagos', country: 'NG' },
    payment: { txRef: 'ticsto-x-1', status: 'successful' },
    reservation: { status: 'consumed', expiresAt: new Date() },
    status,
    completedAt: new Date(Date.now() - completedDaysAgo * DAY),
    escrow: { status: 'released' },
  });
  return { shop, p1, p2, order, buyer: await login('bola@example.com'), seller: await login('seller@example.com') };
}
const write = (ctx, body) => request(app).post(`/api/orders/${ctx.order.id}/reviews`).set('Cookie', ctx.buyer).send(body);

describe('writing reviews', () => {
  test('one review per product per completed order; ratings update; the name is shortened', async () => {
    const ctx = await setup();
    const res = await write(ctx, { productId: ctx.p1.id, rating: 4, body: 'Lovely colours.' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal((await write(ctx, { productId: ctx.p1.id, rating: 5 })).status, 409, 'once per product');
    assert.equal((await write(ctx, { productId: ctx.p2.id, rating: 2 })).status, 201, 'the other product is separate');
    assert.equal((await write(ctx, { productId: ctx.p1.id, rating: 6 })).status, 400);

    const pub = await request(app).get(`/api/products/${ctx.p1.id}/reviews`);
    assert.equal(pub.body.ratingAvg, 4);
    assert.equal(pub.body.reviews[0].reviewer, 'Bola A.');
    assert.ok(!JSON.stringify(pub.body).includes('bola@example.com'));
    const shop = await request(app).get('/api/shops/ada/reviews');
    assert.deepEqual([shop.body.ratingAvg, shop.body.ratingCount], [3, 2]);
  });

  test('only for completed orders, not refunded ones, and within 90 days', async () => {
    for (const status of ['paid', 'shipped', 'refunded', 'partially_refunded', 'disputed']) {
      await clearDb();
      await seedCategories();
      const ctx = await setup({ status });
      assert.equal((await write(ctx, { productId: ctx.p1.id, rating: 5 })).status, 409, status);
    }
    await clearDb();
    await seedCategories();
    const old = await setup({ completedDaysAgo: 91 });
    assert.equal((await write(old, { productId: old.p1.id, rating: 5 })).status, 409);
  });

  test('only the buyer, only products in the order', async () => {
    const ctx = await setup();
    await account('other@example.com');
    assert.equal((await request(app).post(`/api/orders/${ctx.order.id}/reviews`).set('Cookie', await login('other@example.com')).send({ productId: ctx.p1.id, rating: 5 })).status, 404);
    assert.equal((await write(ctx, { productId: ctx.shop.id, rating: 5 })).status, 404);
  });

  test('the buyer can edit for 30 days', async () => {
    const ctx = await setup();
    const { body } = await write(ctx, { productId: ctx.p1.id, rating: 2, body: 'Late' });
    const edited = await request(app).put(`/api/reviews/${body.review.id}`).set('Cookie', ctx.buyer).send({ rating: 4, body: 'Late, but good quality' });
    assert.equal(edited.status, 200);
    assert.equal((await Product.findById(ctx.p1._id)).ratingAvg, 4);
    const review = await Review.findById(body.review.id);
    await assert.rejects(editReview(review._id, review.buyer, { rating: 1 }, Date.now() + 31 * DAY), /30 days/);
    const mine = await request(app).get(`/api/orders/${ctx.order.id}/reviews`).set('Cookie', ctx.buyer);
    assert.ok(mine.body.canReviewUntil);
    assert.equal(mine.body.items.find((i) => i.productId === ctx.p1.id).review.rating, 4);
  });
});

describe('seller replies', () => {
  test('one public reply, editable for 7 days; only the shop’s seller', async () => {
    const ctx = await setup();
    const { body } = await write(ctx, { productId: ctx.p1.id, rating: 3 });
    const reply = (cookie, text) => request(app).put(`/api/seller/reviews/${body.review.id}/reply`).set('Cookie', cookie).send({ body: text });
    assert.equal((await reply(ctx.seller, 'Thank you, Bola!')).status, 200);
    assert.equal((await reply(ctx.seller, 'Thank you so much, Bola!')).status, 200, 'edit');
    const pub = await request(app).get(`/api/products/${ctx.p1.id}/reviews`);
    assert.deepEqual([pub.body.reviews[0].sellerReply.body, pub.body.reviews[0].sellerReply.edited], ['Thank you so much, Bola!', true]);
    const owner = await User.findOne({ email: 'seller@example.com' });
    await assert.rejects(replyToReview(body.review.id, owner._id, 'Too late', Date.now() + 8 * DAY), /7 days/);

    await account('seller2@example.com', 'seller');
    await Shop.create({ owner: (await User.findOne({ email: 'seller2@example.com' }))._id, name: 'Other', slug: 'other', country: 'NG', status: 'approved' });
    assert.equal((await reply(await login('seller2@example.com'), 'Not my review')).status, 404);
  });
});

describe('admin', () => {
  test('hiding needs a reason, removes it from ratings, and is logged; showing restores it', async () => {
    const ctx = await setup();
    const { body } = await write(ctx, { productId: ctx.p1.id, rating: 1, body: 'Abusive text' });
    await account('admin@example.com', 'admin');
    const admin = await login('admin@example.com');
    assert.equal((await request(app).post(`/api/admin/reviews/${body.review.id}/hide`).set('Cookie', admin).send({})).status, 400);
    assert.equal((await request(app).post(`/api/admin/reviews/${body.review.id}/hide`).set('Cookie', admin).send({ reason: 'Abusive language' })).status, 200);
    assert.equal((await Product.findById(ctx.p1._id)).ratingCount, 0);
    assert.equal((await request(app).get(`/api/products/${ctx.p1.id}/reviews`)).body.total, 0);
    const mine = await request(app).get(`/api/orders/${ctx.order.id}/reviews`).set('Cookie', ctx.buyer);
    const own = mine.body.items.find((i) => i.productId === ctx.p1.id).review;
    assert.deepEqual([own.hidden, own.canEditUntil], [true, null]);
    assert.ok(!JSON.stringify(mine.body).includes('Abusive language'), 'the reason is for admins');
    assert.equal((await AdminAction.findOne({ action: 'review_hidden' })).reason, 'Abusive language');

    assert.equal((await request(app).post(`/api/admin/reviews/${body.review.id}/show`).set('Cookie', admin).send({ reason: 'Hidden by mistake' })).status, 200);
    assert.equal((await Product.findById(ctx.p1._id)).ratingCount, 1);
    assert.equal((await request(app).get('/api/admin/reviews').set('Cookie', ctx.buyer)).status, 403);
  });
});
