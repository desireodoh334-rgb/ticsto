import { clearDb, sessionCookie, startDb, stopDb } from './helpers.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Dispute, LedgerEntry, ListingReport, Order, PayoutRun, Product, Shop, User } from '../src/models/index.js';
import { adminDashboard, changePct, rangeWindow } from '../src/services/dashboard.js';
import { hashPassword } from '../src/utils/password.js';

const app = createApp({ authRateLimit: 1000, imageStore: { upload() {}, remove() {} } });
const NOW = new Date('2026-11-06T10:00:00Z'); // 11:00 in Lagos
const id = () => new mongoose.Types.ObjectId();

before(startDb);
after(stopDb);
beforeEach(clearDb);

async function shop(name, extra = {}) {
  const s = await Shop.collection.insertOne({ owner: id(), name, slug: name.toLowerCase(), country: 'NG', status: 'approved', createdAt: NOW, updatedAt: NOW, ...extra });
  return s.insertedId;
}
// A paid order (NGN) at `paidAt`; created at the same time unless given.
function order(shopId, totalMinor, paidAt, { status = 'paid', createdAt = paidAt, currency = 'NGN', paid = true } = {}) {
  return {
    orderNumber: `TIC-${randomUUID().slice(0, 8)}`,
    checkoutId: randomUUID(),
    buyer: id(),
    shop: shopId,
    status,
    charge: { currency, totalMinor, subtotalMinor: totalMinor, shippingMinor: 0, commissionMinor: 0, sellerNetMinor: totalMinor, fxRate: 1500 },
    payment: { status: paid ? 'successful' : 'pending', paidAt: paid ? new Date(paidAt) : undefined, txRef: 'x' },
    createdAt: new Date(createdAt),
    updatedAt: new Date(createdAt),
  };
}
const entry = (account, direction, amountMinor, at, currency = 'NGN') => ({ transactionId: randomUUID(), type: 'commission', account, direction, amountMinor, currency, createdAt: new Date(at) });

describe('periods', () => {
  test('ranges are whole Lagos days up to now; the previous period is the same days shifted back', () => {
    const today = rangeWindow('today', NOW);
    assert.equal(today.start.toISOString(), '2026-11-05T23:00:00.000Z', 'Lagos midnight');
    assert.equal(today.prevStart.toISOString(), '2026-11-04T23:00:00.000Z');
    assert.equal(today.prevEnd.toISOString(), '2026-11-05T10:00:00.000Z', 'yesterday, same time of day');
    const week = rangeWindow('7d', NOW);
    assert.equal(week.start.toISOString(), '2026-10-30T23:00:00.000Z');
    assert.equal(week.prevStart.toISOString(), '2026-10-23T23:00:00.000Z');
    assert.equal(rangeWindow('30d', NOW).days, 30);
    assert.equal(rangeWindow('nonsense', NOW).days, 7, 'default 7 days');
  });

  test('% change: rounded to 1 decimal; null when there’s nothing to compare with', () => {
    assert.equal(changePct(300, 200), 50);
    assert.equal(changePct(100, 300), -66.7);
    assert.equal(changePct(0, 0), 0);
    assert.equal(changePct(500, 0), null);
    assert.equal(changePct(0, 500), -100);
  });
});

