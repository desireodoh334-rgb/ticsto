import mongoose from 'mongoose';
import { business } from '../config/business.js';
import { PRODUCT_STATUSES } from '../models/Product.js';
import { ORDER_FLAG_TYPES } from '../models/Order.js';
import { Category, Order, Product } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';

function productId(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Product not found.');
  return req.params.id;
}

function adminView(p) {
  return {
    id: p.id,
    title: p.title,
    description: p.description ?? '',
    images: p.images.map((img) => ({ url: img.url, alt: p.title })),
    priceUsdCents: p.priceUsdCents,
    stock: p.stock,
    sku: p.sku ?? '',
    status: p.status,
    category: p.category && { name: p.category.name, slug: p.category.slug },
    shop: p.shop && { id: p.shop.id, name: p.shop.name, slug: p.shop.slug, status: p.shop.status },
    submittedAt: p.submittedAt,
    reviewedAt: p.reviewedAt,
    rejectionReason: p.rejectionReason,
  };
}

export async function listProducts(req, res) {
  const status = PRODUCT_STATUSES.includes(req.query.status) ? req.query.status : 'pending';
  const products = await Product.find({ status })
    .sort(status === 'pending' ? { submittedAt: 1 } : { updatedAt: -1 })
    .limit(200)
    .populate('category', 'name slug')
    .populate('shop', 'name slug status');
  res.json({ status, products: products.map(adminView) });
}

export async function getProductForReview(req, res) {
  const product = await Product.findById(productId(req)).populate('category', 'name slug').populate('shop', 'name slug status');
  if (!product) throw new HttpError(404, 'Product not found.');
  res.json({ product: adminView(product) });
}

export async function approveProduct(req, res) {
  const product = await Product.findOne({ _id: productId(req), status: 'pending' }).populate('shop', 'status');
  if (!product) throw new HttpError(409, 'Only products waiting for review can be approved.');
  if (product.shop?.status !== 'approved') throw new HttpError(409, 'This shop isn’t approved, so its products can’t go live.');
  const updated = await Product.findOneAndUpdate(
    { _id: product._id, status: 'pending' },
    { status: 'approved', reviewedBy: req.user.id, reviewedAt: new Date(), $unset: { rejectionReason: 1 } },
    { returnDocument: 'after' }
  );
  if (!updated) throw new HttpError(409, 'Only products waiting for review can be approved.');
  res.json({ product: { id: updated.id, status: updated.status } });
}

export async function rejectProduct(req, res) {
  const updated = await Product.findOneAndUpdate(
    { _id: productId(req), status: 'pending' },
    { status: 'rejected', rejectionReason: req.body.reason, reviewedBy: req.user.id, reviewedAt: new Date() },
    { returnDocument: 'after' }
  );
  if (!updated) throw new HttpError(409, 'Only products waiting for review can be rejected.');
  res.json({ product: { id: updated.id, status: updated.status, rejectionReason: updated.rejectionReason } });
}

export async function listAllCategories(_req, res) {
  const categories = await Category.find().sort({ sortOrder: 1, name: 1 });
  res.json({
    defaultCommissionRate: business.commissionRate,
    categories: categories.map((c) => ({ id: c.id, name: c.name, slug: c.slug, commissionRate: c.commissionRate, isActive: c.isActive })),
  });
}

// commissionRate: a number 0–1 to override, or null to use the default.
export async function updateCategory(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Category not found.');
  const category = await Category.findByIdAndUpdate(req.params.id, req.body, { returnDocument: 'after', runValidators: true });
  if (!category) throw new HttpError(404, 'Category not found.');
  res.json({ category: { id: category.id, name: category.name, slug: category.slug, commissionRate: category.commissionRate, isActive: category.isActive } });
}

// Orders an admin must act on: paid after the stock sold out, or a payment
// that didn't match the order (wrong amount or currency).
export async function listFlaggedOrders(_req, res) {
  const orders = await Order.find({ flags: { $elemMatch: { type: { $in: ORDER_FLAG_TYPES }, resolvedAt: null } } })
    .sort({ updatedAt: -1 })
    .limit(200)
    .populate('buyer', 'name email')
    .populate('shop', 'name slug');
  res.json({
    orders: orders.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      totalCents: o.amounts.totalCents,
      charge: o.charge && { currency: o.charge.currency, totalMinor: o.charge.totalMinor, testRate: o.charge.fxSource === 'test_fallback' },
      buyer: o.buyer && { name: o.buyer.name, email: o.buyer.email },
      shop: o.shop && { name: o.shop.name, slug: o.shop.slug },
      flags: o.flags.filter((f) => !f.resolvedAt).map((f) => ({ type: f.type, reason: f.reason, at: f.at })),
      createdAt: o.createdAt,
    })),
  });
}
