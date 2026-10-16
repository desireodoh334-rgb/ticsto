import { clearDb, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Category, Product, Shop, User } from '../src/models/index.js';
import { seedCategories } from '../src/services/categorySeed.js';
import { hashPassword } from '../src/utils/password.js';
import { dollarsToCents } from '../src/validators/product.schemas.js';

// In-memory image store standing in for Cloudinary.
const store = {
  files: new Map(),
  removed: [],
  async upload(buffer) {
    const publicId = `test/${this.files.size + this.removed.length + 1}`;
    this.files.set(publicId, buffer);
    return { url: `https://images.test/${publicId}.jpg`, publicId };
  },
  async remove(publicId) {
    this.files.delete(publicId);
    this.removed.push(publicId);
  },
};

const app = createApp({ authRateLimit: 1000, imageStore: store });
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const TEXT = Buffer.from('definitely not an image, just some words');

before(async () => {
  await startDb();
  await Product.init(); // text index for search
});
after(stopDb);
beforeEach(async () => {
  await clearDb();
  await seedCategories();
  store.files.clear();
  store.removed.length = 0;
});

async function userCookie(email, { role = 'buyer', shopStatus } = {}) {
  const user = await User.create({ name: email, email, country: 'NG', role, passwordHash: await hashPassword('password123') });
  if (shopStatus) {
    await Shop.create({ owner: user.id, name: `${email} shop`, slug: email.split('@')[0], country: 'NG', status: shopStatus });
  }
  const res = await request(app).post('/api/auth/login').send({ email, password: 'password123' });
  return sessionCookie(res);
}
const sellerCookie = (email = 'seller@example.com') => userCookie(email, { role: 'seller', shopStatus: 'approved' });
const adminCookie = () => userCookie('admin@ticsto.test', { role: 'admin' });
const categoryId = async (slug = 'fashion') => (await Category.findOne({ slug })).id;

async function createProduct(cookie, fields = {}) {
  const res = await request(app)
    .post('/api/seller/products')
    .set('Cookie', cookie)
    .send({ title: 'Adire Tie-Dye Fabric', description: 'Indigo adire, 2 yards.', category: await categoryId(), price: '25.50', stock: 10, ...fields });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.product;
}

async function addPhoto(cookie, id, buf = JPEG) {
  return request(app).post(`/api/seller/products/${id}/images`).set('Cookie', cookie).attach('images', buf, 'photo.jpg');
}

// Seller creates, adds a photo, submits; admin approves. Returns the product id.
async function liveProduct(cookie, admin, fields) {
  const p = await createProduct(cookie, fields);
  await addPhoto(cookie, p.id);
  await request(app).post(`/api/seller/products/${p.id}/submit`).set('Cookie', cookie);
  const res = await request(app).post(`/api/admin/products/${p.id}/approve`).set('Cookie', admin);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return p.id;
}

describe('categories', () => {
  test('seeds the 15 v1 categories once, without Services', async () => {
    assert.equal(await Category.countDocuments(), 15);
    assert.deepEqual(await seedCategories(), { created: 0, total: 15 });
    assert.equal(await Category.exists({ name: /service/i }), null);
    const res = await request(app).get('/api/products/categories');
    assert.equal(res.body.categories[0].name, 'Fashion');
    assert.equal(res.body.categories.at(-1).name, 'Other');
  });

  test('re-seeding keeps an admin commission override', async () => {
    await Category.updateOne({ slug: 'electronics' }, { commissionRate: 0.03 });
    await seedCategories();
    assert.equal((await Category.findOne({ slug: 'electronics' })).commissionRate, 0.03);
  });

  test('admins can set and clear a commission override', async () => {
    const admin = await adminCookie();
    const id = await categoryId('books');
    const set = await request(app).patch(`/api/admin/categories/${id}`).set('Cookie', admin).send({ commissionRate: 0.08 });
    assert.equal(set.body.category.commissionRate, 0.08);
    const bad = await request(app).patch(`/api/admin/categories/${id}`).set('Cookie', admin).send({ commissionRate: 1.5 });
    assert.equal(bad.status, 400);
    const cleared = await request(app).patch(`/api/admin/categories/${id}`).set('Cookie', admin).send({ commissionRate: null });
    assert.equal(cleared.body.category.commissionRate, null);
    const list = await request(app).get('/api/admin/categories').set('Cookie', admin);
    assert.equal(list.body.defaultCommissionRate, 0.05);
  });
});

