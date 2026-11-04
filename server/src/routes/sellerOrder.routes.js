import { Router } from 'express';
import { listSellerOrders, shipOrder } from '../controllers/order.controller.js';
import { requireApprovedOrSuspendedShop, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { shipSchema } from '../validators/checkout.schemas.js';

const router = Router();

// Open while the shop is suspended: paid orders must still be shipped (9.2).
router.use(requireRole('seller'), requireApprovedOrSuspendedShop);

router.get('/', listSellerOrders);
router.post('/:id/ship', validateBody(shipSchema), shipOrder);

export default router;
