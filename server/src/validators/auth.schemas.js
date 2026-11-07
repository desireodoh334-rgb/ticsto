import { z } from 'zod';
import { COUNTRY_CODES } from '../utils/countries.js';

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

const name = z
  .string({ error: 'Enter your name.' })
  .trim()
  .min(1, 'Enter your name.')
  .max(120, 'Name must be 120 characters or fewer.');

const email = z
  .string({ error: 'Enter your email address.' })
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address.').max(254, 'Email address is too long.'));

const country = z
  .string({ error: 'Choose your country.' })
  .trim()
  .toUpperCase()
  .refine((code) => COUNTRY_CODES.includes(code), 'Choose your country.');

// Optional; an empty string clears it.
const phone = z
  .string()
  .trim()
  .max(30, 'Phone number is too long.')
  .regex(/^(\+?[0-9 ()-]{6,30})?$/, 'Enter a valid phone number, e.g. +234 801 234 5678.')
  .optional();

export const registerSchema = z.object({
  name,
  email,
  password: z
    .string({ error: 'Choose a password.' })
    .min(PASSWORD_MIN, `Password must be at least ${PASSWORD_MIN} characters.`)
    .max(PASSWORD_MAX, `Password must be ${PASSWORD_MAX} characters or fewer.`),
  country,
  phone,
});

export const loginSchema = z.object({
  email,
  // No length rule here: the message for a wrong password is the same either way.
  password: z.string({ error: 'Enter your password.' }).min(1, 'Enter your password.').max(PASSWORD_MAX),
});

export const updateMeSchema = z
  .object({ name: name.optional(), country: country.optional(), phone })
  .refine((data) => Object.keys(data).length > 0, 'Nothing to update.');

export const verifyEmailSchema = z.object({
  token: z.string({ error: 'This link is incomplete. Open the link from the email again.' }).trim().min(20, 'This link is incomplete. Open the link from the email again.').max(200),
});
