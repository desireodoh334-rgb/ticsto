import { Migration, Shop, User } from '../models/index.js';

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

export async function runMigrations() {
  await markExistingAccountsVerified();
}
