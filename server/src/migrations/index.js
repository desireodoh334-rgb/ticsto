import { AdminAction, Migration, Shop, ShopVerification, User } from '../models/index.js';
import { encryptString } from '../utils/encryption.js';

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

// The legal name on seller IDs used to be stored as plain text (and copied
// into the address). Encrypts each remaining one and removes the plain copies.
// Safe to run any number of times: only plain-text names are touched, and
// each update only applies if the name is still the one that was read.
export async function encryptLegalNames() {
  const plain = await ShopVerification.collection.find({ legalName: { $type: 'string' } }, { projection: { legalName: 1 } }).toArray();
  let done = 0;
  for (const v of plain) {
    const res = await ShopVerification.collection.updateOne(
      { _id: v._id, legalName: v.legalName },
      { $set: { legalNameEncrypted: encryptString(v.legalName.trim()) }, $unset: { legalName: '', 'address.fullName': '' } }
    );
    done += res.modifiedCount;
  }
  if (done) console.log(`[migrations] Encrypted the ID name of ${done} seller(s).`);
  return done;
}

export async function runMigrations() {
  await encryptLegalNames();
  await markExistingAccountsVerified();
  await flagUncheckedPayoutApprovals();
}
