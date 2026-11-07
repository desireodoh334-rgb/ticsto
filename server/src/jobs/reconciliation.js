import mongoose from 'mongoose';
import { escrowMismatches } from '../services/escrowCheck.js';
import { plural } from '../utils/plural.js';

// Escrow reconciliation (the same check as `npm run check:escrow`), on server
// start and once a day. It only reads and reports: a mismatch is logged as an
// error and shown on the admin dashboard, and is never fixed automatically.
const DAY_MS = 24 * 60 * 60 * 1000;

let last = null; // { at, mismatches }

export const lastEscrowCheck = () => last;

export async function runEscrowCheck(now = new Date()) {
  const mismatches = await escrowMismatches();
  last = { at: now, mismatches };
  if (mismatches.length) {
    const list = mismatches.slice(0, 10).map((m) => `${m.orderNumber} (${m.issue})`).join(', ');
    console.error(
      `[reconciliation] ESCROW MISMATCH: ${plural(mismatches.length, 'order')} don’t match the ledger: ${list}${mismatches.length > 10 ? ', …' : ''}. ` +
        'Nothing was changed. Run `npm run check:escrow` in server/ to see the details.'
    );
  } else {
    console.log('[reconciliation] Escrow matches the ledger for every order.');
  }
  return mismatches;
}

async function safeRun() {
  try {
    await runEscrowCheck();
  } catch (err) {
    console.error(`[reconciliation] Escrow check failed: ${err.message}`);
  }
}

// Runs once the database is connected, then every day.
export function startReconciliationJob(intervalMs = DAY_MS) {
  if (mongoose.connection.readyState === 1) safeRun();
  else mongoose.connection.once('connected', safeRun);
  const timer = setInterval(safeRun, intervalMs);
  timer.unref();
  return timer;
}
