import { formatDate, formatMoney, formatUsd } from '../../utils/money.js';

// Text for one order in Admin > Orders. Every field may be missing (orders
// from before a field existed, unpaid orders), so each has a placeholder.

export const NO_PAYMENT = 'No payment yet';

const ESCROW_LABELS = {
  pending: NO_PAYMENT,
  held: 'Held',
  frozen: 'Frozen (dispute)',
  released: 'Released',
  refunded: 'Refunded',
};

// What the buyer was (or will be) charged: ₦ when known, else US$, else "—".
export function totalText(o) {
  const c = o?.charge;
  if (c && c.currency !== 'USD') {
    const text = formatMoney(c.totalMinor, c.currency);
    if (text !== '—') return text;
  }
  return formatUsd(o?.totalCents);
}

export const isPaid = (o) => o?.paid === true || o?.payment?.status === 'successful';

export function escrowText(o) {
  const e = o?.escrow ?? {};
  if (!isPaid(o) && (!e.status || e.status === 'pending')) return NO_PAYMENT;
  const label = ESCROW_LABELS[e.status] ?? e.status ?? '—';
  if (e.status === 'held' && e.autoReleaseAt) return `${label}, releases ${formatDate(e.autoReleaseAt)}`;
  if (e.status === 'released') {
    const why = e.releaseReason === 'buyer_confirmed' ? ' (buyer confirmed)' : e.releaseReason === 'auto' ? ' (automatic)' : '';
    return `${label} ${formatDate(e.releasedAt)}${why}`.trim();
  }
  return label;
}

export const personText = (p, fallback) => ({ name: p?.name || fallback, email: p?.email || '' });

export function flagText(f) {
  const kind = f?.type === 'payment_mismatch' ? 'Payment mismatch' : 'Refund needed';
  return f?.reason ? `${kind}: ${f.reason}` : kind;
}

export const flagsOf = (o) => (Array.isArray(o?.flags) ? o.flags : []);
