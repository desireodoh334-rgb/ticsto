import { clearDb, sessionCookie, startDb, stopDb, validBuyer } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Shop, ShopVerification, User } from '../src/models/index.js';
import { hashPassword } from '../src/utils/password.js';
import { decryptString } from '../src/utils/encryption.js';

const app = createApp({ authRateLimit: 1000, applyRateLimit: 1000 });
const uploadDir = process.env.PRIVATE_UPLOAD_DIR;

// Minimal files with real signatures; the server checks bytes, not names.
const pad = (head) => Buffer.concat([head, Buffer.from('TICSTO-SECRET-ID-CONTENT-'.repeat(4))]);
const JPEG = pad(Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
const PNG = pad(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const PDF = pad(Buffer.from('%PDF-1.7\n'));
const FAKE_JPEG = Buffer.from('this is just text pretending to be an image');

const application = Object.freeze({
  shopName: 'Ada Fabrics',
  description: 'Hand-dyed adire from Abeokuta.',
  legalName: 'Adaeze Okafor',
  phone: '+234 801 234 5678',
  addressLine1: '12 Market Road',
  city: 'Abeokuta',
  region: 'Ogun',
  country: 'NG',
  payoutMethod: 'bank',
  payoutProvider: 'Access Bank',
  payoutAccountName: 'Adaeze Okafor',
  payoutAccountNumber: '0123456789',
});

before(startDb);
after(stopDb);
beforeEach(clearDb);

async function signUp(email = validBuyer.email) {
  const res = await request(app).post('/api/auth/register').send({ ...validBuyer, email });
  await User.updateOne({ email }, { emailVerified: true }); // applying needs a confirmed email
  return sessionCookie(res);
}

async function adminCookie() {
  await User.create({ name: 'Admin', email: 'admin@ticsto.test', country: 'NG', role: 'admin', passwordHash: await hashPassword('admin password') });
  const res = await request(app).post('/api/auth/login').send({ email: 'admin@ticsto.test', password: 'admin password' });
  return sessionCookie(res);
}

function apply(cookie, fields = application, files = { governmentId: JPEG }) {
  const req = request(app).post('/api/shops/application').set('Cookie', cookie);
  for (const [k, v] of Object.entries(fields)) req.field(k, v);
  for (const [k, buf] of Object.entries(files)) req.attach(k, buf, { filename: `${k}.jpg`, contentType: 'image/jpeg' });
  return req;
}

// Every key anywhere in a JSON value, to check nothing private leaks.
function allKeys(value, keys = new Set()) {
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      keys.add(k);
      allKeys(v, keys);
    }
  }
  return keys;
}
const PRIVATE_KEYS = ['storageKey', 'sha256', 'payoutAccountNumber', 'payoutAccountNumberEncrypted', 'documents', 'legalName', 'phone', 'address', 'payout', 'owner', 'verification'];

describe('GET /api/shops/meta', () => {
  test('lists Nigeria as the only seller country by default', async () => {
    const res = await request(app).get('/api/shops/meta');
    assert.deepEqual(res.body.sellerCountries, [{ code: 'NG', currency: 'NGN' }]);
  });
});

