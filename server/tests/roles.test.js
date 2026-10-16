import { clearDb, sessionCookie, startDb, stopDb, validBuyer } from './helpers.js';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadUser, requireRole } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import { User } from '../src/models/index.js';

// A tiny app with one admin-only route, to test the middleware on its own.
const guarded = express()
  .use(cookieParser(), loadUser)
  .get('/admin-only', requireRole('admin'), (_req, res) => res.json({ ok: true }))
  .use(errorHandler);

before(startDb);
after(stopDb);
beforeEach(clearDb);

async function buyerCookie() {
  const res = await request(createApp({ authRateLimit: 1000 })).post('/api/auth/register').send(validBuyer);
  return sessionCookie(res);
}

test('requireRole: 401 when signed out', async () => {
  assert.equal((await request(guarded).get('/admin-only')).status, 401);
});

test('requireRole: 403 for a signed-in user without the role', async () => {
  const cookie = await buyerCookie();
  assert.equal((await request(guarded).get('/admin-only').set('Cookie', cookie)).status, 403);
});

test('requireRole: role changes apply without signing in again', async () => {
  const cookie = await buyerCookie();
  await User.updateOne({ email: validBuyer.email }, { role: 'admin' });
  assert.equal((await request(guarded).get('/admin-only').set('Cookie', cookie)).status, 200);
});
