import { ListingReport, Product, Shop } from '../models/index.js';
import { HttpError } from '../utils/HttpError.js';
import { logAdminAction } from './adminLog.js';
import { suspendShop } from './moderation.js';

// Listing reports (decision 9.6): signed-in users report a product; admins
// dismiss the reports or take action. Nothing is hidden automatically.
const DAY_MS = 24 * 60 * 60 * 1000;
export const REPORTS_PER_DAY = 10;
const OPEN = ['open', 'reviewing'];

export async function reportListing(productId, user, { reason, details }, now = new Date()) {
  const product = await Product.findOne({ _id: productId, status: 'approved' }).populate('shop', 'owner status');
  if (!product || product.shop?.status !== 'approved') throw new HttpError(404, 'We couldn’t find that product.');
  if (String(product.shop.owner) === String(user._id)) throw new HttpError(409, 'You can’t report your own listing.');
  if (await ListingReport.exists({ product: product._id, reporter: user._id, status: { $in: OPEN } })) {
    throw new HttpError(409, 'You’ve already reported this listing. TICSTO is reviewing it.');
  }
  const today = await ListingReport.countDocuments({ reporter: user._id, createdAt: { $gt: new Date(now.getTime() - DAY_MS) } });
  if (today >= REPORTS_PER_DAY) throw new HttpError(429, `You can report up to ${REPORTS_PER_DAY} listings a day. Please try again tomorrow.`);
  return ListingReport.create({ product: product._id, shop: product.shop._id, reporter: user._id, reason, details });
}

// Products with open reports, most-reported first, then oldest first.
export async function reportQueue() {
  const groups = await ListingReport.aggregate([
    { $match: { status: { $in: OPEN } } },
    { $group: { _id: '$product', count: { $sum: 1 }, first: { $min: '$createdAt' }, reasons: { $push: '$reason' } } },
    { $sort: { count: -1, first: 1 } },
    { $limit: 200 },
  ]);
  const products = await Product.find({ _id: { $in: groups.map((g) => g._id) } }, { title: 1, status: 1, shop: 1 }).populate('shop', 'name status');
  const byId = new Map(products.map((p) => [String(p._id), p]));
  return groups.map((g) => {
    const p = byId.get(String(g._id));
    const reasons = {};
    for (const r of g.reasons) reasons[r] = (reasons[r] ?? 0) + 1;
    return {
      product: p ? { id: p.id, title: p.title, status: p.status } : { id: String(g._id), title: 'Deleted product', status: null },
      shop: p?.shop ? { id: p.shop.id, name: p.shop.name, status: p.shop.status } : null,
      count: g.count,
      firstReportedAt: g.first,
      reasons,
    };
  });
}

async function closeReports(productId, admin, status, note) {
  const res = await ListingReport.updateMany({ product: productId, status: { $in: OPEN } }, { status, reviewedBy: admin._id ?? admin, reviewedAt: new Date(), adminNote: note });
  if (!res.modifiedCount) throw new HttpError(409, 'There are no open reports for this product.');
  return res.modifiedCount;
}

export async function dismissReports(productId, admin, reason) {
  const count = await closeReports(productId, admin, 'dismissed', reason);
  await logAdminAction(admin, 'report_dismissed', 'product', productId, { reason, details: { reports: count } });
  return count;
}

// Sends the product back to the seller for changes (rejected, with the reason
// they see) and, optionally, suspends the shop.
export async function actOnReports(productId, admin, { reason, suspend = false }) {
  if (!(await ListingReport.exists({ product: productId, status: { $in: OPEN } }))) throw new HttpError(409, 'There are no open reports for this product.');
  const product = await Product.findByIdAndUpdate(
    productId,
    { status: 'rejected', rejectionReason: reason, reviewedBy: admin._id ?? admin, reviewedAt: new Date() },
    { returnDocument: 'after' }
  );
  if (!product) throw new HttpError(404, 'Product not found.');
  const count = await closeReports(productId, admin, 'action_taken', reason);
  await logAdminAction(admin, 'report_actioned', 'product', product._id, { reason, details: { reports: count, shopSuspended: Boolean(suspend) } });
  await logAdminAction(admin, 'product_rejected', 'product', product._id, { reason });
  if (suspend && (await Shop.exists({ _id: product.shop, status: 'approved' }))) await suspendShop(product.shop, admin, `After listing reports: ${reason}`);
  return product;
}
