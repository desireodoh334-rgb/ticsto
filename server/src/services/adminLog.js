import { AdminAction } from '../models/index.js';

// Writes one admin decision to the action log.
export function logAdminAction(admin, action, targetType, targetId, { reason, details } = {}) {
  return AdminAction.create({ admin: admin?._id ?? admin, action, targetType, targetId, reason, details });
}

export async function adminActionsFor(targetType, targetId, limit = 50) {
  const rows = await AdminAction.find({ targetType, targetId }).sort({ createdAt: -1 }).limit(limit).populate('admin', 'name email');
  return rows.map(adminActionView);
}

export function adminActionView(a) {
  return {
    id: a.id,
    action: a.action,
    targetType: a.targetType,
    targetId: a.targetId,
    reason: a.reason,
    details: a.details,
    admin: a.admin?.name ? { name: a.admin.name, email: a.admin.email } : null,
    at: a.createdAt,
  };
}
