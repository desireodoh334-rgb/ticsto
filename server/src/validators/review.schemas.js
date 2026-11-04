import { z } from 'zod';

const rating = z.number({ error: 'Choose a rating from 1 to 5 stars.' }).int('Choose a rating from 1 to 5 stars.').min(1, 'Choose a rating from 1 to 5 stars.').max(5, 'Choose a rating from 1 to 5 stars.');
const body = z.string().trim().max(2000, 'Keep your review under 2000 characters.').optional().transform((v) => v || undefined);

export const createReviewSchema = z.object({
  productId: z.string({ error: 'Choose a product.' }).regex(/^[0-9a-f]{24}$/i, 'Choose a product.'),
  rating,
  body,
});
export const editReviewSchema = z.object({ rating, body });
export const replySchema = z.object({
  body: z.string({ error: 'Write a reply.' }).trim().min(1, 'Write a reply.').max(1000, 'Keep your reply under 1000 characters.'),
});
