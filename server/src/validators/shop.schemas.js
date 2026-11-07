import { z } from 'zod';
import { business } from '../config/business.js';
import { PAYOUT_METHODS } from '../models/Shop.js';
import { dollarsToCents } from './product.schemas.js';
import { NIGERIAN_PHONE_MESSAGE, normalizeNigerianPhone } from '../utils/phone.js';

const text = (label, max, { required = true } = {}) => {
  const base = z.string().trim().max(max, `${label} must be ${max} characters or fewer.`);
  return required ? z.string({ error: `Enter ${label.toLowerCase()}.` }).trim().min(1, `Enter ${label.toLowerCase()}.`).max(max, `${label} must be ${max} characters or fewer.`) : base.optional();
};

// Flat field names, because the application is sent as multipart form data.
export const applicationSchema = z
  .object({
    shopName: text('Business name', 80).refine((v) => /[a-z0-9]/i.test(v), 'Business name needs at least one letter or number.'),
    description: text('Description', 2000, { required: false }),
    legalName: text('Your full name', 120),
    // Nigerian sellers: +234 or 0 followed by 10 digits, saved as +234XXXXXXXXXX (below).
    phone: z
      .string({ error: 'Enter your phone number.' })
      .trim()
      .regex(/^\+?[0-9 ().-]{6,30}$/, 'Enter a valid phone number, e.g. +234 801 234 5678.'),
    addressLine1: text('Street address', 200),
    addressLine2: text('Address line 2', 200, { required: false }),
    city: text('City', 100),
    region: text('State or region', 100),
    postalCode: text('Postal code', 20, { required: false }),
    country: z
      .string({ error: 'Choose your country.' })
      .trim()
      .toUpperCase()
      .refine((c) => business.sellerCountries.includes(c), 'TICSTO doesn’t accept sellers from this country yet.'),
    // Bank accounts only for v1 (decision 8.3). OPay, PalmPay and similar are
    // in Flutterwave's bank list.
    payoutMethod: z
      .enum(PAYOUT_METHODS, { error: 'Choose how you want to be paid.' })
      .default('bank')
      .refine((m) => m === 'bank', 'TICSTO pays into bank accounts only for now (OPay, PalmPay and other mobile-money banks are in the bank list).'),
    // A bank from Flutterwave's list (decision 8.2). When the list can't be
    // loaded, the bank name can be typed instead and chosen from the list later.
    bankCode: z.string().trim().max(20).optional().transform((v) => v || undefined),
    payoutProvider: text('Bank name', 80, { required: false }),
    payoutAccountName: text('Account name', 120),
    payoutAccountNumber: z
      .string({ error: 'Enter your account number.' })
      .transform((v) => v.replace(/[\s-]/g, ''))
      .pipe(z.string().regex(/^\d{6,20}$/, 'Enter the account number using digits only.')),
    // Optional: another seller's referral code (only on the first application).
    referralCode: z
      .string()
      .trim()
      .toUpperCase()
      .max(20, 'Referral codes look like TIC-7KQ2MX.')
      .optional()
      .transform((v) => v || undefined),
  })
  .superRefine((data, ctx) => {
    if (data.country === 'NG' && !normalizeNigerianPhone(data.phone)) ctx.addIssue({ code: 'custom', path: ['phone'], message: NIGERIAN_PHONE_MESSAGE });
    if (!data.bankCode && !data.payoutProvider) ctx.addIssue({ code: 'custom', path: ['bankCode'], message: 'Choose your bank from the list.' });
    // Nigerian bank accounts (NUBAN) are exactly 10 digits.
    if (data.country === 'NG' && data.payoutMethod === 'bank' && data.payoutAccountNumber.length !== 10) {
      ctx.addIssue({ code: 'custom', path: ['payoutAccountNumber'], message: 'Nigerian bank account numbers have 10 digits.' });
    }
  })
  .transform((data) => (data.country === 'NG' ? { ...data, phone: normalizeNigerianPhone(data.phone) } : data));

export const rejectSchema = z.object({
  reason: z
    .string({ error: 'Tell the seller why, so they can fix it.' })
    .trim()
    .min(5, 'Tell the seller why, so they can fix it.')
    .max(1000, 'Reason must be 1000 characters or fewer.'),
});

export const cancelReferralSchema = z.object({
  reason: z
    .string({ error: 'Say why the referral is cancelled.' })
    .trim()
    .min(5, 'Say why the referral is cancelled.')
    .max(1000, 'Reason must be 1000 characters or fewer.'),
});

export const shippingSchema = z.object({
  shippingFee: z
    .string({ error: 'Enter a shipping fee in US dollars (0 for free shipping).' })
    .trim()
    .transform((v) => v.replace(/^\$/, ''))
    .pipe(z.string().regex(/^\d{1,5}(\.\d{1,2})?$/, 'Enter a shipping fee in US dollars, e.g. 5.00 (0 for free shipping).'))
    .transform(dollarsToCents)
    .refine((c) => c <= 100_000, 'Shipping fee must be $1,000 or less.'),
});

export const phoneCodeSchema = z.object({
  code: z.string({ error: 'Enter the 6-digit code.' }).trim().regex(/^\d{6}$/, 'Enter the 6-digit code.'),
});
