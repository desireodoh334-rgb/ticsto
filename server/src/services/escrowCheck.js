import { inTransaction } from '../config/transactions.js';
import { LedgerEntry, Order } from '../models/index.js';
import { recordPayment, recordRelease, recordSettlementRelease } from './ledger.js';

// Escrow reconciliation: each order's escrow balance in the ledger (credits −
// debits on the escrow account) must match its escrow status: the order's
// total while held or frozen, zero once released or refunded. A mismatch means
// a ledger entry is missing, e.g. an order marked released without its
// release entry (edited by hand, or a crash between the two writes).
//
//   missing_payment  escrow held, but no money recorded into escrow
//   missing_release  released, but the money never left escrow in the ledger
//   other            anything else (reported only; fix by hand)
const HELD = ['held', 'frozen'];

export async function escrowMismatches() {
  const balances = await LedgerEntry.aggregate([
    { $match: { account: 'escrow', order: { $ne: null } } },
    { $group: { _id: '$order', balanceMinor: { $sum: { $cond: [{ $eq: ['$direction', 'credit'] }, '$amountMinor', { $multiply: ['$amountMinor', -1] }] } } } },
  ]);
  const ledgerByOrder = new Map(balances.map((b) => [String(b._id), b.balanceMinor]));
  const orders = await Order.find(
    { 'charge.currency': { $exists: true }, $or: [{ 'escrow.heldAt': { $exists: true } }, { _id: { $in: balances.map((b) => b._id) } }] },
    { orderNumber: 1, status: 1, escrow: 1, charge: 1, settlement: 1 }
  );
  const out = [];
  for (const o of orders) {
    const expectedMinor = HELD.includes(o.escrow?.status) ? o.charge.totalMinor : 0;
    const ledgerMinor = ledgerByOrder.get(String(o._id)) ?? 0;
    if (ledgerMinor === expectedMinor) continue;
    let issue = 'other';
    if (HELD.includes(o.escrow.status) && ledgerMinor === 0) issue = 'missing_payment';
    else if (o.escrow.status === 'released' && ledgerMinor === o.charge.totalMinor - (o.settlement?.refundMinor ?? 0)) issue = 'missing_release';
    out.push({ id: o.id, orderNumber: o.orderNumber, status: o.status, escrowStatus: o.escrow.status, currency: o.charge.currency, expectedMinor, ledgerMinor, issue });
  }
  return out;
}

// Writes the missing entries for the issues that can be fixed safely. Only
// ever run by hand (`npm run check:escrow -- --fix`), never automatically.
export async function fixEscrowMismatches(mismatches) {
  let fixed = 0;
  for (const m of mismatches.filter((x) => x.issue !== 'other')) {
    await inTransaction(async () => {
      const order = await Order.findById(m.id);
      if (m.issue === 'missing_payment') await recordPayment(order);
      else if (order.settlement?.sellerNetMinor != null) await recordSettlementRelease(order, order.settlement, { reason: 'reconciliation' });
      else await recordRelease(order, { reason: order.escrow.releaseReason ?? 'reconciliation' });
    });
    fixed++;
  }
  return fixed;
}
