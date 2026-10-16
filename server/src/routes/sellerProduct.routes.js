import { Router } from 'express';
import {
  addImages,
  archiveProduct,
  createProduct,
  deleteProduct,
  getMyProduct,
  listMyProducts,
  removeImage,
  reorderImages,
  submitProduct,
  updateProduct,
} from '../controllers/sellerProduct.controller.js';
import { requireApprovedShop, requireRole } from '../middleware/auth.js';
import { uploadFiles } from '../middleware/upload.js';
import { validateBody } from '../middleware/validate.js';
import { createProductSchema, imageOrderSchema, MAX_IMAGES, updateProductSchema } from '../validators/product.schemas.js';

const router = Router();

router.use(requireRole('seller'), requireApprovedShop);

router.get('/', listMyProducts);
router.post('/', validateBody(createProductSchema), createProduct);
router.get('/:id', getMyProduct);
router.patch('/:id', validateBody(updateProductSchema), updateProduct);
router.delete('/:id', deleteProduct);
router.post('/:id/submit', submitProduct);
router.post('/:id/archive', archiveProduct);
router.post('/:id/images', uploadFiles([{ name: 'images', maxCount: MAX_IMAGES }]), addImages);
router.put('/:id/images/order', validateBody(imageOrderSchema), reorderImages);
router.delete('/:id/images/:imageId', removeImage);

export default router;
