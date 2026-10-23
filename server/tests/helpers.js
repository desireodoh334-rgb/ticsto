// Import this first in every test file: it sets test config before the app loads.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-at-least-32-characters-long';
process.env.JWT_EXPIRES_IN = '7d';
process.env.DATA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.PRIVATE_UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'ticsto-private-'));
delete process.env.SELLER_COUNTRIES; // default: Nigeria only
// Payments: tests use a fake Flutterwave client (fakeFlutterwave below).
for (const k of ['FLW_PUBLIC_KEY', 'FLW_SECRET_KEY', 'FLW_ENCRYPTION_KEY', 'FX_MANUAL_NGN_PER_USD']) delete process.env[k];
process.env.FLW_WEBHOOK_HASH = 'test-webhook-hash';

let mongo;

// Starts a throwaway MongoDB. Where MongoDB's download site is unreachable, set
// MONGOMS_SYSTEM_BINARY to a local mongod binary.
export async function startDb() {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
}

export async function stopDb() {
  await mongoose.disconnect();
  await mongo?.stop();
}

export async function clearDb() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

// The session cookie from a supertest response, ready for a Cookie header.
export function sessionCookie(res) {
  const header = res.headers['set-cookie']?.find((c) => c.startsWith('ticsto_session='));
  return header?.split(';')[0];
}

export const validBuyer = Object.freeze({
  name: 'Ada Buyer',
  email: 'ada@example.com',
  password: 'correct horse battery',
  country: 'NG',
});

// Stands in for Flutterwave in tests: a settable NGN rate, recorded payment
// requests, and transactions to "verify".
export function fakeFlutterwave({ rate = 1500 } = {}) {
  const fake = {
    rate,
    rateCalls: 0,
    failRate: false,
    payments: [],
    transactions: new Map(),
    async getRate() {
      fake.rateCalls++;
      if (fake.failRate) throw new Error('rates API down');
      return fake.rate;
    },
    async createPayment(payload) {
      fake.payments.push(payload);
      return { link: `https://checkout.flutterwave.test/pay/${payload.tx_ref}` };
    },
    async verifyTransaction(id) {
      const tx = fake.transactions.get(String(id));
      if (!tx) throw Object.assign(new Error('Transaction not found'), { status: 502 });
      return tx;
    },
    // Records what Flutterwave would report for a payment.
    addTransaction(tx) {
      fake.transactions.set(String(tx.id), tx);
      return tx;
    },
  };
  return fake;
}
