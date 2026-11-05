import { clearDb, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Category, Product, Shop, User } from '../src/models/index.js';
import { seedCategories } from '../src/services/categorySeed.js';
import { renderMarkdown } from '../src/blog/markdown.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp({ authRateLimit: 1000, imageStore: { upload() {}, remove() {} } });

before(startDb);
after(stopDb);
beforeEach(async () => {
  await clearDb();
  await seedCategories();
});

async function admin() {
  await User.create({ name: 'Admin', email: 'admin@example.com', country: 'NG', role: 'admin', passwordHash: await hashPassword('password123') });
  return sessionCookie(await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'password123' }));
}
const create = (cookie, body) => request(app).post('/api/admin/posts').set('Cookie', cookie).send(body);
const POST = { title: 'Selling on TICSTO: a first-week guide', summary: 'How to set up your shop and get your first order.', body: '## Set up your shop\nAdd a clear photo.\n\n- Price fairly\n- Ship fast\n\nRead **more** in the [FAQ](/faq).' };

describe('writing posts (admins only)', () => {
  test('drafts aren’t public; publishing makes the page, with the title and summary in the head', async () => {
    const cookie = await admin();
    const res = await create(cookie, POST);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const { post } = res.body;
    assert.equal(post.slug, 'selling-on-ticsto-a-first-week-guide');
    assert.equal((await request(app).get(`/blog/${post.slug}`)).status, 404);

    assert.equal((await request(app).post(`/api/admin/posts/${post.id}/publish`).set('Cookie', cookie)).status, 200);
    const page = await request(app).get(`/blog/${post.slug}`);
    assert.equal(page.status, 200);
    assert.match(page.headers['content-type'], /text\/html/);
    assert.match(page.headers['content-security-policy'], /default-src 'none'/);
    assert.match(page.text, /<title>Selling on TICSTO: a first-week guide · TICSTO Blog<\/title>/);
    assert.match(page.text, /<meta name="description" content="How to set up your shop and get your first order.">/);
    assert.match(page.text, /By TICSTO/);
    assert.match(page.text, /<h2>Set up your shop<\/h2>/);
    assert.match(page.text, /<li>Price fairly<\/li>/);
    assert.match(page.text, /<a href="\/faq">FAQ<\/a>/);

    const list = await request(app).get('/blog');
    assert.match(list.text, /Selling on TICSTO: a first-week guide/);
  });

  test('the address is fixed once published; drafts can be deleted, published posts only unpublished', async () => {
    const cookie = await admin();
    const { post } = (await create(cookie, POST)).body;
    assert.equal((await request(app).patch(`/api/admin/posts/${post.id}`).set('Cookie', cookie).send({ slug: 'first-week' })).body.post.slug, 'first-week');
    await request(app).post(`/api/admin/posts/${post.id}/publish`).set('Cookie', cookie);
    assert.equal((await request(app).patch(`/api/admin/posts/${post.id}`).set('Cookie', cookie).send({ slug: 'other' })).status, 409);
    assert.equal((await request(app).delete(`/api/admin/posts/${post.id}`).set('Cookie', cookie)).status, 409);
    assert.equal((await request(app).post(`/api/admin/posts/${post.id}/unpublish`).set('Cookie', cookie)).status, 200);
    assert.equal((await request(app).get('/blog/first-week')).status, 404);
    const draft = (await create(cookie, { ...POST, title: 'Never published' })).body.post;
    assert.equal((await request(app).delete(`/api/admin/posts/${draft.id}`).set('Cookie', cookie)).status, 204);
  });

  test('only admins can write posts', async () => {
    await User.create({ name: 'B', email: 'b@example.com', country: 'NG', role: 'buyer', passwordHash: await hashPassword('password123') });
    const buyer = sessionCookie(await request(app).post('/api/auth/login').send({ email: 'b@example.com', password: 'password123' }));
    assert.equal((await create(buyer, POST)).status, 403);
    assert.equal((await request(app).post('/api/admin/posts').send(POST)).status, 401);
  });
});

test('post text can’t inject HTML or scripts', () => {
  const html = renderMarkdown('Hi <script>alert(1)</script> <img src=x onerror=alert(1)> [x](javascript:alert(1)) [y](//evil.test) **"q"**');
  assert.doesNotMatch(html, /<script|<img|javascript:|href="\/\/evil/);
  assert.match(html, /&lt;script&gt;/);
});

test('sitemap.xml lists the public pages; robots.txt keeps private areas out', async () => {
  const cookie = await admin();
  const owner = await User.create({ name: 'S', email: 's@example.com', country: 'NG', role: 'seller', passwordHash: 'x' });
  const shop = await Shop.create({ owner: owner._id, name: 'Ada', slug: 'ada', country: 'NG', status: 'approved' });
  const hidden = await Shop.create({ owner: (await User.create({ name: 'T', email: 't@example.com', country: 'NG', passwordHash: 'x' }))._id, name: 'Hidden', slug: 'hidden', country: 'NG', status: 'suspended' });
  const cat = await Category.findOne({ slug: 'fashion' });
  const product = await Product.create({ shop: shop._id, category: cat._id, title: 'Adire', slug: 'adire', priceUsdCents: 1000, stock: 1, status: 'approved', images: [{ url: 'https://images.test/a.jpg', publicId: 'a' }] });
  await Product.create({ shop: hidden._id, category: cat._id, title: 'Gone', slug: 'gone', priceUsdCents: 1000, stock: 1, status: 'approved', images: [{ url: 'https://images.test/a.jpg', publicId: 'a' }] });
  const { post } = (await create(cookie, POST)).body;
  await request(app).post(`/api/admin/posts/${post.id}/publish`).set('Cookie', cookie);
  await create(cookie, { ...POST, title: 'A draft' });

  const res = await request(app).get('/sitemap.xml');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /application\/xml/);
  const xml = res.text;
  for (const path of ['/', '/products', '/products?category=fashion', `/products/${product.id}/adire`, '/shops/ada', '/blog', `/blog/${post.slug}`, '/contact']) {
    assert.ok(xml.includes(`<loc>http://localhost:5173${path.replace('&', '&amp;')}</loc>`), path);
  }
  assert.ok(!xml.includes('/shops/hidden') && !xml.includes('gone') && !xml.includes('a-draft'));
  assert.ok(!xml.includes('/terms'), 'pages still waiting for legal review are left out');

  const robots = await request(app).get('/robots.txt');
  for (const line of ['Disallow: /admin', 'Disallow: /seller', 'Disallow: /account', 'Disallow: /checkout', 'Disallow: /cart', 'Disallow: /api', 'Sitemap: http://localhost:5173/sitemap.xml']) {
    assert.ok(robots.text.includes(line), line);
  }
});
