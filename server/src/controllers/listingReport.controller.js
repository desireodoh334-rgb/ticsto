import mongoose from 'mongoose';
import { ListingReport } from '../models/index.js';
import { actOnReports, dismissReports, reportListing, reportQueue } from '../services/listingReports.js';
import { HttpError } from '../utils/HttpError.js';

const validId = (id, what) => {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, `${what} not found.`);
  return id;
};

// The reporter only hears that it will be reviewed (decision 9.6).
export async function report(req, res) {
  await reportListing(validId(req.params.id, 'Product'), req.user, req.body);
  res.status(201).json({ message: 'Thanks, we’ll review it.' });
}

export async function queue(_req, res) {
  res.json({ products: await reportQueue() });
}

export async function productReports(req, res) {
  const rows = await ListingReport.find({ product: validId(req.params.productId, 'Product') }).sort({ createdAt: -1 }).limit(200).populate('reporter', 'name email');
  res.json({
    reports: rows.map((r) => ({ id: r.id, reason: r.reason, details: r.details ?? '', status: r.status, createdAt: r.createdAt, adminNote: r.adminNote, reporter: r.reporter && { name: r.reporter.name, email: r.reporter.email } })),
  });
}

export async function dismiss(req, res) {
  const count = await dismissReports(validId(req.params.productId, 'Product'), req.user, req.body.reason);
  res.json({ closed: count });
}

export async function act(req, res) {
  const product = await actOnReports(validId(req.params.productId, 'Product'), req.user, { reason: req.body.reason, suspend: req.body.suspendShop === true });
  res.json({ product: { id: product.id, status: product.status } });
}
