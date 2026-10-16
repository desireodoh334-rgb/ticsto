import { Router } from 'express';
import { getProduct, listCategories, searchProducts } from '../controllers/product.controller.js';
import { listQuerySchema } from '../validators/product.schemas.js';

const router = Router();

router.get('/categories', listCategories);
router.get('/', (req, _res, next) => {
  req.filters = listQuerySchema.parse(req.query); // invalid values fall back to defaults
  next();
}, searchProducts);
router.get('/:id', getProduct);

export default router;
