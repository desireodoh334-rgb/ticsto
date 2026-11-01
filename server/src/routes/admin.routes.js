import { Router } from 'express';
import { approveShop, cancelShopReferral, getShop, getShopDocument, listShops, rejectShop } from '../controllers/adminShop.controller.js';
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
