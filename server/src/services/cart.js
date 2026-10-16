import mongoose from 'mongoose';
import { business } from '../config/business.js';
import { Product } from '../models/index.js';
import { commissionRateFor } from './pricing.js';

export const MAX_LINES = 50;
export const MAX_QTY = 99;

// Merges duplicate products and drops anything that isn't a valid id.
export function normaliseItems(items) {
  const qtyById = new Map();
  for (const { productId, qty } of items) {
    if (!mongoose.isValidObjectId(productId)) continue;
    qtyById.set(String(productId), Math.min(MAX_QTY, (qtyById.get(String(productId)) ?? 0) + qty));
  }
  return [...qtyById].map(([productId, qty]) => ({ productId, qty }));
}

// Prices a cart from the database (never from the browser) and lists every
// reason it can't be checked out yet. Lines are grouped by shop, because each
// shop becomes its own order. `country` is the delivery country, if known.
export async function quoteCart(rawItems, { buyerId, country, allowCrossBorder = business.allowCrossBorder } = {}) {
  const items = normaliseItems(rawItems);
  const products = await Product.find({ _id: { $in: items.map((i) => i.productId) } })
    .populate('shop', 'name slug country status owner shippingFeeUsdCents commissionRateOverride')
    .populate('category', 'commissionRate');
  const byId = new Map(products.map((p) => [p.id, p]));

  const groups = new Map();
  const unavailable = [];

  for (const { productId, qty } of items) {
    const p = byId.get(productId);
    if (!p || p.status !== 'approved' || p.shop?.status !== 'approved') {
      unavailable.push({ productId, message: 'This item is no longer available.' });
      continue;
    }
    const shopId = p.shop.id;
    if (!groups.has(shopId)) {
      groups.set(shopId, { shopDoc: p.shop, lines: [] });
    }
    const problems = [];
    if (p.stock === 0) problems.push('Out of stock.');
    else if (qty > p.stock) problems.push(`Only ${p.stock} left. Lower the quantity to continue.`);
    if (buyerId && String(p.shop.owner) === String(buyerId)) problems.push('You can’t buy from your own shop.');
    groups.get(shopId).lines.push({
      productId,
      title: p.title,
      slug: p.slug,
      image: p.images[0]?.url ?? null,
      unitPriceUsdCents: p.priceUsdCents,
      qty,
      stock: p.stock,
      lineTotalCents: p.priceUsdCents * qty,
      commissionRate: commissionRateFor(p.shop, p.category),
      problems,
    });
  }

  const shops = [...groups.values()].map(({ shopDoc, lines }) => {
    const problems = [];
    if (shopDoc.shippingFeeUsdCents == null) problems.push('This shop hasn’t set its shipping fee yet, so it can’t take orders.');
    if (country && !allowCrossBorder && country !== shopDoc.country) {
      problems.push('This shop only delivers within its own country. Change the delivery address or remove these items.');
    }
    const subtotalCents = lines.reduce((sum, l) => sum + l.lineTotalCents, 0);
    return {
      shopId: shopDoc.id,
      shop: { name: shopDoc.name, slug: shopDoc.slug, country: shopDoc.country },
      lines,
      subtotalCents,
      shippingCents: shopDoc.shippingFeeUsdCents ?? 0,
      problems,
    };
  });

  const itemsCents = shops.reduce((sum, s) => sum + s.subtotalCents, 0);
  const shippingCents = shops.reduce((sum, s) => sum + s.shippingCents, 0);
  const ready = shops.length > 0 && unavailable.length === 0 && shops.every((s) => s.problems.length === 0 && s.lines.every((l) => l.problems.length === 0));

  return { shops, unavailable, itemsCents, shippingCents, totalCents: itemsCents + shippingCents, canCheckout: ready, crossBorder: allowCrossBorder };
}

// The quote without internal fields, for the browser.
export function publicQuote(quote) {
  return {
    ...quote,
    shops: quote.shops.map(({ shopId: _id, lines, ...s }) => ({ ...s, lines: lines.map(({ commissionRate: _rate, ...l }) => l) })),
  };
}
