import { Router } from 'express';
import { z } from 'zod';
import { act, dismiss, productReports, queue, report } from '../controllers/listingReport.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { REPORT_REASONS } from '../models/ListingReport.js';
import { reason, reasonSchema } from '../validators/admin.schemas.js';

const reportSchema = z.object({
  reason: z.enum(REPORT_REASONS, { error: 'Choose what’s wrong with this listing.' }),
  details: z.string().trim().max(2000, 'Keep it under 2000 characters.').optional().transform((v) => v || undefined),
});
const actionSchema = z.object({ reason, suspendShop: z.boolean().optional() });

export function listingReportRoutes() {
  const router = Router();
  const admin = requireRole('admin');
  router.post('/products/:id/report', requireAuth, validateBody(reportSchema), report);
  router.get('/admin/reports', admin, queue);
  router.get('/admin/reports/products/:productId', admin, productReports);
  router.post('/admin/reports/products/:productId/dismiss', admin, validateBody(reasonSchema), dismiss);
  router.post('/admin/reports/products/:productId/action', admin, validateBody(actionSchema), act);
  return router;
}
