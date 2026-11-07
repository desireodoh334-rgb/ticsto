import mongoose from 'mongoose';
import { migratePayoutRunIndexes } from '../models/PayoutRun.js';
import { runMigrations } from '../migrations/index.js';
import { env } from './env.js';
import { detectTransactionSupport } from './transactions.js';

const RETRY_DELAY_MS = 5000;
const STATES = ['disconnected', 'connected', 'connecting', 'disconnecting'];

let retryTimer = null;
let stopping = false;
let wasConnected = false;

export function dbStatus() {
  return STATES[mongoose.connection.readyState] || 'unknown';
}

// Connects to MongoDB, retrying every few seconds until it succeeds.
// The HTTP server keeps running meanwhile; /api/health reports the DB status.
export async function connectDB(uri) {
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
    console.log(`[db] Connected to MongoDB (${mongoose.connection.name})`);
    await checkTransactions();
    await migratePayoutRunIndexes().catch((err) => console.error(`[db] Payout run index update failed: ${err.message}`));
    await runMigrations().catch((err) => console.error(`[db] Data migration failed: ${err.message}`));
  } catch (err) {
    if (stopping) return;
    console.error(`[db] Could not connect to MongoDB: ${err.message}`);
    console.error(`[db] Retrying in ${RETRY_DELAY_MS / 1000}s... (check MONGO_URI in server/.env)`);
    retryTimer = setTimeout(() => connectDB(uri), RETRY_DELAY_MS);
  }
}

// Money movements are saved in MongoDB transactions, which need a replica set
// (every Atlas cluster is one). Production refuses to run without them.
async function checkTransactions() {
  if (await detectTransactionSupport()) return;
  if (env.isProduction) {
    console.error('[db] This MongoDB server is not a replica set, so it can’t run transactions. TICSTO won’t handle money without them: use MongoDB Atlas (or a replica set) in MONGO_URI.');
    process.exit(1);
  }
  console.warn('[db] MongoDB is a standalone server: transactions are off, so an order change and its ledger entry are not saved together. Fine for local development; for transactions start mongod with --replSet rs0 and run rs.initiate() once.');
}

export async function disconnectDB() {
  stopping = true;
  clearTimeout(retryTimer);
  await mongoose.disconnect();
}

mongoose.connection.on('connected', () => {
  wasConnected = true;
});

// Only warn when an established connection drops, not on failed connect attempts.
mongoose.connection.on('disconnected', () => {
  if (wasConnected && !stopping) console.warn('[db] MongoDB disconnected, mongoose will try to reconnect');
});
