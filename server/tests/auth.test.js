import { clearDb, sessionCookie, startDb, stopDb, validBuyer } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { User } from '../src/models/index.js';

const app = createApp({ authRateLimit: 1000 });

before(startDb);
after(stopDb);
beforeEach(clearDb);

async function register(body = validBuyer) {
  return request(app).post('/api/auth/register').send(body);
}

describe('POST /api/auth/register', () => {
  test('creates a buyer and starts a session in an httpOnly cookie', async () => {
    const res = await register();
    assert.equal(res.status, 201);
    assert.equal(res.body.user.email, 'ada@example.com');
    assert.equal(res.body.user.role, 'buyer');
    assert.equal(res.body.user.passwordHash, undefined);

    const cookie = res.headers['set-cookie'].find((c) => c.startsWith('ticsto_session='));
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Lax/);
    assert.match(cookie, /Expires=/);
  });

  test('stores a scrypt hash, never the password', async () => {
    await register();
    const user = await User.findOne({ email: 'ada@example.com' }).select('+passwordHash');
    assert.match(user.passwordHash, /^scrypt\$/);
    assert.ok(!user.passwordHash.includes(validBuyer.password));
  });

  test('ignores a role sent by the client', async () => {
    const res = await register({ ...validBuyer, role: 'admin' });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.role, 'buyer');
  });

  test('rejects a duplicate email regardless of case', async () => {
    await register();
    const res = await register({ ...validBuyer, email: 'ADA@Example.com' });
    assert.equal(res.status, 409);
    assert.ok(res.body.error.fields.email);
  });

  test('returns a message per invalid field', async () => {
    const res = await register({ name: '', email: 'nope', password: 'short', country: 'XX' });
    assert.equal(res.status, 400);
    assert.deepEqual(Object.keys(res.body.error.fields).sort(), ['country', 'email', 'name', 'password']);
  });

  test('rejects passwords over 128 characters', async () => {
    const res = await register({ ...validBuyer, password: 'a'.repeat(129) });
    assert.equal(res.status, 400);
    assert.ok(res.body.error.fields.password);
  });
});

describe('POST /api/auth/login', () => {
  beforeEach(() => register());

  test('signs in with the right password', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'Ada@example.com', password: validBuyer.password });
    assert.equal(res.status, 200);
    assert.ok(sessionCookie(res));
  });

  test('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await request(app).post('/api/auth/login').send({ email: validBuyer.email, password: 'wrong password' });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'wrong password' });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.error.message, unknown.body.error.message);
    assert.equal(sessionCookie(wrong), undefined);
  });

  test('refuses a disabled account', async () => {
    await User.updateOne({ email: validBuyer.email }, { isActive: false });
    const res = await request(app).post('/api/auth/login').send({ email: validBuyer.email, password: validBuyer.password });
    assert.equal(res.status, 403);
  });
});

describe('session', () => {
  test('GET /me returns the user for a valid session and 401 without one', async () => {
    const cookie = sessionCookie(await register());
    const me = await request(app).get('/api/auth/me').set('Cookie', cookie);
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, validBuyer.email);

    const anon = await request(app).get('/api/auth/me');
    assert.equal(anon.status, 401);
  });

  test('logout clears the cookie', async () => {
    const res = await request(app).post('/api/auth/logout');
    assert.equal(res.status, 204);
    assert.match(res.headers['set-cookie'][0], /ticsto_session=;.*Expires=Thu, 01 Jan 1970/);
  });

  test('a disabled account loses its existing session', async () => {
    const cookie = sessionCookie(await register());
    await User.updateOne({ email: validBuyer.email }, { isActive: false });
    const res = await request(app).get('/api/auth/me').set('Cookie', cookie);
    assert.equal(res.status, 401);
  });

  test('rejects tokens that are forged, unsigned or expired', async () => {
    const { body } = await register();
    const id = body.user.id;
    const forged = jwt.sign({}, 'some-other-secret-that-is-32-characters', { subject: id });
    const unsigned = jwt.sign({}, null, { subject: id, algorithm: 'none' });
    const expired = jwt.sign({ exp: Math.floor(Date.now() / 1000) - 60 }, process.env.JWT_SECRET, { subject: id });

    for (const token of [forged, unsigned, expired, 'garbage']) {
      const res = await request(app).get('/api/auth/me').set('Cookie', `ticsto_session=${token}`);
      assert.equal(res.status, 401, token);
    }
  });
});

describe('PATCH /api/auth/me', () => {
  test('updates name, country and phone but not role or email', async () => {
    const cookie = sessionCookie(await register());
    const res = await request(app)
      .patch('/api/auth/me')
      .set('Cookie', cookie)
      .send({ name: 'Ada B.', country: 'gh', phone: '+233 20 123 4567', role: 'admin', email: 'x@example.com' });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.name, 'Ada B.');
    assert.equal(res.body.user.country, 'GH');
    assert.equal(res.body.user.role, 'buyer');
    assert.equal(res.body.user.email, validBuyer.email);
  });

  test('requires a session', async () => {
    const res = await request(app).patch('/api/auth/me').send({ name: 'X' });
    assert.equal(res.status, 401);
  });
});

describe('rate limiting', () => {
  test('blocks an IP after too many attempts', async () => {
    const limited = createApp({ authRateLimit: 3 });
    const attempt = () => request(limited).post('/api/auth/login').send({ email: 'a@example.com', password: 'x' });
    for (let i = 0; i < 3; i++) assert.equal((await attempt()).status, 401);
    const blocked = await attempt();
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.error.message, /Too many attempts/);
  });
});
