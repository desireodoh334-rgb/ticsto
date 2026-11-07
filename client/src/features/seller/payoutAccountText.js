// What the seller's Payouts page says about their payout account. Never the
// name on the ID or at the bank: only whether it matched.
export const NAME_MISMATCH_TEXT = 'The account name doesn’t match your verified ID. Use an account in your own name.';
export const NAME_UNCHECKED_TEXT = 'We couldn’t confirm the account name yet. We’ll review it.';

const PENDING_TEXT = {
  unverified: 'We check the account name with your bank before your first payout.',
  name_mismatch: NAME_MISMATCH_TEXT,
  changed: 'You changed your payout account. Payouts are on hold until TICSTO approves the change.',
};

export function payoutAccountText(account) {
  if (account.review === 'verified') {
    // "Name checked" only when the bank's name truly matched the ID; an admin
    // approval without that is just "Approved".
    return account.nameCheck === 'match' ? 'Name checked. Payouts go to this account.' : 'Approved. Payouts go to this account.';
  }
  if (account.nameCheck === 'mismatch' || account.nameMatches === false) return NAME_MISMATCH_TEXT;
  if (account.nameCheck === 'unchecked') return NAME_UNCHECKED_TEXT;
  return PENDING_TEXT[account.review] ?? '';
}
