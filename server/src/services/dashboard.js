import { Dispute, LedgerEntry, ListingReport, Order, PayoutRun, Product, Shop, User } from '../models/index.js';
import { ACCOUNTS_TO_REVIEW } from './payoutAccount.js';
import { lastEscrowCheck } from '../jobs/reconciliation.js';

// The admin dashboard (step 10). Everything is computed from existing data
// with aggregation pipelines; nothing is stored. Money is in NGN minor units
// (kobo), as charged and recorded in the ledger.
const DAY_MS = 24 * 60 * 60 * 1000;
const LAGOS_OFFSET_MS = 60 * 60 * 1000; // Africa/Lagos is UTC+1 all year
const TZ = 'Africa/Lagos';
const CURRENCY = 'NGN';
export const RANGES = { today: 1, '7d': 7, '30d': 30 };

const startOfLagosDay = (t) => Math.floor((t + LAGOS_OFFSET_MS) / DAY_MS) * DAY_MS - LAGOS_OFFSET_MS;
const lagosDay = (t) => new Date(t + LAGOS_OFFSET_MS).toISOString().slice(0, 10);

// The range: whole Lagos days ending today (up to now). The previous period is
// the same days shifted back, cut at the same time of day.
export function rangeWindow(range, now = new Date()) {
  const days = RANGES[range] ?? RANGES['7d'];
  const end = now.getTime();
  const start = startOfLagosDay(end) - (days - 1) * DAY_MS;
  return { days, start: new Date(start), end: new Date(end), prevStart: new Date(start - days * DAY_MS), prevEnd: new Date(end - days * DAY_MS) };
}

// % change from the previous period, 1 decimal. null = nothing to compare with.
export function changePct(current, previous) {
  if (!previous) return current ? null : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

const sumIf = (cond) => ({ $sum: { $cond: [cond, '$charge.totalMinor', 0] } });
const inWindow = (field, from, to) => ({ $and: [{ $gte: [field, from] }, { $lt: [field, to] }] });

async function salesFigures(w) {
  const [r] = await Order.aggregate([
    { $match: { 'payment.status': 'successful', 'charge.currency': CURRENCY, 'payment.paidAt': { $gte: w.prevStart, $lt: w.end } } },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              current: sumIf(inWindow('$payment.paidAt', w.start, w.end)),
              previous: sumIf(inWindow('$payment.paidAt', w.prevStart, w.prevEnd)),
            },
          },
        ],
        daily: [
          { $match: { 'payment.paidAt': { $gte: w.start } } },
          { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$payment.paidAt', timezone: TZ } }, totalMinor: { $sum: '$charge.totalMinor' }, orders: { $sum: 1 } } },
        ],
        topShops: [
          { $match: { 'payment.paidAt': { $gte: w.start } } },
          { $group: { _id: '$shop', totalMinor: { $sum: '$charge.totalMinor' }, orders: { $sum: 1 } } },
          { $sort: { totalMinor: -1, _id: 1 } },
          { $limit: 5 },
          { $lookup: { from: 'shops', localField: '_id', foreignField: '_id', as: 'shop', pipeline: [{ $project: { name: 1, slug: 1 } }] } },
          { $project: { totalMinor: 1, orders: 1, shop: { $first: '$shop' } } },
        ],
      },
    },
  ]);
  return { totals: r?.totals[0] ?? { current: 0, previous: 0 }, daily: r?.daily ?? [], topShops: r?.topShops ?? [] };
}

// Ledger: commission earned and money paid to sellers (credits − debits in
// each period). Its escrow balance is only used to check the order-based
// figure below (they should be equal).
async function ledgerFigures(w) {
  const net = { $cond: [{ $eq: ['$direction', 'credit'] }, '$amountMinor', { $multiply: ['$amountMinor', -1] }] };
  const sumNet = (account, cond) => ({ $sum: { $cond: [{ $and: [{ $eq: ['$account', account] }, cond] }, net, 0] } });
  const [r] = await LedgerEntry.aggregate([
    { $match: { currency: CURRENCY, account: { $in: ['platform_revenue', 'seller_paid', 'escrow'] } } },
    {
      $group: {
        _id: null,
        commission: sumNet('platform_revenue', inWindow('$createdAt', w.start, w.end)),
        commissionPrev: sumNet('platform_revenue', inWindow('$createdAt', w.prevStart, w.prevEnd)),
        paidOut: sumNet('seller_paid', inWindow('$createdAt', w.start, w.end)),
        paidOutPrev: sumNet('seller_paid', inWindow('$createdAt', w.prevStart, w.prevEnd)),
        escrowLedger: sumNet('escrow', true),
      },
    },
  ]);
  return r ?? { commission: 0, commissionPrev: 0, paidOut: 0, paidOutPrev: 0, escrowLedger: 0 };
}

