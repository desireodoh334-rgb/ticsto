import { clearDb, fakeFlutterwave, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Order, User } from '../src/models/index.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp({ authRateLimit: 1000, imageStore: { upload() {}, remove() {} }, flutterwave: fakeFlutterwave() });

before(startDb);
after(stopDb);
beforeEach(clearDb);

const id = () => new mongoose.Types.ObjectId();
const base = (n, extra) => ({
  orderNumber: `TIC-261001-BAD${String(n).padStart(3, '0')}`,
  checkoutId: `00000000-0000-4000-8000-00000000000${n % 10}`,
  buyer: id(), // no such user
  shop: id(), // no such shop
  status: 'pending_payment',
  createdAt: new Date(Date.now() - n * 1000),
  ...extra,
});

// Older or broken orders, written straight to the database (no validation).
const SHAPES = {
  'step 5 order with a display estimate': { display: { currency: 'NGN', rate: 1500, totalMinor: 1 }, amounts: { totalCents: 1500 }, payment: { status: 'pending' } },
  'charge is null': { charge: null, amounts: { totalCents: 100 } },
  'charge is empty': { charge: {} },
  'charge without currency': { charge: { totalMinor: 500 } },
  'charge with a non-number total': { charge: { currency: 'NGN', totalMinor: 'abc' } },
  'no amounts, payment, escrow, items, flags or history': {},
  'escrow and payment are null': { escrow: null, payment: null, flags: null, items: null, statusHistory: null },
  'unknown status': { status: 'weird' },
  'history note saved before plurals were fixed': { statusHistory: [{ status: 'delivered', at: new Date(), note: 'Buyer confirmed delivery; payment released after 1 hours unless a problem is reported' }] },
};

async function admin() {
  await User.create({ name: 'Admin', email: 'admin@example.com', country: 'NG', role: 'admin', passwordHash: await hashPassword('password123') });
  return sessionCookie(await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'password123' }));
}

test('the full list and every Details view load with old, unpaid or partial orders', async () => {
  const docs = Object.values(SHAPES).map((shape, i) => base(i + 1, shape));
  await Order.collection.insertMany(docs);
  const cookie = await admin();

  const list = await request(app).get('/api/admin/orders').set('Cookie', cookie);
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.equal(list.body.orders.length, docs.length);
  for (const o of list.body.orders) {
    assert.equal(o.charge, null, `${o.orderNumber}: no usable charge`);
    assert.equal(typeof o.escrow.status, 'string');
    assert.equal(typeof o.payment.status, 'string');
    assert.ok(Array.isArray(o.flags));
  }

  for (const d of docs) {
    const res = await request(app).get(`/api/admin/orders/${d._id}`).set('Cookie', cookie);
    assert.equal(res.status, 200, `${d.orderNumber}: ${JSON.stringify(res.body)}`);
    assert.ok(Array.isArray(res.body.order.items));
    assert.ok(Array.isArray(res.body.order.statusHistory));
  }

  const noted = docs.find((d) => d.statusHistory?.[0]?.note);
  const detail = await request(app).get(`/api/admin/orders/${noted._id}`).set('Cookie', cookie);
  assert.match(detail.body.order.statusHistory[0].note, /after 1 hour unless/);

  for (const qs of ['?status=pending_payment', '?escrow=pending', '?flagged=1', '?q=BAD']) {
    assert.equal((await request(app).get(`/api/admin/orders${qs}`).set('Cookie', cookie)).status, 200, qs);
  }
  assert.equal((await request(app).get('/api/admin/orders/flagged').set('Cookie', cookie)).status, 200);
});

test('a server error never sends its raw text to the browser', async () => {
  const cookie = await admin();
  const realFind = Order.find;
  Order.find = () => {
    throw new TypeError("Cannot read properties of undefined (reading 'currency')");
  };
  const error = console.error;
  console.error = () => {};
  try {
    const res = await request(app).get('/api/admin/orders').set('Cookie', cookie);
    assert.equal(res.status, 500);
    assert.doesNotMatch(res.body.error.message, /Cannot read|undefined|TypeError/);
    assert.match(res.body.error.message, /Something went wrong/);
  } finally {
    Order.find = realFind;
    console.error = error;
  }
});
