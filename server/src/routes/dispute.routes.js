import { Router } from 'express';
import {
  decide,
  getDispute,
  getDisputeForOrder,
  getEvidenceFile,
  listDisputes,
  listRefunds,
  listSellerDisputes,
  postMessage,
  refundOrder,
  refundSent,
  uploadEvidence,
} from '../controllers/dispute.controller.js';
import { requireApprovedOrSuspendedShop, requireAuth, requireRole } from '../middleware/auth.js';
import { uploadFiles } from '../middleware/upload.js';
import { validateBody } from '../middleware/validate.js';
import { MAX_EVIDENCE_PER_PERSON } from '../models/Dispute.js';
import { decideSchema, messageSchema, orderRefundSchema, refundSentSchema } from '../validators/dispute.schemas.js';

export function disputeRoutes() {
  const router = Router();
  const admin = requireRole('admin');

  router.get('/disputes/by-order/:orderId', requireAuth, getDisputeForOrder);
  router.get('/disputes/:id', requireAuth, getDispute);
  router.post('/disputes/:id/messages', requireAuth, validateBody(messageSchema), postMessage);
  router.post('/disputes/:id/evidence', requireAuth, uploadFiles([{ name: 'files', maxCount: MAX_EVIDENCE_PER_PERSON }]), uploadEvidence);
  router.get('/disputes/:id/evidence/:evidenceId', requireAuth, getEvidenceFile);

  router.get('/seller/disputes', requireRole('seller'), requireApprovedOrSuspendedShop, listSellerDisputes);

  router.get('/admin/disputes', admin, listDisputes);
  router.post('/admin/disputes/:id/decide', admin, validateBody(decideSchema), decide);
  router.get('/admin/refunds', admin, listRefunds);
  router.post('/admin/refunds/:id/sent', admin, validateBody(refundSentSchema), refundSent);
  router.post('/admin/orders/:id/refund', admin, validateBody(orderRefundSchema), refundOrder);

  return router;
}
