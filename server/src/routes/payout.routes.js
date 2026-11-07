import { Router } from 'express';
import {
  approveAccount,
  approveRun,
  recheckAccount,
  createRunNow,
  getPayoutRun,
  listBanks,
  listPayoutRuns,
  myReferrals,
  mySellerPayouts,
  rejectRun,
  resolveUnknown,
  retry,
  updateMyPayoutAccount,
} from '../controllers/payout.controller.js';
import { requireApprovedOrSuspendedShop, requireApprovedShop, requireAuth, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { approveAccountSchema, payoutAccountSchema, rejectRunSchema, resolveSchema } from '../validators/payout.schemas.js';

export function payoutRoutes() {
  const router = Router();
  const seller = [requireRole('seller'), requireApprovedShop];
  const admin = requireRole('admin');

  router.get('/banks', requireAuth, listBanks);

  // Suspended sellers can still see what they're owed (money stays owed, 8.7).
  router.get('/seller/payouts', requireRole('seller'), requireApprovedOrSuspendedShop, mySellerPayouts);
  router.get('/seller/referrals', requireRole('seller'), requireApprovedOrSuspendedShop, myReferrals);
  router.put('/seller/payout-account', ...seller, validateBody(payoutAccountSchema), updateMyPayoutAccount);

  router.get('/admin/payouts', admin, listPayoutRuns);
  router.post('/admin/payouts/runs', admin, createRunNow);
  router.get('/admin/payouts/runs/:id', admin, getPayoutRun);
  router.post('/admin/payouts/runs/:id/approve', admin, approveRun);
  router.post('/admin/payouts/runs/:id/reject', admin, validateBody(rejectRunSchema), rejectRun);
  router.post('/admin/payouts/:id/retry', admin, retry);
  router.post('/admin/payouts/:id/resolve', admin, validateBody(resolveSchema), resolveUnknown);
  router.post('/admin/shops/:id/payout-account/approve', admin, validateBody(approveAccountSchema), approveAccount);
  router.post('/admin/shops/:id/payout-account/recheck', admin, recheckAccount);

  return router;
}