describe('POST /api/shops/application', () => {
  test('requires sign-in', async () => {
    const res = await request(app).post('/api/shops/application').field('shopName', 'X');
    assert.equal(res.status, 401);
  });

  test('creates a pending shop with encrypted, private documents', async () => {
    const cookie = await signUp();
    const res = await apply(cookie, application, { governmentId: JPEG, businessRegistration: PDF });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.shop.status, 'pending');
    assert.equal(res.body.shop.slug, 'ada-fabrics');
    assert.equal(res.body.shop.payout.accountLast4, '6789');
    assert.equal(res.body.shop.payout.currency, 'NGN');
    assert.deepEqual(res.body.shop.application.documents.map((d) => Object.keys(d).sort()), [['kind', 'uploadedAt'], ['kind', 'uploadedAt']]);

    const body = JSON.stringify(res.body);
    assert.ok(!body.includes('0123456789'), 'full account number not returned');
    assert.ok(!body.includes('storageKey'));

    const verification = await ShopVerification.findOne();
    assert.equal(decryptString(verification.payoutAccountNumberEncrypted), '0123456789');
    assert.ok(!verification.payoutAccountNumberEncrypted.includes('0123456789'));

    // Files on disk are encrypted: the original bytes don't appear.
    const files = await readdir(uploadDir);
    for (const doc of verification.documents) {
      assert.ok(files.includes(doc.storageKey));
      const onDisk = await readFile(join(uploadDir, doc.storageKey));
      assert.equal(onDisk.includes(Buffer.from('TICSTO-SECRET-ID-CONTENT')), false);
    }
    assert.deepEqual(verification.documents.map((d) => d.mimeType).sort(), ['application/pdf', 'image/jpeg']);
  });

  test('requires a government ID photo', async () => {
    const res = await apply(await signUp(), application, {});
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.governmentId);
    assert.equal(await Shop.countDocuments(), 0);
  });

  test('checks the file content, not its name or declared type', async () => {
    const res = await apply(await signUp(), application, { governmentId: FAKE_JPEG });
    assert.equal(res.status, 400);
    assert.match(res.body.error.fields.governmentId, /JPEG, PNG or WebP/);
  });

  test('does not accept a PDF as the ID photo', async () => {
    const res = await apply(await signUp(), application, { governmentId: PDF });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.governmentId);
  });

  test('rejects files over 5 MB', async () => {
    const big = Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]);
    const res = await apply(await signUp(), application, { governmentId: big });
    assert.equal(res.status, 400);
    assert.match(res.body.error.fields.governmentId, /5 MB/);
  });

  test('only accepts the configured seller countries', async () => {
    const res = await apply(await signUp(), { ...application, country: 'GH' });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.country);
  });

  test('validates each field and the 10-digit Nigerian account number', async () => {
    const res = await apply(await signUp(), { ...application, shopName: '', legalName: '', payoutAccountNumber: '123456789' });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.shopName);
    assert.ok(res.body.error.fields.legalName);
    assert.match(res.body.error.fields.payoutAccountNumber, /10 digits/);
  });

  test('reports a missing ID photo together with the other field errors', async () => {
    const res = await apply(await signUp(), { ...application, city: '' }, {});
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.city);
    assert.ok(res.body.error.fields.governmentId);
  });

  test('stores nothing when validation fails', async () => {
    const cookie = await signUp();
    const before = (await readdir(uploadDir)).length;
    const res = await apply(cookie, { ...application, city: '' });
    assert.equal(res.status, 400);
    assert.equal((await readdir(uploadDir)).length, before);
    assert.equal(await ShopVerification.countDocuments(), 0);
  });

  test('refuses a second application while one is pending', async () => {
    const cookie = await signUp();
    await apply(cookie);
    const res = await apply(cookie);
    assert.equal(res.status, 409);
  });

  test('admins cannot apply', async () => {
    const res = await apply(await adminCookie());
    assert.equal(res.status, 403);
  });

  test('gives each shop a unique slug', async () => {
    await apply(await signUp('one@example.com'));
    const res = await apply(await signUp('two@example.com'));
    assert.equal(res.body.shop.slug, 'ada-fabrics-2');
  });
});

describe('public shop page', () => {
  test('pending shops are not public; approved shops show only public fields', async () => {
    const seller = await signUp();
    await apply(seller);
    assert.equal((await request(app).get('/api/shops/ada-fabrics')).status, 404);

    const admin = await adminCookie();
    const shop = await Shop.findOne();
    await request(app).post(`/api/admin/shops/${shop.id}/approve`).set('Cookie', admin);

    const res = await request(app).get('/api/shops/ada-fabrics');
    assert.equal(res.status, 200);
    assert.equal(res.body.shop.name, 'Ada Fabrics');
    const keys = allKeys(res.body);
    for (const k of PRIVATE_KEYS) assert.ok(!keys.has(k), `public response must not contain "${k}"`);
    assert.ok(!JSON.stringify(res.body).includes('Adaeze'));
  });
});