describe('prices', () => {
  test('dollars are converted to cents exactly', () => {
    assert.equal(dollarsToCents('0.29'), 29); // 0.29 * 100 = 28.999… in floating point
    assert.equal(dollarsToCents('19.9'), 1990);
    assert.equal(dollarsToCents('1000000'), 100_000_000);
  });

  test('invalid prices are rejected', async () => {
    const cookie = await sellerCookie();
    for (const price of ['0', '-5', '12.345', 'abc', '1000000.01']) {
      const res = await request(app).post('/api/seller/products').set('Cookie', cookie).send({ title: 'Thing', category: await categoryId(), price, stock: 1 });
      assert.equal(res.status, 400, price);
      assert.ok(res.body.error.fields.price, price);
    }
  });
});

describe('seller products', () => {
  test('need a seller with an approved shop', async () => {
    assert.equal((await request(app).get('/api/seller/products')).status, 401);
    assert.equal((await request(app).get('/api/seller/products').set('Cookie', await userCookie('buyer@example.com'))).status, 403);
    const suspended = await userCookie('sus@example.com', { role: 'seller', shopStatus: 'suspended' });
    const res = await request(app).get('/api/seller/products').set('Cookie', suspended);
    assert.equal(res.status, 403);
    assert.match(res.body.error.message, /suspended/);
  });

  test('create a draft, add photos, submit for review', async () => {
    const cookie = await sellerCookie();
    const p = await createProduct(cookie);
    assert.equal(p.status, 'draft');
    assert.equal(p.priceUsdCents, 2550);
    assert.equal(p.slug, 'adire-tie-dye-fabric');

    const noPhoto = await request(app).post(`/api/seller/products/${p.id}/submit`).set('Cookie', cookie);
    assert.equal(noPhoto.status, 400);

    const up = await addPhoto(cookie, p.id);
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.equal(up.body.product.images.length, 1);

    const sub = await request(app).post(`/api/seller/products/${p.id}/submit`).set('Cookie', cookie);
    assert.equal(sub.body.product.status, 'pending');
  });

  test('photos are checked by content, limited to 8', async () => {
    const cookie = await sellerCookie();
    const p = await createProduct(cookie);
    const bad = await addPhoto(cookie, p.id, TEXT);
    assert.equal(bad.status, 400);
    assert.match(bad.body.error.fields.images, /JPEG, PNG or WebP/);
    assert.equal(store.files.size, 0, 'nothing uploaded');

    let req = request(app).post(`/api/seller/products/${p.id}/images`).set('Cookie', cookie);
    for (let i = 0; i < 8; i++) req = req.attach('images', JPEG, `p${i}.jpg`);
    assert.equal((await req).status, 200);
    const ninth = await addPhoto(cookie, p.id);
    assert.equal(ninth.status, 400);
    assert.match(ninth.body.error.message, /up to 8/);
  });

  test('photos can be reordered and removed', async () => {
    const cookie = await sellerCookie();
    const p = await createProduct(cookie);
    let req = request(app).post(`/api/seller/products/${p.id}/images`).set('Cookie', cookie);
    for (let i = 0; i < 3; i++) req = req.attach('images', JPEG, `p${i}.jpg`);
    const ids = (await req).body.product.images.map((i) => i.id);

    const reordered = await request(app).put(`/api/seller/products/${p.id}/images/order`).set('Cookie', cookie).send({ order: [ids[2], ids[0], ids[1]] });
    assert.deepEqual(reordered.body.product.images.map((i) => i.id), [ids[2], ids[0], ids[1]]);

    const stale = await request(app).put(`/api/seller/products/${p.id}/images/order`).set('Cookie', cookie).send({ order: [ids[0]] });
    assert.equal(stale.status, 400);

    const removed = await request(app).delete(`/api/seller/products/${p.id}/images/${encodeURIComponent(ids[0])}`).set('Cookie', cookie);
    assert.equal(removed.body.product.images.length, 2);
    assert.deepEqual(store.removed, [ids[0]]);
  });

  test('sellers can’t see or change another shop’s products', async () => {
    const mine = await sellerCookie('a@example.com');
    const other = await sellerCookie('b@example.com');
    const p = await createProduct(mine);
    assert.equal((await request(app).get(`/api/seller/products/${p.id}`).set('Cookie', other)).status, 404);
    assert.equal((await request(app).patch(`/api/seller/products/${p.id}`).set('Cookie', other).send({ stock: 0 })).status, 404);
    assert.equal((await addPhoto(other, p.id)).status, 404);
    const list = await request(app).get('/api/seller/products').set('Cookie', other);
    assert.equal(list.body.products.length, 0);
  });

  test('only drafts can be deleted; their photos are removed', async () => {
    const cookie = await sellerCookie();
    const p = await createProduct(cookie);
    const ids = (await addPhoto(cookie, p.id)).body.product.images.map((i) => i.id);
    assert.equal((await request(app).delete(`/api/seller/products/${p.id}`).set('Cookie', cookie)).status, 204);
    assert.deepEqual(store.removed, ids);

    const admin = await adminCookie();
    const live = await liveProduct(cookie, admin);
    assert.equal((await request(app).delete(`/api/seller/products/${live}`).set('Cookie', cookie)).status, 409);
  });
});