describe('figures', () => {
  test('sales in range vs the previous period, one point per day with zeros filled in', async () => {
    const s = await shop('Ada');
    await Order.collection.insertMany([
      order(s, 100_000, '2026-11-05T23:30:00Z'), // 00:30 on 6 Nov in Lagos
      order(s, 200_000, '2026-11-02T12:00:00Z'),
      order(s, 200_000, '2026-10-28T12:00:00Z'), // previous period
      order(s, 999_000, '2026-10-29T12:00:00Z', { currency: 'USD' }), // not NGN: left out
      order(s, 777_000, '2026-11-03T12:00:00Z', { paid: false, status: 'pending_payment' }), // not paid
    ]);
    const d = await adminDashboard('7d', NOW);
    assert.deepEqual(d.money.sales, { valueMinor: 300_000, previousMinor: 200_000, changePct: 50 });
    assert.equal(d.salesByDay.length, 7);
    assert.deepEqual(d.salesByDay.map((p) => p.date), ['2026-10-31', '2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06']);
    assert.deepEqual(d.salesByDay.map((p) => p.totalMinor), [0, 0, 200_000, 0, 0, 0, 100_000]);
    const today = await adminDashboard('today', NOW);
    assert.equal(today.salesByDay.length, 1);
    assert.equal(today.money.sales.valueMinor, 100_000);
  });

  test('commission comes from the ledger (refund reversals subtracted); paid out from confirmed payouts', async () => {
    await LedgerEntry.collection.insertMany([
      entry('platform_revenue', 'credit', 10_000, '2026-11-04T10:00:00Z'),
      entry('platform_revenue', 'debit', 2_000, '2026-11-05T10:00:00Z'), // refund after completion
      entry('platform_revenue', 'credit', 4_000, '2026-10-25T10:00:00Z'), // previous period
      entry('platform_revenue', 'credit', 50_000, '2026-11-04T10:00:00Z', 'USD'), // other currency
      entry('seller_paid', 'credit', 70_000, '2026-11-03T10:00:00Z'),
    ]);
    const d = await adminDashboard('7d', NOW);
    assert.deepEqual(d.money.commission, { valueMinor: 8_000, previousMinor: 4_000, changePct: 100 });
    assert.deepEqual(d.money.paidOut, { valueMinor: 70_000, previousMinor: 0, changePct: null });
  });

  test('escrow counts only orders still held, now and at the end of the previous period; the ledger is checked against it', async () => {
    const s = await shop('Ada');
    const held = order(s, 4_200_000, '2026-11-05T09:00:00Z', { status: 'paid' }); // ₦42,000, like TIC-261105-Y43NTA
    held.orderNumber = 'TIC-261105-Y43NTA';
    held.escrow = { status: 'held', heldAt: new Date('2026-11-05T09:00:00Z') };
    const released = order(s, 2_325_000, '2026-10-28T09:00:00Z', { status: 'completed' }); // ₦23,250, like TIC-261103-NGEX6H
    released.orderNumber = 'TIC-261103-NGEX6H';
    released.escrow = { status: 'released', heldAt: new Date('2026-10-28T09:00:00Z'), releasedAt: new Date('2026-11-03T09:00:00Z') };
    const refunded = order(s, 1_000_000, '2026-10-20T09:00:00Z', { status: 'refunded' });
    refunded.escrow = { status: 'refunded', heldAt: new Date('2026-10-20T09:00:00Z') };
    refunded.statusHistory = [{ status: 'refunded', at: new Date('2026-10-22T09:00:00Z') }];
    const frozen = order(s, 500_000, '2026-11-01T09:00:00Z', { status: 'disputed' });
    frozen.escrow = { status: 'frozen', heldAt: new Date('2026-11-01T09:00:00Z') };
    const { insertedIds } = await Order.collection.insertMany([held, released, refunded, frozen]);

    // The ledger as it was found: both payments went in, but the released
    // order's release entry is missing.
    await LedgerEntry.collection.insertMany([
      { ...entry('escrow', 'credit', 4_200_000, '2026-11-05T09:00:00Z'), order: insertedIds[0] },
      { ...entry('escrow', 'credit', 2_325_000, '2026-10-28T09:00:00Z'), order: insertedIds[1] },
      { ...entry('escrow', 'credit', 500_000, '2026-11-01T09:00:00Z'), order: insertedIds[3] },
    ]);

    const d = await adminDashboard('7d', NOW);
    // Now: the held order + the frozen one (on hold for a dispute). Released and refunded don't count.
    assert.equal(d.money.escrow.valueMinor, 4_200_000 + 500_000);
    // End of the previous period (6 Nov − 7 days, 10:00 UTC = 30 Oct): only the
    // released order was held then (paid 28 Oct, released 3 Nov); the refund had left on 22 Oct.
    assert.equal(d.money.escrow.previousMinor, 2_325_000);
    assert.equal(d.money.escrow.changePct, 102.2);
    assert.deepEqual(d.checks, { escrowLedgerMinor: 7_025_000, escrowDifferenceMinor: 2_325_000, escrowMismatchedOrders: 0 });

    // The reconciliation names the released order and repairs its missing release entry.
    const { escrowMismatches, fixEscrowMismatches } = await import('../src/services/escrowCheck.js');
    const found = await escrowMismatches();
    assert.deepEqual(found.map((m) => [m.orderNumber, m.issue, m.expectedMinor, m.ledgerMinor]), [['TIC-261103-NGEX6H', 'missing_release', 0, 2_325_000]]);
    assert.equal(await fixEscrowMismatches(found), 1);
    assert.deepEqual(await escrowMismatches(), []);
    assert.equal((await adminDashboard('7d', NOW)).checks.escrowDifferenceMinor, 0);
  });

  test('one held and one released order: only the held one is in escrow', async () => {
    const s = await shop('Ada');
    const held = order(s, 4_200_000, '2026-11-05T09:00:00Z');
    held.escrow = { status: 'held', heldAt: new Date('2026-11-05T09:00:00Z') };
    const released = order(s, 2_325_000, '2026-11-03T09:00:00Z', { status: 'completed' });
    released.escrow = { status: 'released', heldAt: new Date('2026-11-03T09:00:00Z'), releasedAt: new Date('2026-11-04T09:00:00Z') };
    await Order.collection.insertMany([held, released]);
    const d = await adminDashboard('7d', NOW);
    assert.equal(d.money.escrow.valueMinor, 4_200_000);
    assert.equal(d.money.escrow.previousMinor, 0);
  });

  test('orders by status, new buyers and sellers, top shops', async () => {
    const ada = await shop('Ada');
    const bola = await shop('Bola', { reviewedAt: new Date('2026-11-03T10:00:00Z') });
    await shop('Old', { reviewedAt: new Date('2026-09-01T10:00:00Z') });
    await Order.collection.insertMany([
      order(ada, 100_000, '2026-11-01T10:00:00Z', { status: 'shipped' }),
      order(ada, 100_000, '2026-11-02T10:00:00Z', { status: 'completed' }),
      order(bola, 500_000, '2026-11-03T10:00:00Z', { status: 'refunded' }),
      order(bola, 50_000, '2026-11-03T10:00:00Z', { status: 'cancelled', paid: false }),
      order(bola, 50_000, '2026-11-04T10:00:00Z', { status: 'disputed' }),
    ]);
    await User.collection.insertMany([
      { name: 'New', email: 'n@example.com', role: 'buyer', createdAt: new Date('2026-11-04T10:00:00Z') },
      { name: 'Admin', email: 'a@example.com', role: 'admin', createdAt: new Date('2026-11-04T10:00:00Z') },
      { name: 'Old', email: 'o@example.com', role: 'buyer', createdAt: new Date('2026-09-04T10:00:00Z') },
    ]);
    const d = await adminDashboard('7d', NOW);
    assert.deepEqual(d.orders.byStatus, { paid: 0, shipped: 1, delivered: 0, completed: 1, disputed: 1, cancelledRefunded: 2 });
    assert.equal(d.orders.total, 5);
    assert.deepEqual(d.people, { newBuyers: 1, newSellers: 1 });
    assert.deepEqual(d.topShops.map((s) => [s.name, s.totalMinor, s.orders]), [['Bola', 550_000, 2], ['Ada', 200_000, 2]]);
  });

  test('“needs you” counts', async () => {
    await shop('Pending', { status: 'pending' });
    await shop('Review', { payout: { review: { status: 'name_mismatch' } } });
    await Product.collection.insertMany(['a', 'b', 'c'].map((slug, i) => ({ shop: id(), slug, status: i < 2 ? 'pending' : 'approved' })));
    await Dispute.collection.insertMany([{ isOpen: true }, { isOpen: false }]);
    await ListingReport.collection.insertMany([{ status: 'open' }, { status: 'reviewing' }, { status: 'dismissed' }]);
    await PayoutRun.collection.insertOne({ day: '2026-11-06', status: 'awaiting_approval', active: true, held: [] });
    const d = await adminDashboard('7d', NOW);
    assert.deepEqual(d.needsYou, { shops: 1, products: 2, disputes: 1, reports: 2, payoutAccounts: 1, payoutRuns: 1 });
  });
});