describe('admin review', () => {
  test('admin routes need an admin', async () => {
    assert.equal((await request(app).get('/api/admin/shops')).status, 401);
    const buyer = await signUp();
    assert.equal((await request(app).get('/api/admin/shops').set('Cookie', buyer)).status, 403);
  });

  test('queue, detail and document download', async () => {
    const seller = await signUp();
    await apply(seller, application, { governmentId: PNG, businessRegistration: PDF });
    const admin = await adminCookie();

    const list = await request(app).get('/api/admin/shops?status=pending').set('Cookie', admin);
    assert.equal(list.body.shops.length, 1);
    assert.equal(list.body.shops[0].owner.email, validBuyer.email);

    const { id } = list.body.shops[0];
    const detail = await request(app).get(`/api/admin/shops/${id}`).set('Cookie', admin);
    assert.equal(detail.body.shop.verification.legalName, 'Adaeze Okafor');
    assert.ok(!JSON.stringify(detail.body).includes('storageKey'));
    assert.ok(!JSON.stringify(detail.body).includes('0123456789'), 'admin sees last 4 only');

    const idDoc = detail.body.shop.verification.documents.find((d) => d.kind === 'government_id');
    const file = await request(app).get(`/api/admin/shops/${id}/documents/${idDoc.id}`).set('Cookie', admin).buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(file.status, 200);
    assert.equal(file.headers['content-type'], 'image/png');
    assert.match(file.headers['cache-control'], /no-store/);
    assert.equal(file.headers['x-content-type-options'], 'nosniff');
    assert.ok(file.body.equals(PNG), 'admin gets the original file back');

    // The owner and other buyers can't download it.
    const asOwner = await request(app).get(`/api/admin/shops/${id}/documents/${idDoc.id}`).set('Cookie', seller);
    assert.equal(asOwner.status, 403);
    const anon = await request(app).get(`/api/admin/shops/${id}/documents/${idDoc.id}`);
    assert.equal(anon.status, 401);
    const missing = await request(app).get(`/api/admin/shops/${id}/documents/000000000000000000000000`).set('Cookie', admin);
    assert.equal(missing.status, 404);
  });

  test('approving makes the owner a seller; approving twice is refused', async () => {
    const seller = await signUp();
    await apply(seller);
    const admin = await adminCookie();
    const shop = await Shop.findOne();

    const res = await request(app).post(`/api/admin/shops/${shop.id}/approve`).set('Cookie', admin);
    assert.equal(res.status, 200);
    assert.equal(res.body.shop.status, 'approved');
    const me = await request(app).get('/api/auth/me').set('Cookie', seller);
    assert.equal(me.body.user.role, 'seller');

    const again = await request(app).post(`/api/admin/shops/${shop.id}/approve`).set('Cookie', admin);
    assert.equal(again.status, 409);
  });

  test('rejecting needs a reason; the seller sees it and can resubmit', async () => {
    const seller = await signUp();
    await apply(seller);
    const admin = await adminCookie();
    const shop = await Shop.findOne();

    const noReason = await request(app).post(`/api/admin/shops/${shop.id}/reject`).set('Cookie', admin).send({});
    assert.equal(noReason.status, 400);

    await request(app).post(`/api/admin/shops/${shop.id}/reject`).set('Cookie', admin).send({ reason: 'ID photo is blurry.' });
    const mine = await request(app).get('/api/shops/mine').set('Cookie', seller);
    assert.equal(mine.body.shop.status, 'rejected');
    assert.equal(mine.body.shop.rejectionReason, 'ID photo is blurry.');

    const oldKey = (await ShopVerification.findOne()).documents[0].storageKey;

    // Resubmitting without a new file keeps the existing ID.
    const keep = await apply(seller, { ...application, city: 'Lagos' }, {});
    assert.equal(keep.status, 200);
    assert.equal(keep.body.shop.status, 'pending');
    assert.equal((await ShopVerification.findOne()).documents[0].storageKey, oldKey);

    // Reject again, then resubmit with a new ID: the old file is deleted.
    await request(app).post(`/api/admin/shops/${shop.id}/reject`).set('Cookie', admin).send({ reason: 'Still blurry.' });
    const replaced = await apply(seller, application, { governmentId: PNG });
    assert.equal(replaced.status, 200);
    const verification = await ShopVerification.findOne();
    assert.equal(verification.documents.length, 1);
    assert.notEqual(verification.documents[0].storageKey, oldKey);
    assert.ok(!(await readdir(uploadDir)).includes(oldKey), 'replaced ID file removed');
  });
});
