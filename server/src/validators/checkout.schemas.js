import { DISPUTE_REASONS } from '../models/Dispute.js';
import { z } from 'zod';
import { COUNTRY_CODES } from '../utils/countries.js';
import { MAX_LINES, MAX_QTY } from '../services/cart.js';

const items = z
  .array(
    z.object({
      productId: z.string().max(40),
      qty: z.number().int().min(1).max(MAX_QTY),
    }),
    { error: 'Your cart is empty.' }
  )
  .min(1, 'Your cart is empty.')
  .max(MAX_LINES, `A cart can hold up to ${MAX_LINES} different items.`);

const required = (label, max) =>
  z.string({ error: `Enter ${label}.` }).trim().min(1, `Enter ${label}.`).max(max, `Must be ${max} characters or fewer.`);

export const addressSchema = z.object({
  fullName: required('the recipient’s name', 120),
  phone: z.string({ error: 'Enter a phone number.' }).trim().regex(/^\+?[0-9 ()-]{6,30}$/, 'Enter a valid phone number, e.g. +234 801 234 5678.'),
  line1: required('the street address', 200),
  line2: z.string().trim().max(200).optional(),
  city: required('the city', 100),
  region: required('the state or region', 100),
  postalCode: z.string().trim().max(20).optional(),
  country: z
    .string({ error: 'Choose a country.' })
    .trim()
    .toUpperCase()
    .refine((c) => COUNTRY_CODES.includes(c), 'Choose a country.'),
});

export const quoteSchema = z.object({
  items,
  country: z.string().trim().toUpperCase().length(2).optional().catch(undefined),
});

export const checkoutSchema = z.object({
  items,
  address: addressSchema,
  saveAddress: z.boolean().optional(),
  // The total the buyer saw. If prices changed since, checkout stops and shows the new total.
  expectedTotalCents: z.number().int().min(0),
});

// Flutterwave's transaction id from the redirect (?transaction_id=…)
export const verifySchema = z.object({
  transactionId: z.union([z.string(), z.number()]).transform(String).pipe(z.string().regex(/^\d{1,20}$/, 'Invalid transaction.')),
});

// Seller marks an order shipped; the note is optional (courier, tracking number…).
export const shipSchema = z.object({
  note: z.string().trim().max(300, 'Keep the note under 300 characters.').optional().transform((v) => v || undefined),
});

// Buyer reports a problem with an order (freezes escrow).
export const disputeSchema = z.object({
  reason: z.enum(DISPUTE_REASONS, { error: 'Choose what went wrong.' }),
  description: z.string().trim().min(10, 'Tell us a little more (at least 10 characters).').max(2000, 'Keep it under 2000 characters.'),
});
