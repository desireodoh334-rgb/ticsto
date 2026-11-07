import { clearDb, sessionCookie, startDb, stopDb, validBuyer } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Referral, Shop, ShopVerification, User } from '../src/models/index.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp({ authRateLimit: 1000, applyRateLimit: 1000 });

const pad = (head, tag) => Buffer.concat([head, Buffer.from(`ID-PHOTO-${tag}-`.repeat(4))]);
const jpeg = (tag) => pad(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), tag);

const base = {
  description: 'Shop',
  addressLine1: '12 Market Road',
  city: 'Lagos',
  region: 'Lagos',
  country: 'NG',
  payoutMethod: 'bank',
  payoutProvider: 'Access Bank',
};
const ada = { ...base, shopName: 'Ada Fabrics', legalName: 'Ada Okafor', phone: '+234 801 111 1111', payoutAccountName: 'Ada Okafor', payoutAccountNumber: '0111111111' };
const bola = { ...base, shopName: 'Bola Shoes', legalName: 'Bola Ade', phone: '+234 802 222 2222', payoutAccountName: 'Bola Ade', payoutAccountNumber: '0222222222' };

before(startDb);
after(stopDb);
beforeEach(clearDb);

async function signUp(email, extra = {}) {
  const res = await request(app).post('/api/auth/register').send({ ...validBuyer, email, ...extra });
  await User.updateOne({ email }, { emailVerified: true }); // applying needs a confirmed email
  return sessionCookie(res);
}
let adminCookie;
async function admin() {
  if (!(await User.exists({ email: 'admin@ticsto.test' }))) {
    await User.create({ name: 'Admin', email: 'admin@ticsto.test', country: 'NG', role: 'admin', passwordHash: await hashPassword('admin password') });
  }
  adminCookie = sessionCookie(await request(app).post('/api/auth/login').send({ email: 'admin@ticsto.test', password: 'admin password' }));
  return adminCookie;
}
function apply(cookie, fields, idFile) {
  const req = request(app).post('/api/shops/application').set('Cookie', cookie);
  for (const [k, v] of Object.entries(fields)) req.field(k, v);
  req.attach('governmentId', idFile, { filename: 'id.jpg', contentType: 'image/jpeg' });
  return req;
}
const mine = async (cookie) => (await request(app).get('/api/shops/mine').set('Cookie', cookie)).body.shop;

// Ada applies and is approved; returns her cookie and referral code.
async function approvedReferrer() {
  const cookie = await signUp('ada@example.com');
  await apply(cookie, ada, jpeg('ada'));
  const shop = await Shop.findOne({ name: 'Ada Fabrics' });
  await request(app).post(`/api/admin/shops/${shop.id}/approve`).set('Cookie', await admin());
  const { referralCode } = await mine(cookie);
  return { cookie, shop, code: referralCode };
}

describe('referral codes', () => {
  test('an approved shop gets a readable, unique code; pending shops get none', async () => {
    const pending = await signUp('p@example.com');
    await apply(pending, bola, jpeg('p'));
    assert.equal((await mine(pending)).referralCode, undefined);
    const { code } = await approvedReferrer();
    assert.match(code, /^TIC-[2-9A-HJ-NP-Z]{6}$/);
  });

  test('shops approved before codes existed get one when the seller opens their dashboard', async () => {
    const { cookie, shop } = await approvedReferrer();
    await Shop.updateOne({ _id: shop._id }, { $unset: { referralCode: 1 } });
    assert.match((await mine(cookie)).referralCode, /^TIC-/);
  });
});

