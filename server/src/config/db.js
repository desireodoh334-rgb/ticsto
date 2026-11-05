import mongoose from 'mongoose';
import { migratePayoutRunIndexes } from '../models/PayoutRun.js';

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
    await migratePayoutRunIndexes().catch((err) => console.error(`[db] Payout run index update failed: ${err.message}`));
  } catch (err) {
    if (stopping) return;
    console.error(`[db] Could not connect to MongoDB: ${err.message}`);
    console.error(`[db] Retrying in ${RETRY_DELAY_MS / 1000}s... (check MONGO_URI in server/.env)`);
    retryTimer = setTimeout(() => connectDB(uri), RETRY_DELAY_MS);
  }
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
