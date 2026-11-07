import { Router } from 'express';
import { approveShop, cancelShopReferral, getShop, getShopDocument, listShops, rejectShop, waiveNewSellerHoldForShop } from '../controllers/adminShop.controller.js';
import {
  approveProduct,
  getProductForReview,
  listAllCategories,
  listFlaggedOrders,
  listProducts,
  rejectProduct,
  updateCategory,
} from '../controllers/adminProduct.controller.js';
import { getOrderForAdmin, listAllOrders } from '../controllers/order.controller.js';
import { ban, getUser, listActions, listUsers, reinstate, suspend, unban } from '../controllers/adminUser.controller.js';
import { reasonSchema } from '../validators/admin.schemas.js';
import { adminDashboard, RANGES } from '../services/dashboard.js';
import { requireRole } from '../middleware/auth.js';
import { validateBody } from '../middleware/validate.js';
import { cancelReferralSchema, rejectSchema } from '../validators/shop.schemas.js';
import { categoryUpdateSchema } from '../validators/product.schemas.js';

const router = Router();

// Every admin route needs the admin role.
router.use(requireRole('admin'));

router.get('/shops', listShops);
router.get('/shops/:id', getShop);
router.get('/shops/:id/documents/:docId', getShopDocument);
router.post('/shops/:id/approve', approveShop);
router.post('/shops/:id/reject', validateBody(rejectSchema), rejectShop);
router.post('/shops/:id/referral/cancel', validateBody(cancelReferralSchema), cancelShopReferral);
router.post('/shops/:id/suspend', validateBody(reasonSchema), suspend);
router.post('/shops/:id/reinstate', validateBody(reasonSchema), reinstate);
router.post('/shops/:id/new-seller-hold/waive', validateBody(reasonSchema), waiveNewSellerHoldForShop);

router.get('/users', listUsers);
router.get('/users/:id', getUser);
router.post('/users/:id/ban', validateBody(reasonSchema), ban);
router.post('/users/:id/unban', validateBody(reasonSchema), unban);

router.get('/actions', listActions);

// The dashboard (step 10): ?range=today|7d|30d, default 7d.
router.get('/dashboard', async (req, res) => {
  const range = Object.keys(RANGES).includes(req.query.range) ? req.query.range : '7d';
  res.json(await adminDashboard(range));
});

router.get('/products', listProducts);
router.get('/products/:id', getProductForReview);
router.post('/products/:id/approve', approveProduct);
router.post('/products/:id/reject', validateBody(rejectSchema), rejectProduct);

router.get('/orders', listAllOrders);
router.get('/orders/flagged', listFlaggedOrders);
router.get('/orders/:id', getOrderForAdmin);

router.get('/categories', listAllCategories);
router.patch('/categories/:id', validateBody(categoryUpdateSchema), updateCategory);

export default router;
