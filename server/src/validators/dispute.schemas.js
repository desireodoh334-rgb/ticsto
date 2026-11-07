import { z } from 'zod';
import { reason } from './admin.schemas.js';

export const messageSchema = z.object({
  body: z.string({ error: 'Write a message.' }).trim().min(1, 'Write a message.').max(2000, 'Keep it under 2000 characters.'),
});

// One per submit in the admin pages: a repeat of the same request (a
// double-click, a retried request) returns the first result instead of acting twice.
const requestId = z.string().trim().min(8).max(100).optional();

const minor = z.number({ error: 'Enter an amount.' }).int('Enter an amount in kobo (whole number).').positive('Enter an amount above zero.');

export const decideSchema = z.object({
  outcome: z.enum(['release_to_seller', 'refund_full', 'refund_partial'], { error: 'Choose a decision.' }),
  refundMinor: minor.optional(),
  reason,
  requestId,
});

export const refundSentSchema = z.object({
  flutterwaveRef: z.string({ error: 'Enter the Flutterwave refund reference.' }).trim().min(3, 'Enter the Flutterwave refund reference.').max(100),
  reason,
  requestId,
});

export const orderRefundSchema = z.object({
  flagId: z.string().trim().regex(/^[0-9a-f]{24}$/i).optional(),
  amountMinor: minor.optional(),
  confirmNegative: z.boolean().optional(),
  reason,
  requestId,
});
