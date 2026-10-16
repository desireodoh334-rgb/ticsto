import mongoose from 'mongoose';
import { Category, Product, Shop } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';

export const PAGE_SIZE = 24;

// What buyers see. Image store ids, review notes and stock-keeping data stay private.
export function publicProduct(p) {
  return {
    id: p.id,
    title: p.title,
    slug: p.slug,
    description: p.description ?? '',
    images: p.images.map((img) => ({ url: img.url, alt: p.title })),
    priceUsdCents: p.priceUsdCents,
    stock: p.stock,
    category: p.category?.name ? { name: p.category.name, slug: p.category.slug } : undefined,
    shop: p.shop?.name ? { name: p.shop.name, slug: p.shop.slug, country: p.shop.country, shippingFeeUsdCents: p.shop.shippingFeeUsdCents ?? null } : undefined,
    ratingAvg: p.ratingAvg,
    ratingCount: p.ratingCount,
  };
}

const SORTS = {
  newest: { reviewedAt: -1, _id: -1 },
  price_asc: { priceUsdCents: 1, _id: 1 },
  price_desc: { priceUsdCents: -1, _id: -1 },
};

// Only approved products from approved shops are visible.
async function visibleShopIds(shopSlug) {
  const filter = { status: 'approved', ...(shopSlug && { slug: shopSlug.toLowerCase() }) };
  return Shop.distinct('_id', filter);
}

export async function searchProducts(req, res) {
  const { q, category, shop, minPrice, maxPrice, sort, page = 1 } = req.filters;
  const filter = { status: 'approved', shop: { $in: await visibleShopIds(shop) } };

  if (category) {
    const cat = await Category.findOne({ slug: category, isActive: true });
    if (!cat) return res.json({ products: [], total: 0, page, pageSize: PAGE_SIZE });
    filter.category = cat._id;
  }
  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.priceUsdCents = { ...(minPrice !== undefined && { $gte: minPrice }), ...(maxPrice !== undefined && { $lte: maxPrice }) };
  }

  let sortBy = SORTS[sort] ?? SORTS.newest;
  let projection;
  if (q) {
    filter.$text = { $search: q };
    if (!sort || sort === 'relevance') {
      projection = { score: { $meta: 'textScore' } };
      sortBy = { score: { $meta: 'textScore' }, _id: 1 };
    }
  }

  const [products, total] = await Promise.all([
    Product.find(filter, projection)
      .sort(sortBy)
      .skip((page - 1) * PAGE_SIZE)
      .limit(PAGE_SIZE)
      .populate('category', 'name slug')
      .populate('shop', 'name slug country'),
    Product.countDocuments(filter),
  ]);
  res.json({ products: products.map(publicProduct), total, page, pageSize: PAGE_SIZE });
}

export async function getProduct(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'We couldn’t find that product.');
  const product = await Product.findOne({ _id: req.params.id, status: 'approved' })
    .populate('category', 'name slug')
    .populate('shop', 'name slug country status shippingFeeUsdCents');
  if (!product || product.shop?.status !== 'approved') throw new HttpError(404, 'We couldn’t find that product.');
  res.json({ product: publicProduct(product) });
}

export async function listCategories(_req, res) {
  const categories = await Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 });
  res.json({ categories: categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug })) });
}
