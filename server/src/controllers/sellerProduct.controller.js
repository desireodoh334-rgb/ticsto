import mongoose from 'mongoose';
import { Category, Product } from '../models/index.js';
import { detectFileType } from '../utils/fileType.js';
import { HttpError } from '../utils/HttpError.js';
import { slugify } from '../utils/slugify.js';
import { MAX_IMAGES } from '../validators/product.schemas.js';

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

// Changing these on an approved product sends it back for review (decision 4.2).
// Price and stock changes don't.
const REVIEWED_FIELDS = ['title', 'description', 'category'];

export function sellerView(p) {
  return {
    id: p.id,
    title: p.title,
    slug: p.slug,
    description: p.description ?? '',
    category: p.category?._id ? { id: p.category.id, name: p.category.name } : { id: String(p.category) },
    priceUsdCents: p.priceUsdCents,
    stock: p.stock,
    sku: p.sku ?? '',
    images: p.images.map((img) => ({ id: img.publicId, url: img.url, alt: img.alt ?? '' })),
    status: p.status,
    rejectionReason: p.status === 'rejected' ? p.rejectionReason : undefined,
    submittedAt: p.submittedAt,
    reviewedAt: p.reviewedAt,
    updatedAt: p.updatedAt,
  };
}

async function findOwnProduct(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new HttpError(404, 'Product not found.');
  const product = await Product.findOne({ _id: req.params.id, shop: req.shop.id });
  if (!product) throw new HttpError(404, 'Product not found.');
  return product;
}

async function assertActiveCategory(id) {
  if (!(await Category.exists({ _id: id, isActive: true }))) {
    throw new HttpError(400, 'Please check the highlighted fields.', { category: 'Choose a category.' });
  }
}

async function uniqueSlug(shopId, title, excludeId) {
  const base = slugify(title) || 'product';
  for (let i = 0; i < 100; i++) {
    const slug = i === 0 ? base : `${base}-${i + 1}`;
    if (!(await Product.exists({ shop: shopId, slug, _id: { $ne: excludeId } }))) return slug;
  }
  return `${base}-${Date.now()}`;
}

// An approved product whose reviewed content changed goes back to the queue.
function sendBackForReview(product) {
  if (product.status === 'approved') {
    product.status = 'pending';
    product.submittedAt = new Date();
  }
}

export async function listMyProducts(req, res) {
  const products = await Product.find({ shop: req.shop.id }).sort({ updatedAt: -1 }).populate('category', 'name');
  res.json({ products: products.map(sellerView) });
}

export async function getMyProduct(req, res) {
  const product = await findOwnProduct(req);
  await product.populate('category', 'name');
  res.json({ product: sellerView(product) });
}

export async function createProduct(req, res) {
  const { title, description, category, price, stock, sku } = req.body;
  await assertActiveCategory(category);
  const product = await Product.create({
    shop: req.shop.id,
    title,
    slug: await uniqueSlug(req.shop.id, title),
    description: description || undefined,
    category,
    priceUsdCents: price,
    stock,
    sku: sku || undefined,
    status: 'draft',
  });
  await product.populate('category', 'name');
  res.status(201).json({ product: sellerView(product) });
}

export async function updateProduct(req, res) {
  const product = await findOwnProduct(req);
  if (product.status === 'archived') throw new HttpError(409, 'Restore this product before editing it.');
  const data = req.body;
  if (data.category) await assertActiveCategory(data.category);

  const changed = (field, value) => value !== undefined && String(product[field] ?? '') !== String(value);
  const contentChanged = REVIEWED_FIELDS.some((f) => changed(f, data[f]));

  if (data.title !== undefined && changed('title', data.title)) {
    product.title = data.title;
    product.slug = await uniqueSlug(req.shop.id, data.title, product._id);
  }
  if (data.description !== undefined) product.description = data.description || undefined;
  if (data.category !== undefined) product.category = data.category;
  if (data.price !== undefined) product.priceUsdCents = data.price;
  if (data.stock !== undefined) product.stock = data.stock;
  if (data.sku !== undefined) product.sku = data.sku || undefined;
  if (contentChanged) sendBackForReview(product);

  await product.save();
  await product.populate('category', 'name');
  res.json({ product: sellerView(product), sentForReview: contentChanged && product.status === 'pending' });
}

