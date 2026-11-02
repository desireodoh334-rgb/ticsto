import { clearDb, sessionCookie, startDb, stopDb, validBuyer } from './helpers.js';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { User } from '../src/models/index.js';
import { resetPassword } from '../src/services/passwordReset.js';

const app = createApp({ authRateLimit: 1000 });
const NEW_PASSWORD = 'a brand new secret phrase';

before(startDb);
after(stopDb);
beforeEach(clearDb);

const signUp = async () => sessionCookie(await request(app).post('/api/auth/register').send(validBuyer));
const signIn = (password) => request(app).post('/api/auth/login').send({ email: validBuyer.email, password });
const me = (cookie) => request(app).get('/api/auth/me').set('Cookie', cookie);

test('sets the new password, and the old one stops working', async () => {
  await signUp();
  const result = await resetPassword(`  ${validBuyer.email.toUpperCase()} `, NEW_PASSWORD);
  assert.equal(result.email, validBuyer.email);
  assert.equal((await signIn(validBuyer.password)).status, 401);
  assert.equal((await signIn(NEW_PASSWORD)).status, 200);
  assert.ok((await User.findOne({ email: validBuyer.email })).passwordChangedAt);
});

test('signs the account out on every device', async () => {
  const oldCookie = await signUp();
  assert.equal((await me(oldCookie)).status, 200);
  await resetPassword(validBuyer.email, NEW_PASSWORD);
  assert.equal((await me(oldCookie)).status, 401, 'the old session no longer works');
  const fresh = sessionCookie(await signIn(NEW_PASSWORD));
  assert.equal((await me(fresh)).status, 200);
});

test('sessions from before session versions existed still work until a reset', async () => {
  await signUp();
  const user = await User.findOne({ email: validBuyer.email });
  const legacy = jwt.sign({}, process.env.JWT_SECRET, { algorithm: 'HS256', subject: user.id, expiresIn: '1h' });
  assert.equal((await me(`ticsto_session=${legacy}`)).status, 200);
  await resetPassword(validBuyer.email, NEW_PASSWORD);
  assert.equal((await me(`ticsto_session=${legacy}`)).status, 401);
});

test('refuses an unknown email or a password outside 8-128 characters, changing nothing', async () => {
  await signUp();
  const before = (await User.findOne({ email: validBuyer.email }).select('+passwordHash')).passwordHash;
  await assert.rejects(resetPassword('nobody@example.com', NEW_PASSWORD), /No account uses nobody@example.com/);
  await assert.rejects(resetPassword(validBuyer.email, 'short'), /8/);
  await assert.rejects(resetPassword(validBuyer.email, 'x'.repeat(129)), /128/);
  const after = await User.findOne({ email: validBuyer.email }).select('+passwordHash');
  assert.equal(after.passwordHash, before);
  assert.equal(after.sessionVersion, 0);
});

test('never prints the password, even when refusing it', async () => {
  await signUp();
  const printed = [];
  const saved = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  for (const k of Object.keys(saved)) console[k] = (...args) => printed.push(args.join(' '));
  const tooLong = `${NEW_PASSWORD}${'y'.repeat(120)}`;
  let refusal;
  try {
    await resetPassword(validBuyer.email, NEW_PASSWORD);
    refusal = await resetPassword(validBuyer.email, tooLong).catch((err) => err.message);
  } finally {
    Object.assign(console, saved);
  }
  assert.ok(!printed.join('\n').includes(NEW_PASSWORD));
  assert.ok(!refusal.includes(tooLong));
});

test('there is no web route for it', async () => {
  await signUp();
  for (const path of ['/api/auth/reset-password', '/api/auth/password', '/api/admin/reset-password', '/api/users/reset-password']) {
    const res = await request(app).post(path).send({ email: validBuyer.email, password: NEW_PASSWORD });
    assert.ok([401, 404].includes(res.status), `${path}: ${res.status}`);
  }
  assert.equal((await signIn(NEW_PASSWORD)).status, 401, 'password unchanged');
});

test('the script only runs in an interactive terminal', () => {
  const script = fileURLToPath(new URL('../scripts/reset-password.js', import.meta.url));
  const run = spawnSync(process.execPath, [script], { input: `${validBuyer.email}\n${NEW_PASSWORD}\n${NEW_PASSWORD}\n`, encoding: 'utf8', env: { ...process.env, MONGO_URI: 'mongodb://127.0.0.1:1/none' } });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /interactive terminal/);
  assert.ok(!`${run.stdout}${run.stderr}`.includes(NEW_PASSWORD));
});