describe('the endpoint', () => {
  async function login(role) {
    await User.create({ name: 'Ada Admin', email: `${role}@example.com`, country: 'NG', role, passwordHash: await hashPassword('password123') });
    return sessionCookie(await request(app).post('/api/auth/login').send({ email: `${role}@example.com`, password: 'password123' }));
  }

  test('admins only', async () => {
    assert.equal((await request(app).get('/api/admin/dashboard')).status, 401);
    for (const role of ['buyer', 'seller']) assert.equal((await request(app).get('/api/admin/dashboard').set('Cookie', await login(role))).status, 403, role);
  });

  test('an empty database gives zeros, not errors; unknown ranges fall back to 7 days', async () => {
    const cookie = await login('admin');
    await User.deleteMany({ role: 'admin', email: { $ne: 'admin@example.com' } });
    for (const range of ['today', '7d', '30d', 'bogus']) {
      const res = await request(app).get(`/api/admin/dashboard?range=${range}`).set('Cookie', cookie);
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.range, range === 'bogus' ? '7d' : range);
      assert.equal(res.body.salesByDay.length, { today: 1, '7d': 7, '30d': 30, bogus: 7 }[range]);
      for (const k of ['sales', 'commission', 'escrow', 'paidOut']) assert.deepEqual(res.body.money[k], { valueMinor: 0, previousMinor: 0, changePct: 0 });
      assert.deepEqual(res.body.checks, { escrowLedgerMinor: 0, escrowDifferenceMinor: 0, escrowMismatchedOrders: 0 });
      assert.equal(res.body.orders.total, 0);
      assert.deepEqual(res.body.topShops, []);
      assert.deepEqual(res.body.needsYou, { shops: 0, products: 0, disputes: 0, reports: 0, payoutAccounts: 0, payoutRuns: 0 });
    }
  });
});
