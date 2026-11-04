import { z } from 'zod';

// Every admin decision needs a typed reason (decision 9.1).
export const reason = z
  .string({ error: 'Type the reason for this decision.' })
  .trim()
  .min(5, 'Type the reason for this decision (at least 5 characters).')
  .max(1000, 'Reason must be 1000 characters or fewer.');

export const reasonSchema = z.object({ reason });
