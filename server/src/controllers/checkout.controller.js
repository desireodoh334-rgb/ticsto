import { randomBytes, randomUUID } from 'node:crypto';
import { business } from '../config/business.js';
import { Order } from '../models/index.js';
import { publicQuote, quoteCart } from '../services/cart.js';
import { orderAmounts } from '../services/pricing.js';
import { releaseReservation, reservationExpiry, returnStock, StockError, takeStock } from '../services/stock.js';
import { HttpError } from '../utils/HttpError.js';

const ORDER_NUMBER_CHARS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0/O, 1/I/L

function orderNumber(now = new Date()) {
  const date = now.toISOString().slice(2, 10).replace(/-/g, '');
  const suffix = [...randomBytes(6)].map((b) => ORDER_NUMBER_CHARS[b % ORDER_NUMBER_CHARS.length]).join('');
  return `TIC-${date}-${suffix}`;
}

// What the buyer sees about their orders.
export function buyerOrderView(o) {
  return {
    id: o.id,
    orderNumber: o.orderNumber,
    checkoutId: o.checkoutId,
    status: o.status,
    shop: o.shop?.name ? { name: o.shop.name, slug: o.shop.slug } : undefined,
    items: o.items.map((i) => ({ productId: i.product, title: i.title, image: i.image, unitPriceUsdCents: i.unitPriceUsdCents, qty: i.qty })),
    subtotalCents: o.amounts.subtotalCents,
    shippingCents: o.amounts.shippingCents,
    totalCents: o.amounts.totalCents,
    shippingAddress: o.shippingAddress,
    reservationExpiresAt: o.reservation.status === 'held' ? o.reservation.expiresAt : undefined,
    createdAt: o.createdAt,
  };
}

function checkoutView(orders) {
  return {
    checkoutId: orders[0].checkoutId,
    status: orders.every((o) => o.status === 'pending_payment') ? 'awaiting_payment' : orders[0].status,
    expiresAt: orders[0].reservation.status === 'held' ? orders[0].reservation.expiresAt : undefined,
    totalCents: orders.reduce((sum, o) => sum + o.amounts.totalCents, 0),
    orders: orders.map(buyerOrderView),
  };
}

export async function quote(req, res) {
  const result = await quoteCart(req.body.items, { buyerId: req.user?.id, country: req.body.country ?? req.user?.country });
  res.json({ quote: publicQuote(result) });
}

export async function createCheckout(req, res) {
  const { items, address, saveAddress, expectedTotalCents } = req.body;
  const buyerId = req.user.id;

  // One checkout at a time: starting a new one gives back stock held by the last.
  const previous = await Order.find({ buyer: buyerId, status: 'pending_payment', 'reservation.status': 'held' }, { _id: 1 });
  for (const { _id } of previous) await releaseReservation(_id, 'Replaced by a newer checkout');

  const cart = await quoteCart(items, { buyerId, country: address.country });
  if (!cart.canCheckout) {
    throw Object.assign(new HttpError(409, 'Some items in your cart need attention before you can check out.'), { quote: publicQuote(cart) });
  }
  if (cart.totalCents !== expectedTotalCents) {
    throw Object.assign(new HttpError(409, 'Prices or shipping changed since you opened your cart. Please check the new total.'), { quote: publicQuote(cart) });
  }

  const allLines = cart.shops.flatMap((s) => s.lines);
  try {
    await takeStock(allLines);
  } catch (err) {
    if (!(err instanceof StockError)) throw err;
    const fresh = await quoteCart(items, { buyerId, country: address.country });
    throw Object.assign(new HttpError(409, 'Someone just bought the last of an item in your cart. Please check your cart.'), { quote: publicQuote(fresh) });
  }

  const checkoutId = randomUUID();
  const now = new Date();
  const expiresAt = reservationExpiry(now);
  let orders;
  try {
    orders = await Order.insertMany(
      cart.shops.map((s) => {
        const { items: lines, amounts } = orderAmounts(
          s.lines.map((l) => ({ product: l.productId, title: l.title, image: l.image ?? undefined, unitPriceUsdCents: l.unitPriceUsdCents, qty: l.qty, commissionRate: l.commissionRate })),
          s.shippingCents
        );
        return {
          orderNumber: orderNumber(now),
          checkoutId,
          buyer: buyerId,
          shop: s.shopId,
          items: lines,
          amounts,
          shippingAddress: address,
          payment: { txRef: `ticsto-${checkoutId}`, status: 'pending' },
          status: 'pending_payment',
          reservation: { status: 'held', expiresAt },
          statusHistory: [{ status: 'pending_payment', at: now, by: buyerId }],
        };
      })
    );
  } catch (err) {
    await returnStock(allLines);
    throw err;
  }

  if (saveAddress) {
    req.user.addresses = [{ ...address, label: 'Default' }];
    await req.user.save();
  }

  await Order.populate(orders, { path: 'shop', select: 'name slug' });
  res.status(201).json({ checkout: checkoutView(orders) });
}

async function findCheckout(req) {
  const orders = await Order.find({ checkoutId: String(req.params.checkoutId), buyer: req.user.id }).populate('shop', 'name slug');
  if (!orders.length) throw new HttpError(404, 'Checkout not found.');
  return orders;
}

export async function getCheckout(req, res) {
  res.json({ checkout: checkoutView(await findCheckout(req)) });
}

export async function cancelCheckout(req, res) {
  const orders = await findCheckout(req);
  for (const o of orders) await releaseReservation(o._id, 'Cancelled by the buyer before paying');
  res.json({ checkout: checkoutView(await findCheckout(req)) });
}

export async function myOrders(req, res) {
  const orders = await Order.find({ buyer: req.user.id }).sort({ createdAt: -1 }).limit(100).populate('shop', 'name slug');
  res.json({ orders: orders.map(buyerOrderView) });
}

export function checkoutConfig(_req, res) {
  res.json({ allowCrossBorder: business.allowCrossBorder, reservationMinutes: business.stockReservationMinutes });
}