describe('applying with a referral code', () => {
  test('a valid code is recorded, shown to the new seller, and locked', async () => {
    const { shop: referrer, code } = await approvedReferrer();
    const cookie = await signUp('bola@example.com');
    const res = await apply(cookie, { ...bola, referralCode: ` ${code.toLowerCase()} ` }, jpeg('bola'));
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.shop.referredWithCode, code);
    const ref = await Referral.findOne();
    assert.equal(String(ref.referrerShop), referrer.id);
    assert.equal(ref.status, 'active');

    // Rejected, then resubmitted with another code: the first one stays.
    const bolaShop = await Shop.findOne({ name: 'Bola Shoes' });
    await request(app).post(`/api/admin/shops/${bolaShop.id}/reject`).set('Cookie', adminCookie).send({ reason: 'Blurry ID photo' });
    const again = await apply(cookie, { ...bola, referralCode: 'TIC-ZZZZZZ' }, jpeg('bola2'));
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.equal(await Referral.countDocuments(), 1);
    assert.equal((await Referral.findOne()).code, code);
  });

  test('a code can’t be added on a resubmission', async () => {
    const { code } = await approvedReferrer();
    const cookie = await signUp('bola@example.com');
    await apply(cookie, bola, jpeg('bola'));
    const bolaShop = await Shop.findOne({ name: 'Bola Shoes' });
    await request(app).post(`/api/admin/shops/${bolaShop.id}/reject`).set('Cookie', adminCookie).send({ reason: 'Blurry ID photo' });
    await apply(cookie, { ...bola, referralCode: code }, jpeg('bola2'));
    assert.equal(await Referral.countDocuments(), 0);
  });

  test('unknown codes, and codes of shops that aren’t approved, are refused before anything is saved', async () => {
    const { shop: referrer, code } = await approvedReferrer();
    const cookie = await signUp('bola@example.com');
    const unknown = await apply(cookie, { ...bola, referralCode: 'TIC-ABCDEF' }, jpeg('bola'));
    assert.equal(unknown.status, 400);
    assert.match(unknown.body.error.fields.referralCode, /don’t recognise/);
    await Shop.updateOne({ _id: referrer._id }, { status: 'suspended' });
    const suspended = await apply(cookie, { ...bola, referralCode: code }, jpeg('bola'));
    assert.equal(suspended.status, 400);
    assert.equal(await Shop.countDocuments({ name: 'Bola Shoes' }), 0);
  });

  const SELF = {
    'the same phone number': () => ({ fields: { ...bola, phone: '0801 111 1111' } }),
    'the same phone on the user account': () => ({ fields: bola, signUp: { phone: '+2348011111111' } }),
    'the same payout account number': () => ({ fields: { ...bola, payoutAccountNumber: '0111111111' } }),
    'the same government ID photo': () => ({ fields: bola, idFile: jpeg('ada') }),
  };
  for (const [name, make] of Object.entries(SELF)) {
    test(`self-referral is refused: ${name}`, async () => {
      const { code } = await approvedReferrer();
      const { fields, signUp: extra = {}, idFile = jpeg('bola') } = make();
      const cookie = await signUp('bola@example.com', extra);
      const res = await apply(cookie, { ...fields, referralCode: code }, idFile);
      assert.equal(res.status, 400, JSON.stringify(res.body));
      assert.equal(res.body.error.fields.referralCode, 'This referral code can’t be used for your shop.');
      assert.equal(await Referral.countDocuments(), 0);
      assert.equal(await Shop.countDocuments({ name: 'Bola Shoes' }), 0);
    });
  }

  test('the payout account is compared by a keyed hash, never stored in plain text', async () => {
    await approvedReferrer();
    const v = await ShopVerification.findOne().lean();
    assert.match(v.payoutAccountHash, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(v).includes('0111111111'));
  });
});

describe('admin', () => {
  test('sees who referred a shop and can cancel the referral once', async () => {
    const { shop: referrer, code } = await approvedReferrer();
    const cookie = await signUp('bola@example.com');
    await apply(cookie, { ...bola, referralCode: code }, jpeg('bola'));
    const bolaShop = await Shop.findOne({ name: 'Bola Shoes' });

    const detail = await request(app).get(`/api/admin/shops/${bolaShop.id}`).set('Cookie', adminCookie);
    assert.equal(detail.body.shop.referral.referrer.name, 'Ada Fabrics');
    assert.equal(detail.body.shop.referral.status, 'active');
    const referrerDetail = await request(app).get(`/api/admin/shops/${referrer.id}`).set('Cookie', adminCookie);
    assert.equal(referrerDetail.body.shop.referredShopCount, 1);

    const cancel = (body) => request(app).post(`/api/admin/shops/${bolaShop.id}/referral/cancel`).set('Cookie', adminCookie).send(body);
    assert.equal((await cancel({ reason: 'x' })).status, 400, 'needs a reason');
    const res = await cancel({ reason: 'Same person as the referrer' });
    assert.equal(res.status, 200);
    assert.equal(res.body.referral.status, 'cancelled');
    assert.equal((await cancel({ reason: 'Same person as the referrer' })).status, 409);
    assert.equal((await request(app).post(`/api/admin/shops/${bolaShop.id}/referral/cancel`).set('Cookie', cookie).send({ reason: 'nope nope' })).status, 403);
  });
});
