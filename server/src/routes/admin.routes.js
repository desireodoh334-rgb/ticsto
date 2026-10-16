import { Router } from 'express';
import { approveShop, getShop, getShopDocument, listShops, rejectShop } from '../controllers/adminShop.controller.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { rejectSchema } from '../validators/shop.schemas.js';

const router = Router();

// Every admin route needs the admin role.
router.use(requireRole('admin'));

router.get('/shops', listShops);
router.get('/shops/:id', getShop);
router.get('/shops/:id/documents/:docId', getShopDocument);
router.post('/shops/:id/approve', approveShop);
router.post('/shops/:id/reject', validateBody(rejectSchema), rejectShop);

export default router;