export async function submitProduct(req, res) {
  const product = await findOwnProduct(req);
  if (!['draft', 'rejected', 'archived'].includes(product.status)) {
    throw new HttpError(409, product.status === 'pending' ? 'This product is already waiting for review.' : 'This product is already live.');
  }
  if (product.images.length === 0) throw new HttpError(400, 'Add at least one photo before sending the product for review.');
  product.status = 'pending';
  product.submittedAt = new Date();
  product.rejectionReason = undefined;
  await product.save();
  await product.populate('category', 'name');
  res.json({ product: sellerView(product) });
}

// Hides a product from buyers. Sending it for review again brings it back.
export async function archiveProduct(req, res) {
  const product = await findOwnProduct(req);
  product.status = 'archived';
  await product.save();
  await product.populate('category', 'name');
  res.json({ product: sellerView(product) });
}

// Only drafts can be deleted; anything a buyer may have seen is archived instead.
export async function deleteProduct(req, res) {
  const product = await findOwnProduct(req);
  if (product.status !== 'draft') throw new HttpError(409, 'Only drafts can be deleted. Archive this product instead.');
  await product.deleteOne();
  await Promise.allSettled(product.images.map((img) => req.app.locals.imageStore.remove(img.publicId)));
  res.status(204).end();
}

export async function addImages(req, res) {
  const product = await findOwnProduct(req);
  if (product.status === 'archived') throw new HttpError(409, 'Restore this product before editing it.');
  const files = req.files?.images ?? [];
  if (files.length === 0) throw new HttpError(400, 'Choose at least one photo.', { images: 'Choose at least one photo.' });
  if (product.images.length + files.length > MAX_IMAGES) {
    throw new HttpError(400, `A product can have up to ${MAX_IMAGES} photos.`, { images: `A product can have up to ${MAX_IMAGES} photos.` });
  }
  const types = files.map((f) => detectFileType(f.buffer));
  const badIndex = types.findIndex((t) => !t || !IMAGE_TYPES.includes(t.mime));
  if (badIndex !== -1) {
    const msg = `“${files[badIndex].originalname}” isn’t a JPEG, PNG or WebP photo.`;
    throw new HttpError(400, msg, { images: msg });
  }

  const store = req.app.locals.imageStore;
  const uploaded = [];
  try {
    for (const [i, file] of files.entries()) uploaded.push(await store.upload(file.buffer, { mimeType: types[i].mime }));
  } catch (err) {
    await Promise.allSettled(uploaded.map((u) => store.remove(u.publicId)));
    throw err;
  }

  for (const u of uploaded) product.images.push({ url: u.url, publicId: u.publicId, alt: product.title });
  sendBackForReview(product);
  await product.save();
  await product.populate('category', 'name');
  res.json({ product: sellerView(product) });
}

export async function removeImage(req, res) {
  const product = await findOwnProduct(req);
  const image = product.images.find((img) => img.publicId === req.params.imageId);
  if (!image) throw new HttpError(404, 'Photo not found.');
  product.images = product.images.filter((img) => img !== image);
  sendBackForReview(product);
  await product.save();
  await req.app.locals.imageStore.remove(image.publicId).catch((err) => console.error(`[images] Could not delete ${image.publicId}: ${err.message}`));
  await product.populate('category', 'name');
  res.json({ product: sellerView(product) });
}

// The first photo is the main one buyers see.
export async function reorderImages(req, res) {
  const product = await findOwnProduct(req);
  const current = product.images.map((img) => img.publicId);
  const { order } = req.body;
  if (order.length !== current.length || !current.every((id) => order.includes(id))) {
    throw new HttpError(400, 'The photo list is out of date. Please reload the page.');
  }
  product.images = order.map((id) => product.images.find((img) => img.publicId === id));
  if (current.join() !== order.join()) sendBackForReview(product);
  await product.save();
  await product.populate('category', 'name');
  res.json({ product: sellerView(product) });
}
