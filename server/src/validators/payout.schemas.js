import { z } from 'zod';
import { reason } from './admin.schemas.js';

export const payoutAccountSchema = z.object({
  bankCode: z.string({ error: 'Choose your bank from the list.' }).trim().min(1, 'Choose your bank from the list.').max(20),
  accountName: z.string({ error: 'Enter the account name.' }).trim().min(1, 'Enter the account name.').max(120, 'Account name must be 120 characters or fewer.'),
  accountNumber: z
    .string({ error: 'Enter your account number.' })
    .transform((v) => v.replace(/[\s-]/g, ''))
    // Nigerian bank and mobile-money accounts (NUBAN) are 10 digits.
    .pipe(z.string().regex(/^\d{10}$/, 'Enter the 10-digit account number.')),
});

export const rejectRunSchema = z.object({
  reason,
});

export const resolveSchema = z.object({
  outcome: z.enum(['paid', 'failed'], { error: 'Choose what the Flutterwave dashboard shows.' }),
  note: z.string({ error: 'Add a note (what you checked).' }).trim().min(3, 'Add a note (what you checked).').max(1000),
});

// Approving a held payout account: a reason is required when the names don't
// fully match (checked in services/payoutAccount.js).
export const approveAccountSchema = z.object({
  reason: z.string().trim().max(1000, 'Reason must be 1000 characters or fewer.').optional(),
});
