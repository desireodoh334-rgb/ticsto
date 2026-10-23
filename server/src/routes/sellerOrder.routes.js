import { Router } from 'express';
import { listSellerOrders, shipOrder } from '../controllers/order.controller.js';
import { requireApprovedShop, requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { shipSchema } from '../validators/checkout.schemas.js';

const router = Router();

router.use(requireRole('seller'), requireApprovedShop);

router.get('/', listSellerOrders);
router.post('/:id/ship', validateBody(shipSchema), shipOrder);

export default router;
