import { clearDb, dbUri, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { promisify } from 'node:util';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { business } from '../src/config/business.js';
import { AdminAction, Order, Shop, User } from '../src/models/index.js';
import { confirmDelivery, markShipped, releaseDueEscrow } from '../src/services/escrow.js';
import { hashPassword } from '../src/utils/password.js';

// New-seller hold: while a shop has fewer than NEW_SELLER_ORDER_COUNT (3)
// completed orders, orders it ships get NEW_SELLER_EXTRA_ESCROW_DAYS (7) added
// to the automatic release. Buyer confirmation and disputes are unchanged.

const app = createApp({ authRateLimit: 1000 });
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
const run = promisify(execFile);

before(startDb);
after(stopDb);
beforeEach(clearDb);

async function user(email, role) {
  return User.create({ name: email, email, country: 'NG', role, emailVerified: true, passwordHash: await hashPassword('password123') });
}
const login = async (email) => sessionCookie(await request(app).post('/api/auth/login').send({ email, password: 'password123' }));

async function shop(slug = 'ada') {
  const owner = await user(`${slug}@example.com`, 'seller');
  return Shop.create({ owner: owner._id, name: slug, slug, country: 'NG', status: 'approved' });
}

// A paid order waiting to be shipped.
function paidOrder(s, buyer = new mongoose.Types.ObjectId()) {
  return Order.create({
    orderNumber: `TIC-261107-${randomUUID().slice(0, 6).toUpperCase()}`,
    checkoutId: randomUUID(),
    buyer,
    shop: s._id,
    items: [{ product: new mongoose.Types.ObjectId(), title: 'Item', unitPriceUsdCents: 1000, qty: 1, commissionRate: 0.05, commissionCents: 50 }],
    amounts: { subtotalCents: 1000, shippingCents: 0, totalCents: 1000, commissionRate: 0.05, commissionCents: 50, feePayer: 'platform', sellerNetCents: 950 },
    charge: { currency: 'NGN', fxRate: 1500, fxSource: 'flutterwave', fxLockedAt: new Date(), subtotalMinor: 1_500_000, shippingMinor: 0, totalMinor: 1_500_000, commissionMinor: 75_000, sellerNetMinor: 1_425_000 },
    shippingAddress: { fullName: 'B', phone: '+234 800 000 0001', line1: '1', city: 'Lagos', region: 'Lagos', country: 'NG' },
    payment: { txRef: 'ticsto-x-1', status: 'successful', flwTransactionId: '1', paidAt: new Date() },
    reservation: { status: 'consumed', expiresAt: new Date() },
    status: 'paid',
    escrow: { status: 'held', heldAt: new Date() },
  });
}

const daysHeld = (o) => Math.round((o.escrow.autoReleaseAt - o.shippedAt) / DAY);

describe('new-seller hold', () => {
  test('the defaults: 3 completed orders, 7 extra days', () => {
    assert.deepEqual([business.newSellerOrderCount, business.newSellerExtraEscrowDays, business.escrowDays], [3, 7, 14]);
  });

  test('orders shipped before the shop’s 3rd completed order get 7 extra days; the 4th doesn’t', async () => {
    const s = await shop();
    const held = [];
    for (let i = 1; i <= 4; i++) {
      const order = await markShipped((await paidOrder(s))._id, s._id, {});
      held.push([daysHeld(order), order.escrow.newSellerHoldDays ?? 0]);
      await Order.updateOne({ _id: order._id }, { status: 'completed', 'escrow.status': 'released' }); // completes before the next one ships
    }
    assert.deepEqual(held, [[21, 7], [21, 7], [21, 7], [14, 0]]);
  });

  test('a waived shop gets no hold; orders already shipped with it lose the extra days; logged with the reason', async () => {
    const s = await shop();
    const before = await markShipped((await paidOrder(s))._id, s._id, {});
    assert.equal(daysHeld(before), 21);

    await user('admin@example.com', 'admin');
    const admin = await login('admin@example.com');
    const waive = (body) => request(app).post(`/api/admin/shops/${s.id}/new-seller-hold/waive`).set('Cookie', admin).send(body);
    assert.equal((await waive({})).status, 400, 'needs a reason');
    const res = await waive({ reason: 'Established business, known to the team' });
    assert.equal(res.status, 200);
    assert.deepEqual([res.body.newSellerHold.waived, res.body.ordersShortened], [true, 1]);
    assert.equal((await waive({ reason: 'Again, by mistake' })).status, 409);

    const shortened = await Order.findById(before._id);
    assert.deepEqual([daysHeld(shortened), shortened.escrow.newSellerHoldDays], [14, 0]);
    const after = await markShipped((await paidOrder(s))._id, s._id, {});
    assert.deepEqual([daysHeld(after), after.escrow.newSellerHoldDays ?? 0], [14, 0]);

    const log = await AdminAction.findOne({ action: 'new_seller_hold_waived' });
    assert.equal(log.reason, 'Established business, known to the team');
    const detail = await request(app).get(`/api/admin/shops/${s.id}`).set('Cookie', admin);
    assert.equal(detail.body.shop.newSellerHold.waived, true);
  });

  test('the buyer confirming early still releases 48 hours later; disputes still freeze it', async () => {
    const s = await shop();
    const buyer = new mongoose.Types.ObjectId();
    const order = await markShipped((await paidOrder(s, buyer))._id, s._id, {});
    assert.equal(daysHeld(order), 21);
    const confirmed = await confirmDelivery(order._id, buyer);
    assert.ok(Math.abs(confirmed.escrow.autoReleaseAt - confirmed.deliveredAt - 48 * HOUR) < 1000, 'the usual 48-hour window');
    assert.equal(await releaseDueEscrow(new Date(Date.now() + 47 * HOUR)), 0);
    assert.equal(await releaseDueEscrow(new Date(Date.now() + 49 * HOUR)), 1);
    const released = await Order.findById(order._id);
    assert.deepEqual([released.status, released.escrow.releaseReason], ['completed', 'buyer_confirmed']);
  });

  test('automatic release waits for the extra days', async () => {
    const s = await shop();
    const order = await markShipped((await paidOrder(s))._id, s._id, {});
    assert.equal(await releaseDueEscrow(new Date(order.shippedAt.getTime() + 15 * DAY)), 0, 'not after the usual 14 days');
    assert.equal(await releaseDueEscrow(new Date(order.shippedAt.getTime() + 21 * DAY + HOUR)), 1);
  });

  test('an old order keeps its stored release date when the config changes', async () => {
    const s = await shop();
    const order = await markShipped((await paidOrder(s))._id, s._id, {});
    const stored = order.escrow.autoReleaseAt.getTime();
    // A server started with different settings runs the release job and ships a new order.
    const fresh = await paidOrder(s);
    const script = `
      import mongoose from 'mongoose';
      import { markShipped, releaseDueEscrow } from './src/services/escrow.js';
      await mongoose.connect(process.env.MONGO_URI);
      const released = await releaseDueEscrow(new Date(${order.shippedAt.getTime() + 16 * DAY}));
      const shipped = await markShipped('${fresh.id}', '${s.id}', {});
      console.log(JSON.stringify({ released, days: Math.round((shipped.escrow.autoReleaseAt - shipped.shippedAt) / ${DAY}) }));
      await mongoose.disconnect();`;
    const env = { ...process.env, MONGO_URI: dbUri(), NEW_SELLER_EXTRA_ESCROW_DAYS: '1', ESCROW_DAYS: '10' };
    const { stdout } = await run('node', ['--input-type=module', '-e', script], { env });
    assert.deepEqual(JSON.parse(stdout.trim().split('\n').at(-1)), { released: 0, days: 11 }, 'new settings only affect new shipments');
    const old = await Order.findById(order._id);
    assert.deepEqual([old.escrow.autoReleaseAt.getTime(), old.escrow.newSellerHoldDays, old.escrow.status], [stored, 7, 'held']);
  });

  test('the seller and the admin see the hold on the order', async () => {
    const s = await shop();
    const order = await paidOrder(s);
    const seller = await login('ada@example.com');
    const shipped = await request(app).post(`/api/seller/orders/${order.id}/ship`).set('Cookie', seller).send({});
    assert.equal(shipped.status, 200, JSON.stringify(shipped.body));
    assert.equal(shipped.body.order.newSellerHoldDays, 7);
    await user('admin@example.com', 'admin');
    const detail = await request(app).get(`/api/admin/orders/${order.id}`).set('Cookie', await login('admin@example.com'));
    assert.equal(detail.body.order.escrow.newSellerHoldDays, 7);
  });
});