describe('re-review rule (decision 4.2)', () => {
  test('price and stock edits keep an approved product live', async () => {
    const cookie = await sellerCookie();
    const id = await liveProduct(cookie, await adminCookie());
    const res = await request(app).patch(`/api/seller/products/${id}`).set('Cookie', cookie).send({ price: '30', stock: 3 });
    assert.equal(res.body.product.status, 'approved');
    assert.equal(res.body.sentForReview, false);
  });

  for (const [field, value] of [['title', 'New Title Here'], ['description', 'Changed description'], ['category', 'books']]) {
    test(`changing the ${field} sends it back for review`, async () => {
      const cookie = await sellerCookie();
      const id = await liveProduct(cookie, await adminCookie());
      const body = { [field]: field === 'category' ? await categoryId(value) : value };
      const res = await request(app).patch(`/api/seller/products/${id}`).set('Cookie', cookie).send(body);
      assert.equal(res.body.product.status, 'pending');
      assert.equal(res.body.sentForReview, true);
      assert.equal((await request(app).get(`/api/products/${id}`)).status, 404, 'hidden while re-reviewed');
    });
  }

  test('adding or removing a photo sends it back for review', async () => {
    const cookie = await sellerCookie();
    const id = await liveProduct(cookie, await adminCookie());
    const res = await addPhoto(cookie, id);
    assert.equal(res.body.product.status, 'pending');
  });

  test('saving the same title doesn’t count as a change', async () => {
    const cookie = await sellerCookie();
    const id = await liveProduct(cookie, await adminCookie());
    const res = await request(app).patch(`/api/seller/products/${id}`).set('Cookie', cookie).send({ title: 'Adire Tie-Dye Fabric' });
    assert.equal(res.body.product.status, 'approved');
  });
});

