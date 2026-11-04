import mongoose from 'mongoose';
import { AdminAction, Order, Shop, User } from '../models/index.js';
import { ADMIN_ACTIONS, ADMIN_TARGETS } from '../models/AdminAction.js';
import { adminActionsFor, adminActionView } from '../services/adminLog.js';
import { banUser, reinstateShop, suspendShop, unbanUser } from '../services/moderation.js';
import { HttpError } from '../utils/HttpError.js';

const validId = (id, what) => {
  if (!mongoose.isValidObjectId(id)) throw new HttpError(404, `${what} not found.`);
  return id;
};
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function userView(u, shop) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    country: u.country,
    createdAt: u.createdAt,
    banned: !u.isActive,
    bannedAt: u.bannedAt,
    banReason: u.banReason,
    shop: shop ? { id: shop.id, name: shop.name, status: shop.status } : null,
  };
}

// Accounts, newest first; q matches name or email.
export async function listUsers(req, res) {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
  const filter = {};
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ email: re }, { name: re }];
  }
  if (req.query.banned === '1') filter.isActive = false;
  const users = await User.find(filter).sort({ createdAt: -1 }).limit(100);
  const shops = await Shop.find({ owner: { $in: users.map((u) => u._id) } }, { owner: 1, name: 1, status: 1 });
  const byOwner = new Map(shops.map((s) => [String(s.owner), s]));
  res.json({ users: users.map((u) => userView(u, byOwner.get(String(u._id)))) });
}

export async function getUser(req, res) {
  const user = await User.findById(validId(req.params.id, 'Account'));
  if (!user) throw new HttpError(404, 'Account not found.');
  const [shop, orderCount, actions] = await Promise.all([
    Shop.findOne({ owner: user._id }, { name: 1, status: 1 }),
    Order.countDocuments({ buyer: user._id }),
    adminActionsFor('user', user._id),
  ]);
  res.json({ user: { ...userView(user, shop), orderCount }, actions });
}

export async function ban(req, res) {
  const user = await banUser(validId(req.params.id, 'Account'), req.user, req.body.reason);
  res.json({ user: userView(user, await Shop.findOne({ owner: user._id }, { name: 1, status: 1 })) });
}

export async function unban(req, res) {
  const user = await unbanUser(validId(req.params.id, 'Account'), req.user, req.body.reason);
  res.json({ user: userView(user, await Shop.findOne({ owner: user._id }, { name: 1, status: 1 })) });
}

export async function suspend(req, res) {
  const shop = await suspendShop(validId(req.params.id, 'Shop'), req.user, req.body.reason);
  res.json({ shop: { id: shop.id, status: shop.status } });
}

export async function reinstate(req, res) {
  const shop = await reinstateShop(validId(req.params.id, 'Shop'), req.user, req.body.reason);
  res.json({ shop: { id: shop.id, status: shop.status } });
}

// The action log, newest first. Optional filters: action, targetType, targetId.
export async function listActions(req, res) {
  const filter = {};
  if (ADMIN_ACTIONS.includes(req.query.action)) filter.action = req.query.action;
  if (ADMIN_TARGETS.includes(req.query.targetType)) filter.targetType = req.query.targetType;
  if (mongoose.isValidObjectId(req.query.targetId)) filter.targetId = req.query.targetId;
  const rows = await AdminAction.find(filter).sort({ createdAt: -1 }).limit(200).populate('admin', 'name email');
  res.json({ actions: rows.map(adminActionView) });
}
