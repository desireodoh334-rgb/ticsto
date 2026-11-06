// Checks that the ledger's escrow balance matches each order's escrow status
// (the admin dashboard warns when the totals differ). Run in server/:
//   npm run check:escrow          list the orders that don't match
//   npm run check:escrow -- --fix also write the missing release/payment entries
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { escrowMismatches, fixEscrowMismatches } from '../src/services/escrowCheck.js';

const money = (minor, currency) => new Intl.NumberFormat('en-NG', { style: 'currency', currency }).format(minor / 100);
const ISSUES = {
  missing_payment: 'held, but the payment into escrow is missing from the ledger (fixable)',
  missing_release: 'released, but the release entry is missing from the ledger (fixable)',
  other: 'doesn’t match; check this order by hand',
};

async function main() {
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 5000 });
  const mismatches = await escrowMismatches();
  if (!mismatches.length) {
    console.log('Escrow matches the ledger for every order.');
    return;
  }
  for (const m of mismatches) {
    console.log(`${m.orderNumber}  escrow ${m.escrowStatus}  expected ${money(m.expectedMinor, m.currency)}  ledger ${money(m.ledgerMinor, m.currency)}  → ${ISSUES[m.issue]}`);
  }
  if (process.argv.includes('--fix')) {
    const fixed = await fixEscrowMismatches(mismatches);
    console.log(`\nWrote the missing ledger entries for ${fixed} order(s). Run again to confirm.`);
  } else {
    console.log('\nRun with --fix to write the missing entries for the fixable ones.');
  }
}

main()
  .catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