describe('admin review', () => {
  test('queue, approve, reject with reason', async () => {
    const cookie = await sellerCookie();
    const admin = await adminCookie();
    const p = await createProduct(cookie);
    await addPhoto(cookie, p.id);
    await request(app).post(`/api/seller/products/${p.id}/submit`).set('Cookie', cookie);

    assert.equal((await request(app).get('/api/admin/products').set('Cookie', cookie)).status, 403);
    const queue = await request(app).get('/api/admin/products?status=pending').set('Cookie', admin);
    assert.equal(queue.body.products.length, 1);

    assert.equal((await request(app).post(`/api/admin/products/${p.id}/reject`).set('Cookie', admin).send({})).status, 400);
    await request(app).post(`/api/admin/products/${p.id}/reject`).set('Cookie', admin).send({ reason: 'Photo is too dark.' });
    const mine = await request(app).get(`/api/seller/products/${p.id}`).set('Cookie', cookie);
    assert.equal(mine.body.product.status, 'rejected');
    assert.equal(mine.body.product.rejectionReason, 'Photo is too dark.');

    await request(app).post(`/api/seller/products/${p.id}/submit`).set('Cookie', cookie);
    assert.equal((await request(app).post(`/api/admin/products/${p.id}/approve`).set('Cookie', admin)).status, 200);
    assert.equal((await request(app).post(`/api/admin/products/${p.id}/approve`).set('Cookie', admin)).status, 409);
  });

  test('products of a shop that isn’t approved can’t go live', async () => {
    const cookie = await sellerCookie();
    const admin = await adminCookie();
    const p = await createProduct(cookie);
    await addPhoto(cookie, p.id);
    await request(app).post(`/api/seller/products/${p.id}/submit`).set('Cookie', cookie);
    await Shop.updateOne({}, { status: 'suspended' });
    assert.equal((await request(app).post(`/api/admin/products/${p.id}/approve`).set('Cookie', admin)).status, 409);
  });
});

describe('public catalogue', () => {
  test('shows only approved products from approved shops, with public fields only', async () => {
    const cookie = await sellerCookie();
    const admin = await adminCookie();
    const id = await liveProduct(cookie, admin);
    await createProduct(cookie, { title: 'Secret Draft Item' });

    const list = await request(app).get('/api/products');
    assert.equal(list.body.total, 1);
    const [p] = list.body.products;
    assert.equal(p.id, id);
    assert.equal(p.shop.slug, 'seller');
    assert.equal(p.category.slug, 'fashion');
    for (const key of ['status', 'sku', 'rejectionReason', 'reviewedBy', 'submittedAt']) assert.ok(!(key in p), key);
    assert.ok(!JSON.stringify(list.body).includes('publicId'));

    await Shop.updateOne({}, { status: 'suspended' });
    assert.equal((await request(app).get('/api/products')).body.total, 0);
    assert.equal((await request(app).get(`/api/products/${id}`)).status, 404);
  });

  test('search, category and price filters, sorting, paging', async () => {
    const cookie = await sellerCookie();
    const admin = await adminCookie();
    await liveProduct(cookie, admin, { title: 'Red Ankara Dress', price: '40' });
    await liveProduct(cookie, admin, { title: 'Blue Ankara Shirt', price: '15' });
    await liveProduct(cookie, admin, { title: 'Solar Phone Charger', price: '22', category: await categoryId('phones-accessories') });

    const q = await request(app).get('/api/products?q=ankara');
    assert.equal(q.body.total, 2);
    const cat = await request(app).get('/api/products?category=phones-accessories');
    assert.deepEqual(cat.body.products.map((p) => p.title), ['Solar Phone Charger']);
    const range = await request(app).get('/api/products?minPrice=16&maxPrice=40');
    assert.equal(range.body.total, 2);
    const cheap = await request(app).get('/api/products?sort=price_asc');
    assert.deepEqual(cheap.body.products.map((p) => p.priceUsdCents), [1500, 2200, 4000]);
    const unknown = await request(app).get('/api/products?category=services');
    assert.equal(unknown.body.total, 0);
    const junk = await request(app).get('/api/products?sort=evil&page=-3&minPrice=abc');
    assert.equal(junk.status, 200);
    assert.equal(junk.body.total, 3);
    const byShop = await request(app).get('/api/products?shop=seller');
    assert.equal(byShop.body.total, 3);
  });
});
