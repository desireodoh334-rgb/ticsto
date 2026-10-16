import mongoose from 'mongoose';
import { z } from 'zod';

export const MAX_PRICE_USD_CENTS = 100_000_000; // $1,000,000
export const MAX_STOCK = 100_000;
export const MAX_IMAGES = 8;

// "12.5" -> 1250. Parsed as text, never through floating point.
export function dollarsToCents(text) {
  const [whole, frac = ''] = text.split('.');
  return Number(whole) * 100 + Number(frac.padEnd(2, '0'));
}

const price = z
  .string({ error: 'Enter a price in US dollars.' })
  .trim()
  .transform((v) => v.replace(/^\$/, '').replace(/,/g, ''))
  .pipe(z.string().regex(/^\d{1,7}(\.\d{1,2})?$/, 'Enter a price in US dollars, e.g. 12.50.'))
  .transform(dollarsToCents)
  .refine((c) => c > 0, 'Price must be more than $0.')
  .refine((c) => c <= MAX_PRICE_USD_CENTS, 'Price must be $1,000,000 or less.');

const stock = z.coerce
  .number({ error: 'Enter how many you have in stock.' })
  .int('Stock must be a whole number.')
  .min(0, 'Stock can’t be negative.')
  .max(MAX_STOCK, `Stock must be ${MAX_STOCK.toLocaleString('en')} or less.`);

const objectId = (message) => z.string({ error: message }).refine((v) => mongoose.isValidObjectId(v), message);

const productFields = {
  title: z.string({ error: 'Enter a title.' }).trim().min(3, 'Title must be at least 3 characters.').max(150, 'Title must be 150 characters or fewer.'),
  description: z.string().trim().max(5000, 'Description must be 5000 characters or fewer.').optional(),
  category: objectId('Choose a category.'),
  price,
  stock,
  sku: z.string().trim().max(60, 'SKU must be 60 characters or fewer.').optional(),
};

export const createProductSchema = z.object(productFields);
export const updateProductSchema = z
  .object(Object.fromEntries(Object.entries(productFields).map(([k, v]) => [k, v.optional()])))
  .refine((d) => Object.keys(d).length > 0, 'Nothing to update.');

export const imageOrderSchema = z.object({
  order: z.array(z.string().min(1)).max(MAX_IMAGES),
});

export const listQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  category: z.string().trim().max(80).optional(),
  shop: z.string().trim().max(80).optional(),
  minPrice: z.string().trim().regex(/^\d{1,7}(\.\d{1,2})?$/).transform(dollarsToCents).optional().catch(undefined),
  maxPrice: z.string().trim().regex(/^\d{1,7}(\.\d{1,2})?$/).transform(dollarsToCents).optional().catch(undefined),
  sort: z.enum(['relevance', 'newest', 'price_asc', 'price_desc']).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(500).optional().catch(1),
});

export const categoryUpdateSchema = z
  .object({
    // Percent in the UI; stored as a fraction. null = use the default rate.
    commissionRate: z.number({ error: 'Enter a commission between 0% and 100%.' }).min(0, 'Enter a commission between 0% and 100%.').max(1, 'Enter a commission between 0% and 100%.').nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, 'Nothing to update.');