// Escrow held = orders whose payment is in escrow: held (paid, not yet
// released) or frozen (on hold for an open dispute). Released and refunded
// orders don't count. At an earlier moment: orders whose escrow was held by
// then and hadn't left it yet (released, or refunded).
export const HELD_ESCROW = ['held', 'frozen'];
async function escrowFigures(w) {
  const refundedAt = {
    $first: {
      $map: {
        input: { $filter: { input: { $ifNull: ['$statusHistory', []] }, cond: { $in: ['$$this.status', ['refunded', 'partially_refunded']] } } },
        in: '$$this.at',
      },
    },
  };
  const [r] = await Order.aggregate([
    { $match: { 'charge.currency': CURRENCY, 'escrow.heldAt': { $exists: true } } },
    {
      $group: {
        _id: null,
        now: { $sum: { $cond: [{ $in: ['$escrow.status', HELD_ESCROW] }, '$charge.totalMinor', 0] } },
        previous: {
          $sum: {
            $let: {
              vars: { leftAt: { $ifNull: ['$escrow.releasedAt', refundedAt] } },
              in: {
                $cond: [
                  {
                    $and: [
                      { $lt: ['$escrow.heldAt', w.prevEnd] },
                      { $or: [{ $in: ['$escrow.status', HELD_ESCROW] }, { $gte: [{ $ifNull: ['$$leftAt', w.prevEnd] }, w.prevEnd] }] },
                    ],
                  },
                  '$charge.totalMinor',
                  0,
                ],
              },
            },
          },
        },
      },
    },
  ]);
  return r ?? { now: 0, previous: 0 };
}

const STATUS_GROUPS = {
  paid: ['paid'],
  shipped: ['shipped'],
  delivered: ['delivered'],
  completed: ['completed'],
  disputed: ['disputed'],
  cancelledRefunded: ['cancelled', 'refunded', 'partially_refunded'],
};

async function ordersByStatus(w) {
  const rows = await Order.aggregate([
    { $match: { createdAt: { $gte: w.start, $lt: w.end } } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const counts = Object.fromEntries(Object.keys(STATUS_GROUPS).map((k) => [k, 0]));
  for (const row of rows) {
    const group = Object.entries(STATUS_GROUPS).find(([, statuses]) => statuses.includes(row._id))?.[0];
    if (group) counts[group] += row.count;
  }
  return counts;
}

async function needsYou() {
  const [shops, products, disputes, reports, payoutAccounts, payoutRuns] = await Promise.all([
    Shop.countDocuments({ status: 'pending' }),
    Product.countDocuments({ status: 'pending' }),
    Dispute.countDocuments({ isOpen: true }),
    ListingReport.countDocuments({ status: { $in: ['open', 'reviewing'] } }),
    Shop.countDocuments(ACCOUNTS_TO_REVIEW),
    PayoutRun.countDocuments({ status: 'awaiting_approval' }),
  ]);
  return { shops, products, disputes, reports, payoutAccounts, payoutRuns };
}

const figure = (valueMinor, previousMinor) => ({ valueMinor, previousMinor, changePct: changePct(valueMinor, previousMinor) });

export async function adminDashboard(range, now = new Date()) {
  const w = rangeWindow(range, now);
  const [sales, ledger, escrow, byStatus, newBuyers, newSellers, todo] = await Promise.all([
    salesFigures(w),
    ledgerFigures(w),
    escrowFigures(w),
    ordersByStatus(w),
    User.countDocuments({ createdAt: { $gte: w.start, $lt: w.end }, role: { $ne: 'admin' } }),
    Shop.countDocuments({ reviewedAt: { $gte: w.start, $lt: w.end }, status: { $in: ['approved', 'suspended'] } }),
    needsYou(),
  ]);

  // One point per Lagos day in the range, with zero for days without sales.
  const byDay = new Map(sales.daily.map((d) => [d._id, d]));
  const salesByDay = Array.from({ length: w.days }, (_, i) => {
    const date = lagosDay(w.start.getTime() + i * DAY_MS);
    return { date, totalMinor: byDay.get(date)?.totalMinor ?? 0, orders: byDay.get(date)?.orders ?? 0 };
  });

  return {
    range: Object.keys(RANGES).includes(range) ? range : '7d',
    currency: CURRENCY,
    period: { from: w.start, to: w.end },
    previousPeriod: { from: w.prevStart, to: w.prevEnd },
    money: {
      sales: figure(sales.totals.current, sales.totals.previous),
      commission: figure(ledger.commission, ledger.commissionPrev),
      escrow: figure(escrow.now, escrow.previous),
      paidOut: figure(ledger.paidOut, ledger.paidOutPrev),
    },
    orders: { byStatus, total: Object.values(byStatus).reduce((n, c) => n + c, 0) },
    people: { newBuyers, newSellers },
    salesByDay,
    topShops: sales.topShops.map((s) => ({ id: String(s._id), name: s.shop?.name ?? 'Unknown shop', slug: s.shop?.slug, totalMinor: s.totalMinor, orders: s.orders })),
    needsYou: todo,
    // The ledger's escrow balance should equal the order-based figure. A
    // difference means an escrow movement is missing from the ledger: run
    // `npm run check:escrow` in server/ to see which orders.
    // The daily reconciliation also counts orders that don't match one by one.
    checks: {
      escrowLedgerMinor: ledger.escrowLedger,
      escrowDifferenceMinor: ledger.escrowLedger - escrow.now,
      escrowMismatchedOrders: lastEscrowCheck()?.mismatches.length ?? 0,
    },
  };
}
