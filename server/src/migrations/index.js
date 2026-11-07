import { AdminAction, Migration, Shop, User } from '../models/index.js';

// One-time data changes, run when the server connects to the database. Each
// runs once (recorded in the migrations collection) and is safe to run again.

// Email verification arrived after the first accounts: admins and everyone
// who already has a shop (the current test sellers) count as verified.
export async function markExistingAccountsVerified(now = new Date()) {
  const name = 'email-verified-existing-accounts-v1';
  if (await Migration.exists({ name })) return null;
  const owners = await Shop.distinct('owner');
  const res = await User.updateMany(
    { emailVerified: { $ne: true }, $or: [{ role: 'admin' }, { _id: { $in: owners } }] },
    { $set: { emailVerified: true, emailVerifiedAt: now } }
  );
  try {
    await Migration.create({ name, details: { marked: res.modifiedCount } });
  } catch (err) {
    if (err.code !== 11000) throw err; // another server instance recorded it first
  }
  if (res.modifiedCount) console.log(`[migrations] Marked ${res.modifiedCount} existing admin/seller account(s) as email-verified.`);
  return res.modifiedCount;
}

// Payout accounts approved with one click while their name had not been
// checked (no name from the bank, or approved before checks existed) stay
// approved, but each such approval is flagged in the admin action log as
// "Approved without name check" so an admin can review it.
export async function flagUncheckedPayoutApprovals(now = new Date()) {
  const name = 'flag-unchecked-payout-approvals-v1';
  if (await Migration.exists({ name })) return null;
  const approvals = await AdminAction.find({ action: 'payout_account_approved', $or: [{ reason: null }, { reason: '' }] });
  let flagged = 0;
  for (const a of approvals) {
    let result = a.details?.nameMatch;
    if (!result) {
      const shop = await Shop.findById(a.targetId, { 'payout.review.nameMatch': 1 });
      result = shop?.payout?.review?.nameMatch ?? 'unchecked';
    }
    if (result === 'match') continue;
    if (await AdminAction.exists({ action: 'payout_account_unchecked_approval', 'details.approvalId': a._id })) continue;
    await AdminAction.create({
      admin: a.admin,
      action: 'payout_account_unchecked_approval',
      targetType: 'shop',
      targetId: a.targetId,
      reason: 'Approved without name check',
      details: { approvalId: a._id, approvedAt: a.createdAt, nameMatch: result, flaggedAt: now, flaggedBy: 'migration' },
    });
    flagged++;
  }
  try {
    await Migration.create({ name, details: { flagged } });
  } catch (err) {
    if (err.code !== 11000) throw err;
  }
  if (flagged) console.warn(`[migrations] ${flagged} payout account approval(s) were made without a name check; flagged in the admin action log.`);
  return flagged;
}

export async function runMigrations() {
  await markExistingAccountsVerified();
  await flagUncheckedPayoutApprovals();
}
