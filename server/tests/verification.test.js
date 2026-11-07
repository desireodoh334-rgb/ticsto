import { clearDb, sessionCookie, startDb, stopDb, validBuyer } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Migration, Shop, ShopVerification, User } from '../src/models/index.js';
import { markExistingAccountsVerified } from '../src/migrations/index.js';
import { verifyEmailToken } from '../src/services/emailVerification.js';
import { createMailer } from '../src/services/mailer/index.js';
import { normalizeNigerianPhone } from '../src/utils/phone.js';
import { hashPassword } from '../src/utils/password.js';

// Seller trust checks, part 1: email verification (required before applying
// and before a shop goes live) and phone verification (only with
// PHONE_VERIFICATION=on).

function fakeMailer() {
  return {
    name: 'fake',
    sent: [],
    async send(msg) {
      this.sent.push(msg);
      return { id: String(this.sent.length) };
    },
  };
}
const fakeSms = () => ({ name: 'fake', sent: [], async send(msg) { this.sent.push(msg); } });

const mailer = fakeMailer();
const sms = fakeSms();
const smsOn = fakeSms();
const opts = { authRateLimit: 1000, applyRateLimit: 1000, mailer };
const app = createApp({ ...opts, sms, phoneVerification: false });
const appPhoneOn = createApp({ ...opts, sms: smsOn, phoneVerification: true, phoneCodeRateLimit: 1000 });

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('TICSTO-ID-'.repeat(8))]);
const application = Object.freeze({
  shopName: 'Ada Fabrics',
  legalName: 'Adaeze Okafor',
  phone: '0801 234 5678',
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
beforeEach(async () => {
  await clearDb();
  mailer.sent.length = 0;
  sms.sent.length = 0;
  smsOn.sent.length = 0;
});

async function signUp(email = validBuyer.email, a = app) {
  return sessionCookie(await request(a).post('/api/auth/register').send({ ...validBuyer, email }));
}
async function adminCookie(a = app) {
  await User.create({ name: 'Admin', email: 'admin@ticsto.test', country: 'NG', role: 'admin', emailVerified: true, passwordHash: await hashPassword('admin password') });
  return sessionCookie(await request(a).post('/api/auth/login').send({ email: 'admin@ticsto.test', password: 'admin password' }));
}
function apply(cookie, fields = application, a = app) {
  const req = request(a).post('/api/shops/application').set('Cookie', cookie);
  for (const [k, v] of Object.entries(fields)) req.field(k, v);
  return req.attach('governmentId', JPEG, { filename: 'id.jpg', contentType: 'image/jpeg' });
}
const tokenFrom = (msg) => decodeURIComponent(/verify-email\?token=([^\s]+)/.exec(msg.text)[1]);
const verified = async (email = validBuyer.email) => (await User.findOne({ email })).emailVerified;

describe('email verification', () => {
  test('a link is sent, works once, and confirms the address', async () => {
    const cookie = await signUp();
    assert.equal(mailer.sent.length, 0, 'buyers get nothing unless they ask');
    const sent = await request(app).post('/api/auth/verify-email/send').set('Cookie', cookie);
    assert.equal(sent.status, 200);
    assert.deepEqual([sent.body.sent, sent.body.email], [true, validBuyer.email]);
    assert.equal(mailer.sent[0].to, validBuyer.email);
    assert.match(mailer.sent[0].text, /expires in 24 hours/);
    const token = tokenFrom(mailer.sent[0]);
    const stored = await User.findOne({ email: validBuyer.email }).select('+emailVerification.tokenHash');
    assert.notEqual(stored.emailVerification.tokenHash, token, 'only a hash is stored');

    const ok = await request(app).post('/api/auth/verify-email').send({ token });
    assert.equal(ok.status, 200);
    assert.equal(await verified(), true);
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', cookie)).body.user.emailVerified, true);

    const reused = await request(app).post('/api/auth/verify-email').send({ token });
    assert.equal(reused.status, 400);
    assert.match(reused.body.error.message, /already been used/);
    assert.equal((await request(app).post('/api/auth/verify-email/send').set('Cookie', cookie)).body.alreadyVerified, true);
  });

  test('a wrong, malformed or expired link is refused; a new link replaces the old one', async () => {
    const cookie = await signUp();
    await request(app).post('/api/auth/verify-email/send').set('Cookie', cookie);
    const first = tokenFrom(mailer.sent[0]);
    const [id] = first.split('.');
    for (const token of [`${id}.${'x'.repeat(43)}`, 'not-a-token-at-all-really', `${'0'.repeat(24)}.${'y'.repeat(43)}`]) {
      assert.equal((await request(app).post('/api/auth/verify-email').send({ token })).status, 400, token);
    }
    assert.equal((await request(app).post('/api/auth/verify-email').send({})).status, 400);

    await assert.rejects(verifyEmailToken(first, new Date(Date.now() + 25 * 3600_000)), /expired/);
    const late = await request(app).post('/api/auth/verify-email').send({ token: first });
    assert.equal(late.status, 200, 'still valid within 24 hours');

    await User.updateOne({ email: validBuyer.email }, { emailVerified: false });
    await request(app).post('/api/auth/verify-email/send').set('Cookie', cookie);
    await request(app).post('/api/auth/verify-email/send').set('Cookie', cookie);
    const [older, newer] = mailer.sent.slice(-2).map(tokenFrom);
    assert.equal((await request(app).post('/api/auth/verify-email').send({ token: older })).status, 400, 'replaced');
    assert.equal((await request(app).post('/api/auth/verify-email').send({ token: newer })).status, 200);
  });

  test('each bad link gets its own message and code, never the generic validation error', async () => {
    const cookie = await signUp();
    await request(app).post('/api/auth/verify-email/send').set('Cookie', cookie);
    const token = tokenFrom(mailer.sent[0]);
    assert.match(token, /^[0-9a-f]{24}\.[A-Za-z0-9_-]{43}$/, 'the real token format: id.secret, base64url');
    const verify = (body) => request(app).post('/api/auth/verify-email').send(body);
    const expectCode = async (body, code, message) => {
      const res = await verify(body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.body.error.code, code, JSON.stringify(body));
      assert.match(res.body.error.message, message);
      assert.doesNotMatch(res.body.error.message, /highlighted fields/);
      assert.equal(res.body.error.fields, undefined);
    };

    // Wrong or tampered: another secret, another user id, missing, too short, too long, not text.
    const [id, secret] = token.split('.');
    const flipped = secret.slice(0, -1) + (secret.at(-1) === 'A' ? 'B' : 'A');
    for (const body of [{ token: `${id}.${flipped}` }, { token: `${'0'.repeat(24)}.${secret}` }, {}, { token: '' }, { token: 'short' }, { token: 'x'.repeat(5000) }, { token: 42 }, { token: `${id}` }]) {
      await expectCode(body, 'link_invalid', /isn’t valid/);
    }

    // Expired: after 24 hours.
    await User.updateOne({ email: validBuyer.email }, { 'emailVerification.expiresAt': new Date(Date.now() - 1000) });
    await expectCode({ token }, 'link_expired', /expired/);
    await User.updateOne({ email: validBuyer.email }, { 'emailVerification.expiresAt': new Date(Date.now() + 3600_000) });

    // Valid, then already used.
    assert.equal((await verify({ token })).status, 200);
    assert.equal(await verified(), true);
    await expectCode({ token }, 'link_used', /already been used/);
  });

  test('copy-and-paste leftovers around a real token still verify', async () => {
    const variants = [(t) => `${t}.`, (t) => ` ${t} `, (t) => `${t.slice(0, 40)}\n${t.slice(40)}`, (t) => encodeURIComponent(t).replace('.', '%2E'), (t) => `<${t}>`];
    for (const [i, variant] of variants.entries()) {
      const email = `copy${i}@example.com`;
      const cookie = await signUp(email);
      await request(app).post('/api/auth/verify-email/send').set('Cookie', cookie);
      const res = await request(app).post('/api/auth/verify-email').send({ token: variant(tokenFrom(mailer.sent.at(-1))) });
      assert.equal(res.status, 200, `variant ${i}: ${JSON.stringify(res.body)}`);
      assert.equal(await verified(email), true);
    }
  });

  test('after the link: the seller page lets them apply', async () => {
    const cookie = await signUp();
    await request(app).post('/api/auth/verify-email/send').set('Cookie', cookie);
    await request(app).post('/api/auth/verify-email').send({ token: tokenFrom(mailer.sent[0]) });
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', cookie)).body.user.emailVerified, true);
    assert.equal((await apply(cookie)).status, 201);
  });

  test('sending is rate limited per account and needs a sign-in', async () => {
    assert.equal((await request(app).post('/api/auth/verify-email/send')).status, 401);
    const cookie = await signUp();
    for (let i = 0; i < 3; i++) assert.equal((await request(app).post('/api/auth/verify-email/send').set('Cookie', cookie)).status, 200);
    const limited = await request(app).post('/api/auth/verify-email/send').set('Cookie', cookie);
    assert.equal(limited.status, 429);
    assert.match(limited.body.error.message, /several emails/);
    assert.equal(mailer.sent.length, 3);
    // Someone else isn't affected.
    assert.equal((await request(app).post('/api/auth/verify-email/send').set('Cookie', await signUp('other@example.com'))).status, 200);
  });

  test('an unverified seller can’t apply; once verified they can', async () => {
    const cookie = await signUp();
    const blocked = await apply(cookie);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.error.code, 'email_not_verified');
    assert.equal(await Shop.countDocuments(), 0);

    await request(app).post('/api/auth/verify-email/send').set('Cookie', cookie);
    await request(app).post('/api/auth/verify-email').send({ token: tokenFrom(mailer.sent[0]) });
    assert.equal((await apply(cookie)).status, 201);
  });

  test('a shop can’t go live while its owner’s email isn’t confirmed', async () => {
    const cookie = await signUp();
    await User.updateOne({ email: validBuyer.email }, { emailVerified: true });
    const { body } = await apply(cookie);
    await User.updateOne({ email: validBuyer.email }, { emailVerified: false }); // e.g. an account from before
    const admin = await adminCookie();
    const detail = await request(app).get(`/api/admin/shops/${body.shop.id}`).set('Cookie', admin);
    assert.deepEqual(detail.body.shop.checks, { emailVerified: false, phoneVerified: false, phoneVerificationRequired: false });
    const refused = await request(app).post(`/api/admin/shops/${body.shop.id}/approve`).set('Cookie', admin);
    assert.equal(refused.status, 409);
    assert.match(refused.body.error.message, /confirmed their email/);
    await User.updateOne({ email: validBuyer.email }, { emailVerified: true });
    assert.equal((await request(app).post(`/api/admin/shops/${body.shop.id}/approve`).set('Cookie', admin)).status, 200);
  });

  test('migration: admins and existing shop owners count as verified, once; buyers don’t', async () => {
    const make = (email, role = 'buyer') => User.create({ name: email, email, country: 'NG', role, passwordHash: 'x' });
    const admin = await make('a@example.com', 'admin');
    const seller = await make('s@example.com', 'seller');
    const pending = await make('p@example.com');
    const buyer = await make('b@example.com');
    for (const [owner, slug] of [[seller, 's'], [pending, 'p']]) await Shop.create({ owner: owner._id, name: slug, slug, country: 'NG' });

    assert.equal(await markExistingAccountsVerified(), 3);
    const state = async (u) => (await User.findById(u._id)).emailVerified;
    assert.deepEqual([await state(admin), await state(seller), await state(pending), await state(buyer)], [true, true, true, false]);
    assert.ok(await Migration.exists({ name: 'email-verified-existing-accounts-v1' }));

    await make('later-admin@example.com', 'admin');
    assert.equal(await markExistingAccountsVerified(), null, 'runs once; safe to repeat');
    assert.equal(await verified('later-admin@example.com'), false);
  });

  test('the console mailer prints the message; unconnected providers fail clearly', async () => {
    const lines = [];
    const original = console.log;
    console.log = (m) => lines.push(String(m));
    try {
      await createMailer({ provider: 'console' }).send({ to: 'x@example.com', subject: 'Hi', text: 'Open https://ticsto.test/verify-email?token=abc' });
    } finally {
      console.log = original;
    }
    assert.match(lines.join('\n'), /To: x@example.com[\s\S]*verify-email\?token=abc/);
    await assert.rejects(createMailer({ provider: 'resend' }).send({ to: 'x@example.com', subject: 's', text: 't' }), /doesn’t send through resend yet/);
    assert.throws(() => createMailer({ provider: 'pigeon' }), /Invalid MAIL_PROVIDER/);
  });
});

describe('phone numbers', () => {
  test('Nigerian format: +234 or 0 followed by 10 digits, stored as +234…', () => {
    const ok = { '+234 801 234 5678': '+2348012345678', '08012345678': '+2348012345678', '0801-234-5678': '+2348012345678', '(0801) 234 5678': '+2348012345678', '+2349012345678': '+2349012345678' };
    for (const [input, out] of Object.entries(ok)) assert.equal(normalizeNigerianPhone(input), out, input);
    for (const bad of ['', null, '8012345678', '+23480123456789', '+1 801 234 5678', '0801234567', '2348012345678', '0801 234 567a']) assert.equal(normalizeNigerianPhone(bad), null, String(bad));
  });

  test('the application checks the format and saves it as +234…, not verified', async () => {
    const cookie = await signUp();
    await User.updateOne({ email: validBuyer.email }, { emailVerified: true });
    const bad = await apply(cookie, { ...application, phone: '801 234 5678' });
    assert.equal(bad.status, 400);
    assert.match(bad.body.error.fields.phone, /Nigerian phone number/);
    const ok = await apply(cookie);
    assert.equal(ok.status, 201);
    const v = await ShopVerification.findOne({ shop: ok.body.shop.id });
    assert.deepEqual([v.phone, v.phoneVerified], ['+2348012345678', false]);
    assert.deepEqual([ok.body.shop.application.phoneVerified, ok.body.shop.phoneVerificationRequired], [false, false]);
  });

  test('PHONE_VERIFICATION=off: nothing blocks, and no codes are sent', async () => {
    const cookie = await signUp();
    await User.updateOne({ email: validBuyer.email }, { emailVerified: true });
    const { body } = await apply(cookie);
    const send = await request(app).post('/api/shops/mine/phone/send-code').set('Cookie', cookie);
    assert.equal(send.status, 409);
    assert.equal(sms.sent.length, 0);
    const admin = await adminCookie();
    assert.equal((await request(app).post(`/api/admin/shops/${body.shop.id}/approve`).set('Cookie', admin)).status, 200, 'approved with the phone unverified');
  });

  test('PHONE_VERIFICATION=on: the shop can’t go live until the 6-digit code is entered', async () => {
    const cookie = await signUp(validBuyer.email, appPhoneOn);
    await User.updateOne({ email: validBuyer.email }, { emailVerified: true });
    const { body } = await apply(cookie, application, appPhoneOn);
    assert.equal(body.shop.phoneVerificationRequired, true);
    const admin = await adminCookie(appPhoneOn);
    const approve = () => request(appPhoneOn).post(`/api/admin/shops/${body.shop.id}/approve`).set('Cookie', admin);
    const refused = await approve();
    assert.equal(refused.status, 409);
    assert.match(refused.body.error.message, /phone number/);
    assert.equal((await request(appPhoneOn).get(`/api/admin/shops/${body.shop.id}`).set('Cookie', admin)).body.shop.checks.phoneVerificationRequired, true);

    const verify = (code) => request(appPhoneOn).post('/api/shops/mine/phone/verify').set('Cookie', cookie).send({ code });
    assert.equal((await verify('123456')).status, 409, 'no code sent yet');
    assert.equal((await request(appPhoneOn).post('/api/shops/mine/phone/send-code').set('Cookie', cookie)).status, 200);
    assert.equal(smsOn.sent[0].to, '+2348012345678');
    const code = /(\d{6})/.exec(smsOn.sent[0].text)[1];
    assert.match(smsOn.sent[0].text, /expires in 10 minutes/);
    const wrong = await verify(code === '000000' ? '111111' : '000000');
    assert.equal(wrong.status, 400);
    assert.match(wrong.body.error.fields.code, /4 tries left/);
    assert.equal((await verify('12345')).status, 400, 'six digits');

    assert.deepEqual((await verify(code)).body, { phoneVerified: true });
    assert.equal((await approve()).status, 200);
  });

  test('a code allows 5 tries and expires after 10 minutes', async () => {
    const cookie = await signUp(validBuyer.email, appPhoneOn);
    await User.updateOne({ email: validBuyer.email }, { emailVerified: true });
    const { body } = await apply(cookie, application, appPhoneOn);
    const send = () => request(appPhoneOn).post('/api/shops/mine/phone/send-code').set('Cookie', cookie);
    const verify = (code) => request(appPhoneOn).post('/api/shops/mine/phone/verify').set('Cookie', cookie).send({ code });
    await send();
    const code = /(\d{6})/.exec(smsOn.sent.at(-1).text)[1];
    const wrongCode = code === '999999' ? '888888' : '999999';
    for (let i = 0; i < 5; i++) assert.equal((await verify(wrongCode)).status, 400);
    assert.equal((await verify(code)).status, 429, 'the right code no longer works after 5 wrong tries');

    await send();
    const fresh = /(\d{6})/.exec(smsOn.sent.at(-1).text)[1];
    await ShopVerification.updateOne({ shop: body.shop.id }, { 'phoneCode.expiresAt': new Date(Date.now() - 1000) });
    const expired = await verify(fresh);
    assert.equal(expired.status, 400);
    assert.match(expired.body.error.message, /expired/);
  });

  test('sending codes is rate limited', async () => {
    const limited = createApp({ ...opts, sms: fakeSms(), phoneVerification: true, phoneCodeRateLimit: 2 });
    const cookie = await signUp(validBuyer.email, limited);
    await User.updateOne({ email: validBuyer.email }, { emailVerified: true });
    await apply(cookie, application, limited);
    const send = () => request(limited).post('/api/shops/mine/phone/send-code').set('Cookie', cookie);
    assert.deepEqual([(await send()).status, (await send()).status, (await send()).status], [200, 200, 429]);
  });
});
