// Import this first in every test file: it sets test config before the app loads.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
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

// Starts a throwaway MongoDB as a one-node replica set, so transactions work
// as they do on Atlas. Where MongoDB's download site is unreachable, set
// MONGOMS_SYSTEM_BINARY to a local mongod binary.
export async function startDb() {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  await mongoose.connect(mongo.getUri());
  // Collections and indexes must exist before the first transaction uses them.
  await Promise.all(Object.values(mongoose.models).map((m) => m.createCollection().then(() => m.syncIndexes())));
}

// The test database's connection string, e.g. for running a script against it.
export const dbUri = () => mongo.getUri();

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

    // Payouts (step 8)
    banks: [
      { code: '044', name: 'Access Bank' },
      { code: '058', name: 'Guaranty Trust Bank' },
      { code: '100004', name: 'OPay Digital Services (Paycom)' },
      { code: '100033', name: 'PalmPay' },
    ],
    // account number -> name the bank has for it
    accountNames: new Map(),
    transfers: new Map(), // id -> transfer
    transferRequests: [],
    // What the next createTransfer does: 'ok' | 'refuse' | 'no_answer' | 'fail_now'
    nextTransfer: [],
    async getBanks() {
      return fake.banks;
    },
    async resolveAccount({ accountNumber }) {
      const name = fake.accountNames.get(accountNumber);
      if (!name) throw Object.assign(new Error('Account not found'), { status: 502, refused: true });
      return { accountName: name };
    },
    async createTransfer(payload) {
      fake.transferRequests.push(payload);
      const mode = fake.nextTransfer.shift() ?? 'ok';
      if (mode === 'refuse') throw Object.assign(new Error('Insufficient balance'), { status: 502, refused: true, providerMessage: 'Insufficient balance' });
      if (mode === 'no_answer') throw Object.assign(new Error('timeout'), { status: 502, noResponse: true });
      const id = String(5000 + fake.transfers.size);
      const transfer = { id, reference: payload.reference, status: mode === 'fail_now' ? 'FAILED' : 'NEW', fee: 26.88, amount: payload.amount, currency: payload.currency };
      fake.transfers.set(id, transfer);
      return { id, status: transfer.status, fee: transfer.fee };
    },
    async getTransfer(id) {
      const t = fake.transfers.get(String(id));
      if (!t) throw Object.assign(new Error('Transfer not found'), { status: 502, refused: true });
      return { ...t };
    },
    async findTransferByReference(reference) {
      const t = [...fake.transfers.values()].find((x) => x.reference === reference);
      return t ? { ...t } : null;
    },
    // Flutterwave finishing a transfer
    setTransferStatus(id, status, message) {
      Object.assign(fake.transfers.get(String(id)), { status, message });
    },
  };
  return fake;
}
